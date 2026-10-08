import { prisma } from "../../lib/prisma";
import { logger } from "../../shared/logger";
import { createAuditLog } from "../rbac/auditLog.service";
import {
  SequenceStatus,
  SequenceStepType,
  SequenceEnrollmentStatus,
  SequenceExecutionStatus,
  CreateSequenceDTO,
  UpdateSequenceDTO,
  EnrollTargetDTO,
  StepExecutionResult,
} from "../../contracts/salesSequence.contract";

export class SequenceEngineService {
  /**
   * Creates a sequence definition with ordered steps
   */
  static async createSequence(organizationId: string, dto: CreateSequenceDTO) {
    // Validate step ordering (must be sequential starting from 1)
    const sortedSteps = [...dto.steps].sort((a, b) => a.stepOrder - b.stepOrder);
    for (let i = 0; i < sortedSteps.length; i++) {
      if (sortedSteps[i].stepOrder !== i + 1) {
        throw new Error(`Invalid step ordering: steps must be consecutively numbered starting from 1 (expected ${i + 1}, found ${sortedSteps[i].stepOrder})`);
      }
    }

    return await prisma.$transaction(async (tx) => {
      const sequence = await tx.sequence.create({
        data: {
          organizationId,
          name: dto.name,
          description: dto.description || null,
          status: "DRAFT" as SequenceStatus,
          exitCriteria: (dto.exitCriteria || {
            stopOnReply: true,
            stopOnOptOut: true,
            stopOnConversion: true,
          }) as any,
          steps: {
            create: sortedSteps.map((step) => ({
              stepOrder: step.stepOrder,
              stepType: (step.stepType === "WHATSAPP" ? "SEND_WHATSAPP" : step.stepType) as any,
              name: step.name || null,
              config: step.config as any,
            })),
          },
        },
        include: {
          steps: { orderBy: { stepOrder: "asc" } },
        },
      });

      await createAuditLog(
        organizationId,
        "SEQUENCE_CREATED",
        {
          sequenceId: sequence.id,
          stepCount: sequence.steps.length,
          name: sequence.name,
        }
      );

      return this.formatSequence(sequence);
    });
  }

  public static readonly STEP_TYPE_LABELS: Record<string, string> = {
    EMAIL: "Send Email",
    SEND_EMAIL: "Send Email",
    CALL: "Phone Call",
    CALL_TASK: "Phone Call",
    TASK: "Create Task",
    WAIT: "Wait Delay",
    WAIT_DELAY: "Wait Delay",
    LINKEDIN: "LinkedIn Touchpoint",
    WHATSAPP: "WhatsApp Message",
    SEND_WHATSAPP: "WhatsApp Message",
    WAIT_CONDITION: "Wait for Condition",
    BRANCH_CONDITION: "Branching Decision",
    CUSTOM_ACTION: "Custom Action",
  };

  public static formatSequenceStep(step: any) {
    if (!step) return step;
    const typeKey = (step.stepType || "").toUpperCase();
    return {
      ...step,
      stepTypeLabel: this.STEP_TYPE_LABELS[typeKey] || step.stepType,
    };
  }

  public static formatSequence(sequence: any) {
    if (!sequence) return sequence;
    return {
      ...sequence,
      steps: Array.isArray(sequence.steps)
        ? sequence.steps.map((s: any) => this.formatSequenceStep(s))
        : sequence.steps,
    };
  }

  /**
   * Retrieves a sequence with steps by ID
   */
  static async getSequenceById(sequenceId: string, organizationId: string) {
    const sequence = await prisma.sequence.findFirst({
      where: { id: sequenceId, organizationId },
      include: {
        steps: { orderBy: { stepOrder: "asc" } },
        _count: { select: { enrollments: true } },
      },
    });

    if (!sequence) {
      throw new Error(`Sequence with ID ${sequenceId} not found`);
    }

    return this.formatSequence(sequence);
  }

