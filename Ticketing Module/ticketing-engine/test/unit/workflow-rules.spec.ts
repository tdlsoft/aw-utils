import { DomainError } from '../../src/errors/domain-error';
import { assertNoDependencyCycle, buildTaskTree, FlatTicketRecord } from '../../src/modules/workflow-rules';

describe('ticketing-engine workflow rules', () => {
  describe('assertNoDependencyCycle', () => {
    it('rejects self-dependency with DEPENDENCY_CYCLE', () => {
      expect(() => assertNoDependencyCycle([], 10, 10)).toThrow(DomainError);
      try {
        assertNoDependencyCycle([], 10, 10);
      } catch (err) {
        expect((err as DomainError).code).toBe('DEPENDENCY_CYCLE');
      }
    });

    it('rejects indirect cycle (A -> B -> C -> A)', () => {
      const edges = [
        { itemId: 2, dependsOnId: 1 }, // 2 waits for 1
        { itemId: 3, dependsOnId: 2 }  // 3 waits for 2
      ];
      // Adding 1 waits for 3 creates cycle 1 -> 3 -> 2 -> 1
      expect(() => assertNoDependencyCycle(edges, 1, 3)).toThrow(DomainError);
    });

    it('allows valid DAG dependency edge', () => {
      const edges = [{ itemId: 2, dependsOnId: 1 }];
      expect(() => assertNoDependencyCycle(edges, 3, 2)).not.toThrow();
    });
  });

  describe('buildTaskTree & blocking/progress invariants', () => {
    const baseTickets: FlatTicketRecord[] = [
      {
        id: 100,
        parentId: null,
        title: 'Customer Onboarding (DT Identification)',
        sequence: 0,
        status: 'in_progress',
        requiresApproval: false,
        approverRole: null,
        assigneeId: null,
        dueAt: null,
        metadata: {},
        statusBeforeHold: null,
        holdSourceId: null,
        autoComplete: true
      },
      {
        id: 101,
        parentId: 100,
        title: 'Collect & Verify PAN Card',
        sequence: 1,
        status: 'in_progress',
        requiresApproval: false,
        approverRole: null,
        assigneeId: 12,
        dueAt: null,
        metadata: {},
        statusBeforeHold: null,
        holdSourceId: null,
        autoComplete: true
      },
      {
        id: 102,
        parentId: 100,
        title: 'Manager KYC Sign-Off',
        sequence: 2,
        status: 'new',
        requiresApproval: true,
        approverRole: 'MANAGER',
        assigneeId: null,
        dueAt: null,
        metadata: {},
        statusBeforeHold: null,
        holdSourceId: null,
        autoComplete: true
      },
      {
        id: 103,
        parentId: 102,
        title: 'Upload Signed KYC Form',
        sequence: 1,
        status: 'new',
        requiresApproval: false,
        approverRole: null,
        assigneeId: null,
        dueAt: null,
        metadata: {},
        statusBeforeHold: null,
        holdSourceId: null,
        autoComplete: true
      }
    ];

    it('propagates parent blockers downward to children and computes leaf-only progress', () => {
      const tree = buildTaskTree(
        {
          taskId: 1,
          tenantId: 1,
          tenantTaskTemplateId: 5,
          subjectType: 'customer',
          subjectId: 'C-104'
        },
        baseTickets,
        [{ itemId: 102, dependsOnId: 101 }] // Manager KYC Sign-Off waits for PAN Card
      );

      expect(tree.progress.totalLeafCount).toBe(2); // 101 and 103 (100 and 102 are parents)
      expect(tree.progress.completedLeafCount).toBe(0);
      expect(tree.progress.percentage).toBe(0);

      const panNode = tree.root.children[0];
      const kycNode = tree.root.children[1];
      const uploadChild = kycNode.children[0];

      expect(panNode.isBlocked).toBe(false);
      expect(kycNode.isBlocked).toBe(true);
      expect(kycNode.blockedBy[0].id).toBe(101);
      // Child inherits blocker from parent 102
      expect(uploadChild.isBlocked).toBe(true);
      expect(uploadChild.blockedBy[0].id).toBe(101);
    });

    it('unblocks parent and child once prerequisite completes and updates leaf progress', () => {
      const completedPan = baseTickets.map((t) =>
        t.id === 101 ? { ...t, status: 'completed' as const } : t
      );
      const tree = buildTaskTree(
        {
          taskId: 1,
          tenantId: 1,
          tenantTaskTemplateId: 5,
          subjectType: 'customer',
          subjectId: 'C-104'
        },
        completedPan,
        [{ itemId: 102, dependsOnId: 101 }]
      );

      expect(tree.progress.completedLeafCount).toBe(1);
      expect(tree.progress.percentage).toBe(50);
      expect(tree.root.children[1].isBlocked).toBe(false);
      expect(tree.root.children[1].children[0].isBlocked).toBe(false);
    });

    it('marks downstream dependents with recheckRequired when recheckIds are passed', () => {
      const tree = buildTaskTree(
        {
          taskId: 1,
          tenantId: 1,
          tenantTaskTemplateId: 5,
          subjectType: 'customer',
          subjectId: 'C-104'
        },
        baseTickets,
        [{ itemId: 102, dependsOnId: 101 }],
        new Set([102])
      );

      expect(tree.root.children[1].recheckRequired).toBe(true);
      expect(tree.root.children[0].recheckRequired).toBe(false);
    });
  });
});
