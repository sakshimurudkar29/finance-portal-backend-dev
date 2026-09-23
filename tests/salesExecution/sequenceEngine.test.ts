import { prisma } from "../../src/lib/prisma";
import { SequenceEngineService } from "../../src/services/sales/sequenceEngine.service";

jest.mock("../../src/lib/prisma", () => {
  return {
    prisma: {
      $transaction: jest.fn(async (cb) => {
        return await cb(prisma);
      }),
      sequence: {
        create: jest.fn(),
        findFirst: jest.fn(),
        findMany: jest.fn(),
        count: jest.fn(),
        update: jest.fn(),
      },
      sequenceStep: {
        deleteMany: jest.fn(),
        createMany: jest.fn(),
      },
      sequenceEnrollment: {
        create: jest.fn(),
        findFirst: jest.fn(),
        findMany: jest.fn(),
        count: jest.fn(),
        update: jest.fn(),
      },
      sequenceExecutionLog: {
        findUnique: jest.fn(),
        findMany: jest.fn(),
        count: jest.fn(),
        upsert: jest.fn(),
      },
      customer: { findFirst: jest.fn() },
      contact: { findFirst: jest.fn() },
      lead: { findFirst: jest.fn() },
      deal: { findFirst: jest.fn() },
      auditLog: { create: jest.fn() },
    },
  };
});