  /**
   * Lists sequences with status filtering
   */
  static async listSequences(
    organizationId: string,
    filter: { status?: SequenceStatus; limit?: number; offset?: number } = {}
  ) {
    const where: any = { organizationId };
    if (filter.status) where.status = filter.status;

    const [items, total] = await Promise.all([
      prisma.sequence.findMany({
        where,
        take: filter.limit || 50,
        skip: filter.offset || 0,
        orderBy: { createdAt: "desc" },
        include: {
          steps: { orderBy: { stepOrder: "asc" } },
          _count: { select: { enrollments: true } },
        },
      }),
      prisma.sequence.count({ where }),
    ]);

    return {
      items: items.map((seq) => this.formatSequence(seq)),
      total,
    };
  }

  /**
   * Updates an existing sequence and its steps
   */
  static async updateSequence(
    sequenceId: string,
    organizationId: string,
    dto: UpdateSequenceDTO
  ) {
    const sequence = await prisma.sequence.findFirst({
      where: { id: sequenceId, organizationId },
    });

    if (!sequence) {
      throw new Error(`Sequence with ID ${sequenceId} not found`);
    }

    return await prisma.$transaction(async (tx) => {
      if (dto.steps && dto.steps.length > 0) {
        const sortedSteps = [...dto.steps].sort((a, b) => a.stepOrder - b.stepOrder);
        for (let i = 0; i < sortedSteps.length; i++) {
          if (sortedSteps[i].stepOrder !== i + 1) {
            throw new Error(`Invalid step ordering: steps must be consecutively numbered starting from 1`);
          }
        }

        // Delete existing steps and recreate
        await tx.sequenceStep.deleteMany({ where: { sequenceId } });
        await tx.sequenceStep.createMany({
          data: sortedSteps.map((step) => ({
            sequenceId,
            stepOrder: step.stepOrder,
            stepType: (step.stepType === "WHATSAPP" ? "SEND_WHATSAPP" : step.stepType) as any,
            name: step.name || null,
            config: step.config as any,
          })),
        });
      }

      const updateData: any = {};
      if (dto.name) updateData.name = dto.name;
      if (dto.description !== undefined) updateData.description = dto.description;
      if (dto.exitCriteria) updateData.exitCriteria = dto.exitCriteria as any;

      const updated = await tx.sequence.update({
        where: { id: sequenceId },
        data: updateData,
        include: { steps: { orderBy: { stepOrder: "asc" } } },
      });

      return this.formatSequence(updated);
    });
  }

  /**
   * Sets sequence status (ACTIVE, PAUSED, ARCHIVED)
   */
  static async setSequenceStatus(
    sequenceId: string,
    organizationId: string,
    status: SequenceStatus
  ) {
    const sequence = await prisma.sequence.findFirst({
      where: { id: sequenceId, organizationId },
      include: { steps: true },
    });

    if (!sequence) {
      throw new Error(`Sequence with ID ${sequenceId} not found`);
    }

    if (status === "ACTIVE" && sequence.steps.length === 0) {
      throw new Error("Cannot activate a sequence with no steps");
    }

    const updated = await prisma.sequence.update({
      where: { id: sequenceId },
      data: { status },
      include: { steps: { orderBy: { stepOrder: "asc" } } },
    });

    await createAuditLog(
      organizationId,
      `SEQUENCE_${status}`,
      { sequenceId, previousStatus: sequence.status, newStatus: status }
    );

    return this.formatSequence(updated);
  }

