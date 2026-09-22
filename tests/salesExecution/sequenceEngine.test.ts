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
});