describe("BE-1 Sales Execution: Sequence / Cadence Domain & Durable Execution Engine", () => {
  const orgA = "org_sequence_alpha";
  const orgB = "org_sequence_beta";
  const testUser = { id: "usr_rep_201", organizationId: orgA };

  let inMemorySequences: any[] = [];
  let inMemoryEnrollments: any[] = [];
  let inMemoryLogs: any[] = [];
  let inMemoryCustomers: any[] = [];
  let inMemoryLeads: any[] = [];

  beforeEach(() => {
    jest.clearAllMocks();
    inMemorySequences = [];
    inMemoryEnrollments = [];
    inMemoryLogs = [];

    inMemoryCustomers = [
      {
        id: "cust_apex_01",
        organizationId: orgA,
        name: "Apex Solutions",
        doNotContact: false,
        lifecycleState: "ACTIVE",
        tier: "ENTERPRISE",
      },
      {
        id: "cust_growth_02",
        organizationId: orgA,
        name: "Growth Corp",
        doNotContact: false,
        lifecycleState: "ACTIVE",
        tier: "SMB",
      },
      {
        id: "cust_opted_out_02",
        organizationId: orgA,
        name: "Opted Out Corp",
        doNotContact: true,
      },
    ];

    inMemoryLeads = [
      {
        id: "lead_inbound_01",
        organizationId: orgA,
        name: "Inbound Prospect",
        doNotContact: false,
        isConverted: false,
      },
    ];

    // Wire up mock implementations
    (prisma.sequence.create as jest.Mock).mockImplementation(async ({ data }) => {
      const s = {
        id: `seq_${Date.now()}_${Math.random()}`,
        createdAt: new Date(),
        status: data.status,
        name: data.name,
        description: data.description,
        exitCriteria: data.exitCriteria,
        organizationId: data.organizationId,
        steps: (data.steps?.create || []).map((step: any, idx: number) => ({
          id: `step_${Date.now()}_${idx}`,
          ...step,
        })),
      };
      inMemorySequences.push(s);
      return s;
    });

    (prisma.sequence.findFirst as jest.Mock).mockImplementation(async ({ where }) => {
      return (
        inMemorySequences.find((s) => {
          if (where.id && s.id !== where.id) return false;
          if (where.organizationId && s.organizationId !== where.organizationId) return false;
          return true;
        }) || null
      );
    });

    (prisma.sequence.update as jest.Mock).mockImplementation(async ({ where, data }) => {
      const s = inMemorySequences.find((x) => x.id === where.id);
      if (!s) throw new Error("Sequence not found");
      Object.assign(s, data);
      return s;
    });

    (prisma.customer.findFirst as jest.Mock).mockImplementation(async ({ where }) => {
      return (
        inMemoryCustomers.find((c) => {
          if (where.id && c.id !== where.id) return false;
          if (where.organizationId && c.organizationId !== where.organizationId) return false;
          return true;
        }) || null
      );
    });

    (prisma.lead.findFirst as jest.Mock).mockImplementation(async ({ where }) => {
      return (
        inMemoryLeads.find((l) => {
          if (where.id && l.id !== where.id) return false;
          if (where.organizationId && l.organizationId !== where.organizationId) return false;
          return true;
        }) || null
      );
    });

    (prisma.sequenceEnrollment.create as jest.Mock).mockImplementation(async ({ data }) => {
      const seq = inMemorySequences.find((s) => s.id === data.sequenceId);
      const e = {
        id: `enroll_${Date.now()}_${Math.random()}`,
        enrolledAt: new Date(),
        ...data,
        sequence: seq,
      };
      inMemoryEnrollments.push(e);
      return e;
    });

    (prisma.sequenceEnrollment.findFirst as jest.Mock).mockImplementation(async ({ where }) => {
      return (
        inMemoryEnrollments.find((e) => {
          if (where.id && e.id !== where.id) return false;
          if (where.organizationId && e.organizationId !== where.organizationId) return false;
          if (where.sequenceId && e.sequenceId !== where.sequenceId) return false;
          if (where.targetEntityId && e.targetEntityId !== where.targetEntityId) return false;
          if (where.status?.in && !where.status.in.includes(e.status)) return false;
          return true;
        }) || null
      );
    });

    (prisma.sequenceEnrollment.findMany as jest.Mock).mockImplementation(async ({ where }) => {
      return inMemoryEnrollments.filter((e) => {
        if (where.organizationId && e.organizationId !== where.organizationId) return false;
        if (where.status && typeof where.status === "string" && e.status !== where.status) return false;
        if (where.status?.in && !where.status.in.includes(e.status)) return false;
        if (where.nextExecutionAt?.lte && e.nextExecutionAt > where.nextExecutionAt.lte) return false;
        if (where.OR) {
          const matched = where.OR.some((cond: any) => {
            if (cond.targetEntityType && cond.targetEntityId) {
              return e.targetEntityType === cond.targetEntityType && e.targetEntityId === cond.targetEntityId;
            }
            return false;
          });
          if (!matched) return false;
        }
        return true;
      });
    });

    (prisma.sequenceEnrollment.update as jest.Mock).mockImplementation(async ({ where, data }) => {
      const e = inMemoryEnrollments.find((x) => x.id === where.id);
      if (!e) throw new Error("Enrollment not found");
      Object.assign(e, data);
      return e;
    });

    (prisma.sequenceExecutionLog.findUnique as jest.Mock).mockImplementation(async ({ where }) => {
      return inMemoryLogs.find((l) => l.idempotencyKey === where.idempotencyKey) || null;
    });

    (prisma.sequenceExecutionLog.findMany as jest.Mock).mockImplementation(async ({ where }) => {
      return inMemoryLogs.filter((l) => {
        if (where?.organizationId && l.organizationId !== where.organizationId) return false;
        if (where?.enrollmentId && l.enrollmentId !== where.enrollmentId) return false;
        if (where?.status && l.status !== where.status) return false;
        return true;
      });
    });

    (prisma.sequenceExecutionLog.count as jest.Mock).mockImplementation(async () => inMemoryLogs.length);

    (prisma.sequenceExecutionLog.upsert as jest.Mock).mockImplementation(async ({ where, create, update }) => {
      let l = inMemoryLogs.find((x) => x.idempotencyKey === where.idempotencyKey);
      if (l) {
        Object.assign(l, update);
      } else {
        l = { id: `log_${Date.now()}`, ...create };
        inMemoryLogs.push(l);
      }
      return l;
    });
  });

  describe("Sequence Definition & Step Validation", () => {
    it("creates a sequence with validated sequential step ordering", async () => {
      const sequence = await SequenceEngineService.createSequence(orgA, {
        name: "Enterprise Outbound SDR Cadence",
        description: "Initial discovery outreach flow",
        exitCriteria: { stopOnReply: true, stopOnOptOut: true, stopOnConversion: true },
        steps: [
          {
            stepOrder: 1,
            stepType: "SEND_EMAIL",
            name: "Initial Value Pitch",
            config: { templateId: "tmpl_01" },
          },
          {
            stepOrder: 2,
            stepType: "WAIT_DELAY",
            name: "Wait 2 Days",
            config: { delayMinutes: 2880 },
          },
          {
            stepOrder: 3,
            stepType: "SEND_WHATSAPP",
            name: "WhatsApp Quick Follow-up",
            config: { message: "Checking in on my email" },
          },
        ],
      });

      expect(sequence).toBeDefined();
      expect(sequence.status).toBe("DRAFT");
      expect(sequence.steps.length).toBe(3);
      expect(sequence.steps[0].stepOrder).toBe(1);
      expect(sequence.steps[1].stepOrder).toBe(2);
      expect(sequence.steps[2].stepOrder).toBe(3);
    });

    it("rejects sequence creation if step ordering has gaps or duplicate indices", async () => {
      await expect(
        SequenceEngineService.createSequence(orgA, {
          name: "Invalid Cadence",
          steps: [
            { stepOrder: 1, stepType: "SEND_EMAIL", config: {} },
            { stepOrder: 3, stepType: "SEND_EMAIL", config: {} }, // Gap: missing step 2
          ],
        })
      ).rejects.toThrow("Invalid step ordering");
    });
  });

  describe("Target Enrollment & Opt-Out Enforcement", () => {
    let activeSequence: any;

    beforeEach(async () => {
      activeSequence = await SequenceEngineService.createSequence(orgA, {
        name: "Standard Inbound Cadence",
        steps: [
          { stepOrder: 1, stepType: "SEND_EMAIL", config: { templateId: "tmpl_01" } },
          { stepOrder: 2, stepType: "WAIT_DELAY", config: { delayMinutes: 1440 } },
        ],
      });
      // Activate sequence
      await SequenceEngineService.setSequenceStatus(activeSequence.id, orgA, "ACTIVE");
    });

    it("successfully enrolls eligible customer and schedules initial execution", async () => {
      const enrollment = await SequenceEngineService.enrollTarget(
        orgA,
        {
          sequenceId: activeSequence.id,
          targetEntityType: "CUSTOMER",
          targetEntityId: "cust_apex_01",
        },
        testUser.id
      );

      expect(enrollment.status).toBe("ACTIVE");
      expect(enrollment.currentStepOrder).toBe(1);
      expect(enrollment.nextExecutionAt).toBeDefined();

      expect(prisma.auditLog.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            action: "SEQUENCE_TARGET_ENROLLED",
          }),
        })
      );
    });

    it("strictly blocks enrollment of targets that have opted out (doNotContact: true)", async () => {
      await expect(
        SequenceEngineService.enrollTarget(
          orgA,
          {
            sequenceId: activeSequence.id,
            targetEntityType: "CUSTOMER",
            targetEntityId: "cust_opted_out_02",
          },
          testUser.id
        )
      ).rejects.toThrow("opted out of communications");
    });

    it("prevents duplicate active enrollment of the same target in the same sequence", async () => {
      await SequenceEngineService.enrollTarget(
        orgA,
        {
          sequenceId: activeSequence.id,
          targetEntityType: "CUSTOMER",
          targetEntityId: "cust_apex_01",
        },
        testUser.id
      );

      await expect(
        SequenceEngineService.enrollTarget(
          orgA,
          {
            sequenceId: activeSequence.id,
            targetEntityType: "CUSTOMER",
            targetEntityId: "cust_apex_01",
          },
          testUser.id
        )
      ).rejects.toThrow("already actively enrolled");
    });

    it("rejects enrollment into a sequence that is in DRAFT or PAUSED status", async () => {
      await SequenceEngineService.setSequenceStatus(activeSequence.id, orgA, "PAUSED");

      await expect(
        SequenceEngineService.enrollTarget(
          orgA,
          {
            sequenceId: activeSequence.id,
            targetEntityType: "CUSTOMER",
            targetEntityId: "cust_apex_01",
          },
          testUser.id
        )
      ).rejects.toThrow("must be ACTIVE");
    });
  });

  describe("Durable Tick Processing & Idempotency", () => {
    let sequence: any;
    let enrollment: any;

    beforeEach(async () => {
      sequence = await SequenceEngineService.createSequence(orgA, {
        name: "Tick Execution Flow",
        steps: [
          { stepOrder: 1, stepType: "SEND_EMAIL", config: { subject: "Step 1" } },
          { stepOrder: 2, stepType: "WAIT_DELAY", config: { delayMinutes: 60 } },
          { stepOrder: 3, stepType: "SEND_WHATSAPP", config: { message: "Step 3" } },
        ],
      });
      await SequenceEngineService.setSequenceStatus(sequence.id, orgA, "ACTIVE");

      enrollment = await SequenceEngineService.enrollTarget(
        orgA,
        {
          sequenceId: sequence.id,
          targetEntityType: "CUSTOMER",
          targetEntityId: "cust_apex_01",
        },
        testUser.id
      );

      // Force nextExecutionAt to past so it is due
      enrollment.nextExecutionAt = new Date(Date.now() - 5000);
    });

    it("executes due step 1, records execution log with idempotency key, and advances to step 2", async () => {
      const tick = await SequenceEngineService.processSequenceTick(orgA);

      expect(tick.processedCount).toBe(1);
      expect(tick.results[0].success).toBe(true);

      // Verify log created
      expect(inMemoryLogs.length).toBe(1);
      expect(inMemoryLogs[0].status).toBe("COMPLETED");
      expect(inMemoryLogs[0].stepOrder).toBe(1);
      expect(inMemoryLogs[0].idempotencyKey).toContain(`seq_${enrollment.id}_step_1`);

      // Verify enrollment advanced to step 2
      expect(enrollment.currentStepOrder).toBe(2);
    });

    it("prevents double execution of the same step via unique idempotency key", async () => {
      // First tick executes step 1
      await SequenceEngineService.processSequenceTick(orgA);

      // Reset enrollment currentStepOrder back to 1 manually to simulate worker replay/race
      enrollment.currentStepOrder = 1;
      enrollment.nextExecutionAt = new Date(Date.now() - 1000);

      // Second tick should detect idempotency key is COMPLETED and skip re-executing
      await SequenceEngineService.processSequenceTick(orgA);

      // Log count should remain 1 (no duplicate step execution)
      expect(inMemoryLogs.length).toBe(1);
    });
  });

  describe("Hard Stopping Triggers", () => {
    let sequence: any;
    let enrollment: any;

    beforeEach(async () => {
      sequence = await SequenceEngineService.createSequence(orgA, {
        name: "Hard Stop Test Sequence",
        exitCriteria: { stopOnReply: true, stopOnOptOut: true, stopOnConversion: true },
        steps: [
          { stepOrder: 1, stepType: "SEND_EMAIL", config: {} },
          { stepOrder: 2, stepType: "WAIT_DELAY", config: { delayMinutes: 1440 } },
        ],
      });
      await SequenceEngineService.setSequenceStatus(sequence.id, orgA, "ACTIVE");

      enrollment = await SequenceEngineService.enrollTarget(
        orgA,
        {
          sequenceId: sequence.id,
          targetEntityType: "CUSTOMER",
          targetEntityId: "cust_apex_01",
        },
        testUser.id
      );
    });

    it("Hard Stop 1: Terminates active sequence on incoming reply activity (stopOnReply)", async () => {
      await SequenceEngineService.handleActivitySignal({
        organizationId: orgA,
        channel: "EMAIL",
        activityType: "EMAIL_RECEIVED",
        customerId: "cust_apex_01",
      });

      expect(enrollment.status).toBe("TERMINATED_REPLY");
      expect(enrollment.terminationReason).toContain("incoming activity reply");
      expect(enrollment.nextExecutionAt).toBeNull();
      expect(enrollment.completedAt).toBeDefined();

      expect(prisma.auditLog.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            action: "SEQUENCE_TERMINATED_REPLY",
          }),
        })
      );
    });

    it("Hard Stop 2: Terminates active sequence immediately on opt-out signal", async () => {
      await SequenceEngineService.handleOptOutSignal(orgA, "CUSTOMER", "cust_apex_01");

      expect(enrollment.status).toBe("TERMINATED_OPT_OUT");
      expect(enrollment.terminationReason).toContain("doNotContact: true");
      expect(enrollment.nextExecutionAt).toBeNull();
    });

    it("Hard Stop 3: Terminates active sequence on conversion signal", async () => {
      await SequenceEngineService.handleConversionSignal(orgA, "CUSTOMER", "cust_apex_01");

      expect(enrollment.status).toBe("TERMINATED_CONVERTED");
      expect(enrollment.terminationReason).toContain("converted");
      expect(enrollment.nextExecutionAt).toBeNull();
    });
  });

  describe("Pause, Resume, and Stop Lifecycle", () => {
    let sequence: any;
    let enrollment: any;

    beforeEach(async () => {
      sequence = await SequenceEngineService.createSequence(orgA, {
        name: "Lifecycle Cadence",
        steps: [{ stepOrder: 1, stepType: "SEND_EMAIL", config: {} }],
      });
      await SequenceEngineService.setSequenceStatus(sequence.id, orgA, "ACTIVE");

      enrollment = await SequenceEngineService.enrollTarget(
        orgA,
        {
          sequenceId: sequence.id,
          targetEntityType: "CUSTOMER",
          targetEntityId: "cust_apex_01",
        },
        testUser.id
      );
    });

    it("pauses active enrollment", async () => {
      const paused = await SequenceEngineService.pauseEnrollment(enrollment.id, orgA, testUser.id);
      expect(paused.status).toBe("PAUSED");
    });

    it("resumes paused enrollment and schedules immediate nextExecutionAt", async () => {
      await SequenceEngineService.pauseEnrollment(enrollment.id, orgA, testUser.id);
      const resumed = await SequenceEngineService.resumeEnrollment(enrollment.id, orgA, testUser.id);

      expect(resumed.status).toBe("ACTIVE");
      expect(resumed.nextExecutionAt).toBeDefined();
    });

    it("stops/cancels enrollment with custom user reason", async () => {
      const cancelled = await SequenceEngineService.stopEnrollment(
        enrollment.id,
        orgA,
        testUser.id,
        "Customer requested phone call instead"
      );

      expect(cancelled.status).toBe("CANCELLED");
      expect(cancelled.terminationReason).toBe("Customer requested phone call instead");
    });
  });

  describe("Sequence Branching & Wait Handling", () => {
    let branchingSequence: any;

    beforeEach(async () => {
      // Step 1: EMAIL
      // Step 2: WAIT (60 min)
      // Step 3: CONDITION (true -> Step 4, false -> Step 5)
      // Step 4: EMAIL (Enterprise branch, terminal)
      // Step 5: WHATSAPP (SMB branch, terminal)
      branchingSequence = await SequenceEngineService.createSequence(orgA, {
        name: "Branching Cadence Real Workflow",
        steps: [
          {
            stepOrder: 1,
            stepType: "SEND_EMAIL",
            name: "Initial Outreach Email",
            config: { templateId: "tmpl_intro" },
          },
          {
            stepOrder: 2,
            stepType: "WAIT_DELAY",
            name: "Wait 1 Hour",
            config: { delayMinutes: 60 },
          },
          {
            stepOrder: 3,
            stepType: "BRANCH_CONDITION",
            name: "Check Customer Tier",
            config: {
              condition: {
                field: "tier",
                operator: "EQUALS",
                value: "ENTERPRISE",
                trueStepOrder: 4,
                falseStepOrder: 5,
              },
            },
          },
          {
            stepOrder: 4,
            stepType: "SEND_EMAIL",
            name: "Enterprise Pitch",
            config: { templateId: "tmpl_enterprise", isTerminal: true },
          },
          {
            stepOrder: 5,
            stepType: "SEND_WHATSAPP",
            name: "SMB Quick Connect",
            config: { message: "SMB connect message", isTerminal: true },
          },
        ],
      });

      await SequenceEngineService.setSequenceStatus(branchingSequence.id, orgA, "ACTIVE");
    });

    it("evaluates condition = true: selects Step 4, executes Step 4, and strictly avoids Step 5", async () => {
      // cust_apex_01 has tier: 'ENTERPRISE'
      const enrollment = await SequenceEngineService.enrollTarget(
        orgA,
        {
          sequenceId: branchingSequence.id,
          targetEntityType: "CUSTOMER",
          targetEntityId: "cust_apex_01",
        },
        testUser.id
      );

      // Force due for Step 1
      enrollment.nextExecutionAt = new Date(Date.now() - 5000);

      // Tick 1: Step 1 (EMAIL) executes
      await SequenceEngineService.processSequenceTick(orgA);
      expect(enrollment.currentStepOrder).toBe(2);

      // Tick 2: Step 2 (WAIT) executes and schedules nextExecutionAt 60 min in future
      enrollment.nextExecutionAt = new Date(Date.now() - 5000);
      await SequenceEngineService.processSequenceTick(orgA);
      expect(enrollment.currentStepOrder).toBe(3);
      // Wait handling check: nextExecutionAt should be ~60 min from now
      expect(enrollment.nextExecutionAt.getTime()).toBeGreaterThan(Date.now());

      // Advance time past wait interval
      enrollment.nextExecutionAt = new Date(Date.now() - 1000);

      // Tick 3: Step 3 (BRANCH_CONDITION) evaluates tier == 'ENTERPRISE' -> true
      await SequenceEngineService.processSequenceTick(orgA);

      // Verify branch decision was persisted in execution log
      const branchLog = inMemoryLogs.find((l) => l.stepOrder === 3);
      expect(branchLog).toBeDefined();
      expect(branchLog.status).toBe("COMPLETED");
      expect(branchLog.result.matched).toBe(true);
      expect(branchLog.result.selectedBranch).toBe(4);

      // Enrollment must be at Step 4 (NOT Step 5)
      expect(enrollment.currentStepOrder).toBe(4);

      // Advance time for Step 4
      enrollment.nextExecutionAt = new Date(Date.now() - 1000);

      // Tick 4: Step 4 executes (terminal)
      await SequenceEngineService.processSequenceTick(orgA);

      // Step 4 executed and completed
      const step4Log = inMemoryLogs.find((l) => l.stepOrder === 4);
      expect(step4Log).toBeDefined();
      expect(step4Log.status).toBe("COMPLETED");

      // Enrollment marked COMPLETED
      expect(enrollment.status).toBe("COMPLETED");

      // STRICT PROOF: Step 5 was NEVER executed
      const step5Log = inMemoryLogs.find((l) => l.stepOrder === 5);
      expect(step5Log).toBeUndefined();
    });

    it("evaluates condition = false: selects Step 5, executes Step 5, and strictly avoids Step 4", async () => {
      // cust_growth_02 has tier: 'SMB'
      const enrollment = await SequenceEngineService.enrollTarget(
        orgA,
        {
          sequenceId: branchingSequence.id,
          targetEntityType: "CUSTOMER",
          targetEntityId: "cust_growth_02",
        },
        testUser.id
      );

      // Execute Step 1
      enrollment.nextExecutionAt = new Date(Date.now() - 5000);
      await SequenceEngineService.processSequenceTick(orgA);

      // Execute Step 2
      enrollment.nextExecutionAt = new Date(Date.now() - 5000);
      await SequenceEngineService.processSequenceTick(orgA);

      // Advance time for Step 3
      enrollment.nextExecutionAt = new Date(Date.now() - 1000);

      // Tick 3: Step 3 (BRANCH_CONDITION) evaluates tier == 'ENTERPRISE' -> false
      await SequenceEngineService.processSequenceTick(orgA);

      // Verify branch decision
      const branchLog = inMemoryLogs.find((l) => l.stepOrder === 3);
      expect(branchLog).toBeDefined();
      expect(branchLog.result.matched).toBe(false);
      expect(branchLog.result.selectedBranch).toBe(5);

      // Enrollment must jump directly to Step 5
      expect(enrollment.currentStepOrder).toBe(5);

      // Advance time for Step 5
      enrollment.nextExecutionAt = new Date(Date.now() - 1000);

      // Tick 4: Step 5 executes (terminal)
      await SequenceEngineService.processSequenceTick(orgA);

      const step5Log = inMemoryLogs.find((l) => l.stepOrder === 5);
      expect(step5Log).toBeDefined();
      expect(step5Log.status).toBe("COMPLETED");

      // Enrollment marked COMPLETED
      expect(enrollment.status).toBe("COMPLETED");

      // STRICT PROOF: Step 4 was NEVER executed
      const step4Log = inMemoryLogs.find((l) => l.stepOrder === 4);
      expect(step4Log).toBeUndefined();
    });

    it("fails safely if branch target step is outside sequence bounds (e.g. step 999)", async () => {
      const invalidSeq = await SequenceEngineService.createSequence(orgA, {
        name: "Invalid Target Sequence",
        steps: [
          {
            stepOrder: 1,
            stepType: "BRANCH_CONDITION",
            config: {
              condition: {
                field: "tier",
                operator: "EQUALS",
                value: "ENTERPRISE",
                trueStepOrder: 999, // Outside bounds
                falseStepOrder: 2,
              },
            },
          },
          { stepOrder: 2, stepType: "SEND_EMAIL", config: {} },
        ],
      });
      await SequenceEngineService.setSequenceStatus(invalidSeq.id, orgA, "ACTIVE");

      const enrollment = await SequenceEngineService.enrollTarget(
        orgA,
        {
          sequenceId: invalidSeq.id,
          targetEntityType: "CUSTOMER",
          targetEntityId: "cust_apex_01",
        },
        testUser.id
      );
      enrollment.nextExecutionAt = new Date(Date.now() - 5000);

      const tick = await SequenceEngineService.processSequenceTick(orgA);
      expect(tick.results[0].success).toBe(false);
      expect(tick.results[0].error).toContain("outside the sequence bounds");
    });

    it("fails safely when condition configuration is missing", async () => {
      const missingCondSeq = await SequenceEngineService.createSequence(orgA, {
        name: "Missing Condition Sequence",
        steps: [
          {
            stepOrder: 1,
            stepType: "BRANCH_CONDITION",
            config: {}, // Missing condition
          },
        ],
      });
      await SequenceEngineService.setSequenceStatus(missingCondSeq.id, orgA, "ACTIVE");

      const enrollment = await SequenceEngineService.enrollTarget(
        orgA,
        {
          sequenceId: missingCondSeq.id,
          targetEntityType: "CUSTOMER",
          targetEntityId: "cust_apex_01",
        },
        testUser.id
      );
      enrollment.nextExecutionAt = new Date(Date.now() - 5000);

      const tick = await SequenceEngineService.processSequenceTick(orgA);
      expect(tick.results[0].success).toBe(false);
      expect(tick.results[0].error).toContain("Missing condition configuration");
    });

    it("prevents duplicate execution during retry after branch decision via idempotencyKey", async () => {
      const enrollment = await SequenceEngineService.enrollTarget(
        orgA,
        {
          sequenceId: branchingSequence.id,
          targetEntityType: "CUSTOMER",
          targetEntityId: "cust_apex_01",
        },
        testUser.id
      );

      // Fast forward to Step 3
      enrollment.currentStepOrder = 3;
      enrollment.nextExecutionAt = new Date(Date.now() - 5000);

      // Tick executes Step 3
      await SequenceEngineService.processSequenceTick(orgA);
      expect(inMemoryLogs.length).toBe(1);

      // Simulate worker retry with currentStepOrder still at 3
      enrollment.currentStepOrder = 3;
      enrollment.nextExecutionAt = new Date(Date.now() - 5000);

      await SequenceEngineService.processSequenceTick(orgA);

      // Idempotency prevents re-creating or duplicate execution
      expect(inMemoryLogs.length).toBe(1);
    });
  });

  describe("Sequence Lifecycle APIs & Execution Inspection", () => {
    it("updates an existing sequence definition", async () => {
      const seq = await SequenceEngineService.createSequence(orgA, {
        name: "Initial Name",
        description: "Initial description",
        steps: [{ stepOrder: 1, stepType: "SEND_EMAIL", config: {} }],
      });

      const updated = await SequenceEngineService.updateSequence(seq.id, orgA, {
        name: "Updated Name",
        description: "Updated description",
      });

      expect(updated.name).toBe("Updated Name");
      expect(updated.description).toBe("Updated description");
    });

    it("activates, pauses, and archives sequence status", async () => {
      const seq = await SequenceEngineService.createSequence(orgA, {
        name: "Status Test Sequence",
        steps: [{ stepOrder: 1, stepType: "SEND_EMAIL", config: {} }],
      });

      const active = await SequenceEngineService.setSequenceStatus(seq.id, orgA, "ACTIVE");
      expect(active.status).toBe("ACTIVE");

      const paused = await SequenceEngineService.setSequenceStatus(seq.id, orgA, "PAUSED");
      expect(paused.status).toBe("PAUSED");

      const archived = await SequenceEngineService.setSequenceStatus(seq.id, orgA, "ARCHIVED");
      expect(archived.status).toBe("ARCHIVED");
    });

    it("inspects execution logs for a sequence across its enrollments", async () => {
      const seq = await SequenceEngineService.createSequence(orgA, {
        name: "Execution Inspection Cadence",
        steps: [{ stepOrder: 1, stepType: "SEND_EMAIL", config: {} }],
      });
      await SequenceEngineService.setSequenceStatus(seq.id, orgA, "ACTIVE");

      const enrollment = await SequenceEngineService.enrollTarget(
        orgA,
        {
          sequenceId: seq.id,
          targetEntityType: "CUSTOMER",
          targetEntityId: "cust_apex_01",
        },
        testUser.id
      );
      enrollment.nextExecutionAt = new Date(Date.now() - 5000);

      await SequenceEngineService.processSequenceTick(orgA);

      const inspection = await SequenceEngineService.listSequenceExecutions(seq.id, orgA);
      expect(inspection.total).toBe(1);
      expect(inspection.items.length).toBe(1);
      expect(inspection.items[0].stepOrder).toBe(1);
      expect(inspection.items[0].status).toBe("COMPLETED");
    });
  });
});