  /**
   * Enrolls a target entity into a sequence
   */
  static async enrollTarget(
    organizationId: string,
    dto: EnrollTargetDTO,
    enrolledById?: string
  ) {
    const targetEntityType = dto.targetEntityType.toUpperCase();

    // 1. Verify sequence exists and is active
    const sequence = await prisma.sequence.findFirst({
      where: { id: dto.sequenceId, organizationId },
      include: { steps: { orderBy: { stepOrder: "asc" } } },
    });

    if (!sequence) {
      throw new Error(`Sequence with ID ${dto.sequenceId} not found`);
    }

    if (sequence.status !== "ACTIVE") {
      throw new Error(`Cannot enroll into a sequence in '${sequence.status}' status (must be ACTIVE)`);
    }

    if (sequence.steps.length === 0) {
      throw new Error("Sequence has no steps configured");
    }

    // 2. Verify target entity exists in organization and has not opted out
    const target = await this.verifyTargetEligibility(organizationId, targetEntityType, dto.targetEntityId);

    // 3. Prevent duplicate active enrollment
    const existing = await prisma.sequenceEnrollment.findFirst({
      where: {
        organizationId,
        sequenceId: dto.sequenceId,
        targetEntityType,
        targetEntityId: dto.targetEntityId,
        status: { in: ["ACTIVE", "PAUSED"] },
      },
    });

    if (existing) {
      throw new Error(`Target ${targetEntityType} ${dto.targetEntityId} is already actively enrolled in this sequence`);
    }

    // 4. Calculate initial execution time
    const firstStep = sequence.steps[0];
    let nextExecutionAt = new Date();
    if (firstStep.stepType === "WAIT_DELAY") {
      const delayMinutes = (firstStep.config as any)?.delayMinutes || 0;
      nextExecutionAt = new Date(Date.now() + delayMinutes * 60 * 1000);
    }

    // 5. Create Enrollment
    const enrollment = await prisma.sequenceEnrollment.create({
      data: {
        organizationId,
        sequenceId: dto.sequenceId,
        targetEntityType,
        targetEntityId: dto.targetEntityId,
        status: "ACTIVE" as SequenceEnrollmentStatus,
        currentStepOrder: 1,
        nextExecutionAt,
        enrolledById: enrolledById || null,
        metadata: (dto.metadata || {}) as any,
      },
      include: {
        sequence: { include: { steps: { orderBy: { stepOrder: "asc" } } } },
      },
    });

    await createAuditLog(
      organizationId,
      "SEQUENCE_TARGET_ENROLLED",
      {
        enrollmentId: enrollment.id,
        sequenceId: dto.sequenceId,
        targetEntityType,
        targetEntityId: dto.targetEntityId,
      },
      enrolledById
    );

    return enrollment;
  }

  /**
   * Pauses an active enrollment
   */
  static async pauseEnrollment(enrollmentId: string, organizationId: string, userId?: string) {
    const enrollment = await prisma.sequenceEnrollment.findFirst({
      where: { id: enrollmentId, organizationId },
    });

    if (!enrollment) throw new Error("Enrollment not found");
    if (enrollment.status !== "ACTIVE") {
      throw new Error(`Cannot pause enrollment in status '${enrollment.status}'`);
    }

    const updated = await prisma.sequenceEnrollment.update({
      where: { id: enrollmentId },
      data: { status: "PAUSED" as SequenceEnrollmentStatus },
    });

    await createAuditLog(organizationId, "SEQUENCE_ENROLLMENT_PAUSED", { enrollmentId }, userId);
    return updated;
  }

  /**
   * Resumes a paused enrollment
   */
  static async resumeEnrollment(enrollmentId: string, organizationId: string, userId?: string) {
    const enrollment = await prisma.sequenceEnrollment.findFirst({
      where: { id: enrollmentId, organizationId },
    });

    if (!enrollment) throw new Error("Enrollment not found");
    if (enrollment.status !== "PAUSED") {
      throw new Error(`Cannot resume enrollment in status '${enrollment.status}'`);
    }

    const updated = await prisma.sequenceEnrollment.update({
      where: { id: enrollmentId },
      data: {
        status: "ACTIVE" as SequenceEnrollmentStatus,
        nextExecutionAt: new Date(), // execute immediately on resume
      },
    });

    await createAuditLog(organizationId, "SEQUENCE_ENROLLMENT_RESUMED", { enrollmentId }, userId);
    return updated;
  }

  /**
   * Stops/Cancels an enrollment
   */
  static async stopEnrollment(
    enrollmentId: string,
    organizationId: string,
    userId?: string,
    reason?: string
  ) {
    const enrollment = await prisma.sequenceEnrollment.findFirst({
      where: { id: enrollmentId, organizationId },
    });

    if (!enrollment) throw new Error("Enrollment not found");

    const updated = await prisma.sequenceEnrollment.update({
      where: { id: enrollmentId },
      data: {
        status: "CANCELLED" as SequenceEnrollmentStatus,
        completedAt: new Date(),
        terminationReason: reason || "Manually cancelled by user",
      },
    });

    await createAuditLog(organizationId, "SEQUENCE_ENROLLMENT_CANCELLED", { enrollmentId, reason }, userId);
    return updated;
  }

