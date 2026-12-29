import { DomainError } from '../errors/domain-error';
import { StatusBeforeHold, TaskTreeResult, TicketNode, TicketStatus } from '../types';

export interface FlatTicketRecord {
  id: number;
  parentId: number | null;
  title: string;
  sequence: number;
  status: TicketStatus;
  requiresApproval: boolean;
  approverRole: string | null;
  assigneeId: number | null;
  dueAt: Date | null;
  metadata: Record<string, unknown>;
  statusBeforeHold: StatusBeforeHold | null;
  holdSourceId: number | null;
  autoComplete: boolean;
}

export interface DependencyEdge {
  itemId: number;
  dependsOnId: number;
}

/**
 * Validates that adding edge (itemId -> dependsOnId) does not introduce a dependency cycle.
 */
export function assertNoDependencyCycle(
  edges: DependencyEdge[],
  itemId: number,
  dependsOnId: number
): void {
  if (itemId === dependsOnId) {
    throw new DomainError('DEPENDENCY_CYCLE', 'A ticket cannot depend on itself.');
  }

  const adj = new Map<number, number[]>();
  for (const edge of edges) {
    const list = adj.get(edge.itemId) ?? [];
    list.push(edge.dependsOnId);
    adj.set(edge.itemId, list);
  }

  // BFS from dependsOnId; if we can reach itemId, adding itemId -> dependsOnId creates a cycle.
  const visited = new Set<number>();
  const queue: number[] = [dependsOnId];
  while (queue.length > 0) {
    const current = queue.shift()!;
    if (current === itemId) {
      throw new DomainError('DEPENDENCY_CYCLE', 'Adding this dependency would create a cycle.', {
        itemId,
        dependsOnId
      });
    }
    if (visited.has(current)) continue;
    visited.add(current);
    for (const next of adj.get(current) ?? []) {
      if (!visited.has(next)) {
        queue.push(next);
      }
    }
  }
}

/**
 * Builds the in-memory hierarchy, computes blockers (including inherited ancestor blockers),
 * and calculates leaf-only progress in one pass.
 */
export function buildTaskTree(
  meta: { taskId: number; tenantId: number; tenantTaskTemplateId: number | null; subjectType: string; subjectId: string },
  flatTickets: FlatTicketRecord[],
  edges: DependencyEdge[],
  recheckIds: Set<number> = new Set()
): TaskTreeResult {
  const byId = new Map<number, TicketNode>();
  const depsByItem = new Map<number, number[]>();

  for (const edge of edges) {
    const list = depsByItem.get(edge.itemId) ?? [];
    list.push(edge.dependsOnId);
    depsByItem.set(edge.itemId, list);
  }

  let root: TicketNode | null = null;
  for (const t of flatTickets) {
    const node: TicketNode = {
      id: t.id,
      parentId: t.parentId,
      title: t.title,
      sequence: t.sequence,
      status: t.status,
      requiresApproval: t.requiresApproval,
      approverRole: t.approverRole,
      assigneeId: t.assigneeId,
      dueAt: t.dueAt,
      metadata: t.metadata,
      autoComplete: t.autoComplete,
      isBlocked: false,
      recheckRequired: recheckIds.has(t.id),
      blockedBy: [],
      dependsOnIds: depsByItem.get(t.id) ?? [],
      children: []
    };
    byId.set(t.id, node);
  }

  for (const node of byId.values()) {
    if (node.parentId === null) {
      root = node;
    } else {
      const parent = byId.get(node.parentId);
      if (parent) {
        parent.children.push(node);
      }
    }
  }

  if (!root) {
    throw new DomainError('NOT_FOUND', `Root ticket not found for task ${meta.taskId}.`);
  }

  // Compute direct + inherited ancestor blockers top-down.
  const propagateBlockers = (
    node: TicketNode,
    ancestorBlockers: Array<{ id: number; title: string; status: TicketStatus }>
  ): void => {
    const ownBlockers: Array<{ id: number; title: string; status: TicketStatus }> = [];
    for (const depId of node.dependsOnIds) {
      const dep = byId.get(depId);
      if (dep && dep.status !== 'completed') {
        ownBlockers.push({ id: dep.id, title: dep.title, status: dep.status });
      }
    }

    const combinedMap = new Map<number, { id: number; title: string; status: TicketStatus }>();
    for (const b of [...ancestorBlockers, ...ownBlockers]) {
      combinedMap.set(b.id, b);
    }
    node.blockedBy = Array.from(combinedMap.values());
    node.isBlocked = node.blockedBy.length > 0;

    node.children.sort((a, b) => a.sequence - b.sequence || a.id - b.id);
    for (const child of node.children) {
      propagateBlockers(child, node.blockedBy);
    }
  };

  propagateBlockers(root, []);

  let totalLeafCount = 0;
  let completedLeafCount = 0;
  for (const node of byId.values()) {
    if (node.children.length === 0) {
      totalLeafCount += 1;
      if (node.status === 'completed') {
        completedLeafCount += 1;
      }
    }
  }

  const percentage = totalLeafCount === 0 ? 0 : Math.round((completedLeafCount / totalLeafCount) * 100);

  return {
    taskId: meta.taskId,
    tenantId: meta.tenantId,
    tenantTaskTemplateId: meta.tenantTaskTemplateId,
    subjectType: meta.subjectType,
    subjectId: meta.subjectId,
    status: root.status,
    progress: {
      completedLeafCount,
      totalLeafCount,
      percentage
    },
    root
  };
}
