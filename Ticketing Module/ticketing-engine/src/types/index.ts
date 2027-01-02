/**
 * Actor and tenant context supplied by the host application on every engine call.
 */
export interface TicketingActor {
  id: number;
  roles: string[];
}

export interface TicketingContext {
  tenantId: number;
  actor: TicketingActor;
}

export type TicketStatus = 'new' | 'in_progress' | 'pending_approval' | 'on_hold' | 'completed';
export type StatusBeforeHold = 'new' | 'in_progress' | 'pending_approval';
export type ApprovalState = 'pending' | 'approved' | 'rejected' | 'overridden' | 'cancelled';
export type ActivityType = 'created' | 'status_changed' | 'field_changed' | 'approval_decided' | 'comment';
export type ActivityCause = 'direct' | 'cascade' | 'rollup';
export type TransitionAction = 'start' | 'complete' | 'hold' | 'resume' | 'reopen';
export type ApprovalDecision = 'approve' | 'reject';

export type AppErrorCode =
  | 'NOT_FOUND'
  | 'FORBIDDEN'
  | 'INVALID_INPUT'
  | 'INVALID_TEMPLATE'
  | 'INVALID_TRANSITION'
  | 'BLOCKED'
  | 'HELD_BY_PARENT'
  | 'APPROVAL_REQUIRED'
  | 'TICKET_COMPLETED'
  | 'TEMPLATE_ITEMS_ONLY'
  | 'DEPENDENCY_CYCLE';

export interface TemplateItemInput {
  key: string;
  parentKey?: string | null;
  title: string;
  sequence?: number;
  requiresApproval?: boolean;
  approverRole?: string | null;
}

export interface TemplateDependencyInput {
  itemKey: string;
  dependsOnKey: string;
}

export interface CreateTemplateInput {
  code: string;
  name: string;
  items: TemplateItemInput[];
  dependencies?: TemplateDependencyInput[];
}

export interface LibraryTemplateInput extends CreateTemplateInput {
  isActive?: boolean;
}

export interface AdoptTemplateInput {
  libraryCode: string;
  customCode?: string;
  customName?: string;
}

export interface CreateTaskInput {
  subjectType: string;
  subjectId: string;
  templateCode?: string;
  title?: string;
  assigneeId?: number | null;
  dueAt?: Date | string | null;
  metadata?: Record<string, unknown>;
}

export interface TransitionInput {
  action: TransitionAction;
  comment?: string;
  overrideApprovals?: boolean;
  dryRun?: boolean;
}

export interface AddTicketInput {
  parentId: number;
  title: string;
  sequence?: number;
  requiresApproval?: boolean;
  approverRole?: string | null;
  assigneeId?: number | null;
  dueAt?: Date | string | null;
  metadata?: Record<string, unknown>;
  dependsOnIds?: number[];
}

export interface UpdateTicketInput {
  title?: string;
  assigneeId?: number | null;
  dueAt?: Date | string | null;
  metadata?: Record<string, unknown>;
  comment?: string;
}

export interface DecideApprovalInput {
  decision: ApprovalDecision;
  comment?: string;
}

export interface TicketNode {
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
  autoComplete: boolean;
  isBlocked: boolean;
  recheckRequired: boolean;
  blockedBy: Array<{ id: number; title: string; status: TicketStatus }>;
  dependsOnIds: number[];
  children: TicketNode[];
}

export interface TaskTreeResult {
  taskId: number;
  tenantId: number;
  tenantTaskTemplateId: number | null;
  subjectType: string;
  subjectId: string;
  status: TicketStatus;
  progress: {
    completedLeafCount: number;
    totalLeafCount: number;
    percentage: number;
  };
  root: TicketNode;
}