  /**
   * Gets enrollment with steps and execution logs
   */
  static async getEnrollmentById(enrollmentId: string, organizationId: string) {
    const enrollment = await prisma.sequenceEnrollment.findFirst({
      where: { id: enrollmentId, organizationId },
      include: {
        sequence: { include: { steps: { orderBy: { stepOrder: "asc" } } } },
        executionLogs: { orderBy: { scheduledAt: "asc" } },
      },
    });

    if (!enrollment) throw new Error("Enrollment not found");
    return enrollment;
  }

  /**
   * Lists enrollments with filters
   */
  static async listEnrollments(
    organizationId: string,
    filter: {
      sequenceId?: string;
      targetEntityType?: string;
      targetEntityId?: string;
      status?: SequenceEnrollmentStatus;
      limit?: number;
      offset?: number;
    } = {}
  ) {
    const where: any = { organizationId };
    if (filter.sequenceId) where.sequenceId = filter.sequenceId;
    if (filter.targetEntityType) where.targetEntityType = filter.targetEntityType.toUpperCase();
    if (filter.targetEntityId) where.targetEntityId = filter.targetEntityId;
    if (filter.status) where.status = filter.status;

    const [items, total] = await Promise.all([
      prisma.sequenceEnrollment.findMany({
        where,
        take: filter.limit || 50,
        skip: filter.offset || 0,
        orderBy: { enrolledAt: "desc" },
        include: {
          sequence: { select: { id: true, name: true } },
          _count: { select: { executionLogs: true } },
        },
      }),
      prisma.sequenceEnrollment.count({ where }),
    ]);

    return { items, total };
  }

  /**
   * Inspects execution logs for a sequence across its enrollments
   */
  static async listSequenceExecutions(
    sequenceId: string,
    organizationId: string,
    filter: { limit?: number; offset?: number; status?: SequenceExecutionStatus } = {}
  ) {
    const sequence = await prisma.sequence.findFirst({
      where: { id: sequenceId, organizationId },
    });
    if (!sequence) throw new Error(`Sequence with ID ${sequenceId} not found`);

    const where: any = {
      organizationId,
      enrollment: { sequenceId },
    };
    if (filter.status) where.status = filter.status;

    const [items, total] = await Promise.all([
      prisma.sequenceExecutionLog.findMany({
        where,
        take: filter.limit || 50,
        skip: filter.offset || 0,
        orderBy: { scheduledAt: "desc" },
        include: {
          enrollment: {
            select: { id: true, targetEntityType: true, targetEntityId: true, status: true },
          },
          step: {
            select: { id: true, stepOrder: true, stepType: true, name: true },
          },
        },
      }),
      prisma.sequenceExecutionLog.count({ where }),
    ]);

    return { items, total };
  }

  /**
   * Worker-Safe Tick Processor: Claims and executes due sequence steps idempotently
   */
  static async processSequenceTick(organizationId?: string, batchSize: number = 25) {
    const now = new Date();
    const where: any = {
      status: "ACTIVE",
      nextExecutionAt: { lte: now },
    };
    if (organizationId) where.organizationId = organizationId;

    const dueEnrollments = await prisma.sequenceEnrollment.findMany({
      where,
      take: batchSize,
      orderBy: { nextExecutionAt: "asc" },
      include: {
        sequence: { include: { steps: { orderBy: { stepOrder: "asc" } } } },
      },
    });

    const executionResults = [];

    for (const enrollment of dueEnrollments) {
      try {
        const result = await this.executeEnrollmentCurrentStep(enrollment);
        executionResults.push({ enrollmentId: enrollment.id, success: true, result });
      } catch (err: any) {
        logger.error({ err, enrollmentId: enrollment.id }, "Error executing sequence step");
        executionResults.push({ enrollmentId: enrollment.id, success: false, error: err.message });
      }
    }

    return {
      processedCount: dueEnrollments.length,
      results: executionResults,
    };
  }

  /**
   * Executes the current step for an enrollment with idempotency tracking
   */
  private static async executeEnrollmentCurrentStep(enrollment: any): Promise<StepExecutionResult> {
    const steps = enrollment.sequence.steps || [];
    const currentStep = steps.find((s: any) => s.stepOrder === enrollment.currentStepOrder);

    // If current step does not exist, sequence is complete
    if (!currentStep) {
      await prisma.sequenceEnrollment.update({
        where: { id: enrollment.id },
        data: {
          status: "COMPLETED" as SequenceEnrollmentStatus,
          completedAt: new Date(),
          nextExecutionAt: null,
        },
      });

      return {
        stepOrder: enrollment.currentStepOrder,
        stepType: "CUSTOM_ACTION",
        status: "COMPLETED",
        terminated: true,
        terminationReason: "All steps completed successfully",
      };
    }

    // Check Hard-Stop: Target Opt-Out
    const isOptedOut = await this.checkTargetOptedOut(enrollment.organizationId, enrollment.targetEntityType, enrollment.targetEntityId);
    if (isOptedOut) {
      await prisma.sequenceEnrollment.update({
        where: { id: enrollment.id },
        data: {
          status: "TERMINATED_OPT_OUT" as SequenceEnrollmentStatus,
          completedAt: new Date(),
          terminationReason: "Target has opted out of communications",
          nextExecutionAt: null,
        },
      });

      return {
        stepOrder: currentStep.stepOrder,
        stepType: currentStep.stepType,
        status: "SKIPPED",
        terminated: true,
        terminationReason: "TERMINATED_OPT_OUT",
      };
    }

    // Check Hard-Stop: Target Conversion
    const isConverted = await this.checkTargetConverted(enrollment.organizationId, enrollment.targetEntityType, enrollment.targetEntityId);
    if (isConverted) {
      await prisma.sequenceEnrollment.update({
        where: { id: enrollment.id },
        data: {
          status: "TERMINATED_CONVERTED" as SequenceEnrollmentStatus,
          completedAt: new Date(),
          terminationReason: "Target has converted or deal won",
          nextExecutionAt: null,
        },
      });

      return {
        stepOrder: currentStep.stepOrder,
        stepType: currentStep.stepType,
        status: "SKIPPED",
        terminated: true,
        terminationReason: "TERMINATED_CONVERTED",
      };
    }

    // Idempotency check: Ensure step is not executed twice for this enrollment & step order
    const idempotencyKey = `seq_${enrollment.id}_step_${currentStep.stepOrder}_${currentStep.id}`;
    const existingLog = await prisma.sequenceExecutionLog.findUnique({
      where: { idempotencyKey },
    });

    if (existingLog && existingLog.status === "COMPLETED") {
      // Step already completed, advance to next
      const nextStepOrder = currentStep.stepOrder + 1;
      await this.advanceEnrollment(enrollment.id, nextStepOrder, steps);
      return {
        stepOrder: currentStep.stepOrder,
        stepType: currentStep.stepType,
        status: "COMPLETED",
        nextStepOrder,
      };
    }

    // Execute step logic based on stepType
    let executionOutput: any = {};
    let nextStepOrder: number | null = (currentStep.config as any)?.nextStepOrder !== undefined
      ? (currentStep.config as any).nextStepOrder
      : (currentStep.config as any)?.isTerminal
      ? null
      : currentStep.stepOrder + 1;
    let delayMinutesUntilNext = 0;

    switch (currentStep.stepType) {
      case "WAIT_DELAY": {
        const delay = (currentStep.config as any)?.delayMinutes || 1440; // default 24h
        delayMinutesUntilNext = delay;
        executionOutput = { waitedMinutes: delay };
        break;
      }

      case "BRANCH_CONDITION": {
        const conditionConfig = (currentStep.config as any)?.condition || currentStep.config;
        const branchEval = await this.evaluateBranchCondition(
          enrollment.organizationId,
          enrollment.targetEntityType,
          enrollment.targetEntityId,
          conditionConfig
        );
        executionOutput = branchEval;

        if (branchEval.missingCondition) {
          throw new Error("Missing condition configuration in BRANCH_CONDITION step");
        }

        const targetBranch = branchEval.matched ? branchEval.trueStepOrder : branchEval.falseStepOrder;

        if (targetBranch === null || targetBranch === undefined) {
          throw new Error(
            `Invalid branch target: No target step defined for condition outcome (matched=${branchEval.matched})`
          );
        }

        const parsedTarget = Number(targetBranch);
        if (isNaN(parsedTarget) || parsedTarget <= 0 || !steps.some((s: any) => s.stepOrder === parsedTarget)) {
          throw new Error(
            `Invalid branch target: Step order ${targetBranch} is outside the sequence bounds`
          );
        }

        nextStepOrder = parsedTarget;
        executionOutput.selectedBranch = nextStepOrder;
        break;
      }

      case "SEND_EMAIL":
      case "SEND_WHATSAPP": {
        executionOutput = {
          channel: currentStep.stepType === "SEND_EMAIL" ? "EMAIL" : "WHATSAPP",
          templateId: (currentStep.config as any)?.templateId,
          executed: true,
          message: "Outreach step dispatched / logged",
        };
        break;
      }

      case "CALL_TASK": {
        executionOutput = {
          taskCreated: true,
          taskName: currentStep.name || "Follow-up phone call",
          assignee: enrollment.enrolledById,
        };
        break;
      }

      default:
        executionOutput = { customAction: true };
        break;
    }

    // Record Execution Log atomically
    await prisma.sequenceExecutionLog.upsert({
      where: { idempotencyKey },
      update: {
        status: "COMPLETED" as SequenceExecutionStatus,
        executedAt: new Date(),
        result: executionOutput as any,
      },
      create: {
        organizationId: enrollment.organizationId,
        enrollmentId: enrollment.id,
        stepId: currentStep.id,
        stepOrder: currentStep.stepOrder,
        status: "COMPLETED" as SequenceExecutionStatus,
        executedAt: new Date(),
        result: executionOutput as any,
        idempotencyKey,
      },
    });

    // Advance Enrollment
    await this.advanceEnrollment(enrollment.id, nextStepOrder, steps, delayMinutesUntilNext);

    return {
      stepOrder: currentStep.stepOrder,
      stepType: currentStep.stepType,
      status: "COMPLETED",
      output: executionOutput,
      nextStepOrder,
      delayMinutesUntilNext,
    };
  }

  /**
   * Advances the enrollment state machine to next step or completes it
   */
  private static async advanceEnrollment(
    enrollmentId: string,
    nextStepOrder: number | null,
    allSteps: any[],
    delayMinutes: number = 0
  ) {
    if (nextStepOrder === null || nextStepOrder === undefined || nextStepOrder > allSteps.length) {
      await prisma.sequenceEnrollment.update({
        where: { id: enrollmentId },
        data: {
          status: "COMPLETED" as SequenceEnrollmentStatus,
          completedAt: new Date(),
          nextExecutionAt: null,
        },
      });
      return;
    }

    const nextStep = allSteps.find((s) => s.stepOrder === nextStepOrder);
    if (!nextStep) {
      await prisma.sequenceEnrollment.update({
        where: { id: enrollmentId },
        data: {
          status: "COMPLETED" as SequenceEnrollmentStatus,
          completedAt: new Date(),
          nextExecutionAt: null,
        },
      });
      return;
    }

    let nextExecutionAt = new Date(Date.now() + delayMinutes * 60 * 1000);
    if (nextStep.stepType === "WAIT_DELAY") {
      const stepDelay = (nextStep.config as any)?.delayMinutes || 0;
      nextExecutionAt = new Date(nextExecutionAt.getTime() + stepDelay * 60 * 1000);
    }

    await prisma.sequenceEnrollment.update({
      where: { id: enrollmentId },
      data: {
        currentStepOrder: nextStepOrder,
        nextExecutionAt,
      },
    });
  }

  /**
   * Evaluates branch condition on target entity
   */
  private static async evaluateBranchCondition(
    organizationId: string,
    targetEntityType: string,
    targetEntityId: string,
    conditionConfig?: any
  ) {
    if (!conditionConfig || !conditionConfig.field || !conditionConfig.operator) {
      return {
        matched: false,
        missingCondition: true,
        reason: "Condition configuration missing or incomplete",
        trueStepOrder: null,
        falseStepOrder: null,
      };
    }

    const { field, operator, value, trueStepOrder, falseStepOrder } = conditionConfig;
    let entityVal: any = null;

    if (targetEntityType === "CUSTOMER") {
      const c = await prisma.customer.findFirst({ where: { id: targetEntityId, organizationId } });
      entityVal = (c as any)?.[field];
    } else if (targetEntityType === "DEAL") {
      const d = await prisma.deal.findFirst({ where: { id: targetEntityId, organizationId } });
      entityVal = (d as any)?.[field];
    } else if (targetEntityType === "LEAD") {
      const l = await prisma.lead.findFirst({ where: { id: targetEntityId, organizationId } });
      entityVal = (l as any)?.[field];
    } else if (targetEntityType === "CONTACT") {
      const ct = await prisma.contact.findFirst({ where: { id: targetEntityId, organizationId } });
      entityVal = (ct as any)?.[field];
    }

    let matched = false;
    switch (operator) {
      case "EQUALS":
        matched = String(entityVal).toLowerCase() === String(value).toLowerCase();
        break;
      case "NOT_EQUALS":
        matched = String(entityVal).toLowerCase() !== String(value).toLowerCase();
        break;
      case "GREATER_THAN":
        matched = Number(entityVal) > Number(value);
        break;
      case "LESS_THAN":
        matched = Number(entityVal) < Number(value);
        break;
      case "CONTAINS":
        matched = String(entityVal || "").toLowerCase().includes(String(value || "").toLowerCase());
        break;
      default:
        matched = false;
    }

    return {
      matched,
      field,
      entityVal,
      expectedVal: value,
      trueStepOrder: trueStepOrder !== undefined ? trueStepOrder : null,
      falseStepOrder: falseStepOrder !== undefined ? falseStepOrder : null,
    };
  }

  /**
   * Terminates active sequence enrollments when a target replies (Hard Stop 1: stopOnReply)
   */
  static async handleActivitySignal(signal: {
    organizationId: string;
    channel: string;
    activityType: string;
    customerId?: string | null;
    contactId?: string | null;
    leadId?: string | null;
  }) {
    const isReply =
      signal.activityType.toUpperCase().includes("RECEIVED") ||
      signal.activityType.toUpperCase().includes("INCOMING") ||
      signal.activityType.toUpperCase().includes("REPLY");

    if (!isReply) return;

    const targetConditions: any[] = [];
    if (signal.customerId) {
      targetConditions.push({ targetEntityType: "CUSTOMER", targetEntityId: signal.customerId });
    }
    if (signal.contactId) {
      targetConditions.push({ targetEntityType: "CONTACT", targetEntityId: signal.contactId });
    }
    if (signal.leadId) {
      targetConditions.push({ targetEntityType: "LEAD", targetEntityId: signal.leadId });
    }

    if (targetConditions.length === 0) return;

    // Find active enrollments
    const enrollments = await prisma.sequenceEnrollment.findMany({
      where: {
        organizationId: signal.organizationId,
        status: "ACTIVE",
        OR: targetConditions,
      },
      include: { sequence: true },
    });

    for (const enrollment of enrollments) {
      const exitCriteria = (enrollment.sequence.exitCriteria as any) || {};
      if (exitCriteria.stopOnReply !== false) {
        await prisma.sequenceEnrollment.update({
          where: { id: enrollment.id },
          data: {
            status: "TERMINATED_REPLY" as SequenceEnrollmentStatus,
            completedAt: new Date(),
            terminationReason: `Terminated automatically due to incoming activity reply on channel ${signal.channel}`,
            nextExecutionAt: null,
          },
        });

        await createAuditLog(signal.organizationId, "SEQUENCE_TERMINATED_REPLY", {
          enrollmentId: enrollment.id,
          sequenceId: enrollment.sequenceId,
          channel: signal.channel,
          activityType: signal.activityType,
        });
      }
    }
  }

  /**
   * Hard Stop 2: Terminates active sequence enrollments on opt-out
   */
  static async handleOptOutSignal(
    organizationId: string,
    targetEntityType: string,
    targetEntityId: string
  ) {
    const enrollments = await prisma.sequenceEnrollment.findMany({
      where: {
        organizationId,
        targetEntityType: targetEntityType.toUpperCase(),
        targetEntityId,
        status: { in: ["ACTIVE", "PAUSED"] },
      },
    });

    for (const enrollment of enrollments) {
      await prisma.sequenceEnrollment.update({
        where: { id: enrollment.id },
        data: {
          status: "TERMINATED_OPT_OUT" as SequenceEnrollmentStatus,
          completedAt: new Date(),
          terminationReason: "Target requested opt-out (doNotContact: true)",
          nextExecutionAt: null,
        },
      });

      await createAuditLog(organizationId, "SEQUENCE_TERMINATED_OPT_OUT", {
        enrollmentId: enrollment.id,
        targetEntityType,
        targetEntityId,
      });
    }
  }

  /**
   * Hard Stop 3: Terminates active sequence enrollments on conversion / deal won
   */
  static async handleConversionSignal(
    organizationId: string,
    targetEntityType: string,
    targetEntityId: string
  ) {
    const enrollments = await prisma.sequenceEnrollment.findMany({
      where: {
        organizationId,
        targetEntityType: targetEntityType.toUpperCase(),
        targetEntityId,
        status: { in: ["ACTIVE", "PAUSED"] },
      },
    });

    for (const enrollment of enrollments) {
      await prisma.sequenceEnrollment.update({
        where: { id: enrollment.id },
        data: {
          status: "TERMINATED_CONVERTED" as SequenceEnrollmentStatus,
          completedAt: new Date(),
          terminationReason: "Target successfully converted or deal was won",
          nextExecutionAt: null,
        },
      });

      await createAuditLog(organizationId, "SEQUENCE_TERMINATED_CONVERTED", {
        enrollmentId: enrollment.id,
        targetEntityType,
        targetEntityId,
      });
    }
  }

  /**
   * Target verification helper
   */
  private static async verifyTargetEligibility(
    organizationId: string,
    entityType: string,
    entityId: string
  ) {
    let entity: any = null;
    switch (entityType) {
      case "CUSTOMER":
        entity = await prisma.customer.findFirst({ where: { id: entityId, organizationId } });
        break;
      case "CONTACT":
        entity = await prisma.contact.findFirst({ where: { id: entityId, organizationId } });
        break;
      case "LEAD":
        entity = await prisma.lead.findFirst({ where: { id: entityId, organizationId } });
        break;
      default:
        throw new Error(`Unsupported target entity type: ${entityType}`);
    }

    if (!entity) {
      throw new Error(`Target ${entityType} ${entityId} not found in this organization`);
    }

    // Check opt-out flags
    if (entity.doNotContact === true || entity.consentMarketing === false) {
      throw new Error(`Target ${entityType} ${entityId} has opted out of communications (doNotContact is true)`);
    }

    return entity;
  }

  private static async checkTargetOptedOut(
    organizationId: string,
    entityType: string,
    entityId: string
  ): Promise<boolean> {
    try {
      const entity = await this.verifyTargetEligibility(organizationId, entityType, entityId);
      return !!(entity.doNotContact || entity.consentMarketing === false);
    } catch {
      return true;
    }
  }

  private static async checkTargetConverted(
    organizationId: string,
    entityType: string,
    entityId: string
  ): Promise<boolean> {
    if (entityType === "LEAD") {
      const lead = await prisma.lead.findFirst({ where: { id: entityId, organizationId } });
      return !!(lead?.status === "WON" || (lead as any)?.isConverted);
    }
    if (entityType === "DEAL") {
      const deal = await prisma.deal.findFirst({ where: { id: entityId, organizationId } });
      return !!(deal?.stage?.toLowerCase().includes("won") || deal?.stage?.toLowerCase().includes("closed won"));
    }
    return false;
  }
}
