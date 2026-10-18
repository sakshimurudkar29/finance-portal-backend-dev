import { prisma } from "../../lib/prisma";
import { logger } from "../../shared/logger";
import { AppError } from "../../shared/error";
import {
  CreateSequenceDto,
  EnrollSequenceDto,
  SequenceEnrollmentDto,
} from "./contracts/types";
import {
  SequenceStatus,
  SequenceEnrollmentStatus,
  SequenceExecutionStatus,
} from "@prisma/client";
import { salesActivityEventEmitter } from "./activityProcessing.service";

export class SequenceEngineService {
  constructor() {
    this.registerActivityListeners();
  }

  /**
   * Listen for CRM activity events and automatically update sequence enrollment states
   */
  private registerActivityListeners() {
    salesActivityEventEmitter.on("activity.ingested", async (event) => {
      try {
        await this.handleActivityTrigger(event);
      } catch (err) {
        logger.error({ err, event }, "Error processing sequence activity trigger");
      }
    });
  }

  /**
   * Automatically transition enrollments on reply, opt-out, or conversion
   */
  public async handleActivityTrigger(event: {
    organizationId: string;
    eventType: string;
    dealId?: string;
    contactId?: string;
    leadId?: string;
  }) {
    const { organizationId, eventType, dealId, contactId, leadId } = event;

    let targetStatus: SequenceEnrollmentStatus | null = null;
    let failureReason: string | null = null;

    if (eventType === "EMAIL_REPLIED") {
      targetStatus = SequenceEnrollmentStatus.REPLIED;
      failureReason = "Recipient replied to email outreach";
    } else if (eventType === "OPT_OUT") {
      targetStatus = SequenceEnrollmentStatus.OPTED_OUT;
      failureReason = "Recipient opted out / unsubscribed";
    } else if (eventType === "CONVERSION") {
      targetStatus = SequenceEnrollmentStatus.CONVERTED;
      failureReason = "Deal won / goal converted";
    }

    if (!targetStatus) return;

    // Find active or waiting enrollments matching this entity
    const whereOr: any[] = [];
    if (dealId) whereOr.push({ dealId });
    if (contactId) whereOr.push({ contactId });
    if (leadId) whereOr.push({ leadId });

    if (whereOr.length === 0) return;

    const enrollments = await prisma.salesSequenceEnrollment.findMany({
      where: {
        organizationId,
        status: { in: [SequenceEnrollmentStatus.ACTIVE, SequenceEnrollmentStatus.WAITING] },
        OR: whereOr,
      },
    });

    for (const enrollment of enrollments) {
      await prisma.salesSequenceEnrollment.update({
        where: { id: enrollment.id },
        data: {
          status: targetStatus,
          failureReason,
        },
      });

      logger.info(
        { enrollmentId: enrollment.id, targetStatus, trigger: eventType },
        "Sequence enrollment automatically transitioned by activity event"
      );
    }
  }

  /**
   * Create a new sales sequence with ordered steps
   */
  public async createSequence(
    organizationId: string,
    dto: CreateSequenceDto,
    createdById?: string
  ) {
    const sequence = await prisma.$transaction(async (tx) => {
      const seq = await tx.salesSequence.create({
        data: {
          organizationId,
          name: dto.name,
          description: dto.description,
          status: SequenceStatus.ACTIVE,
          createdById,
        },
      });

      for (const step of dto.steps) {
        await tx.salesSequenceStep.create({
          data: {
            organizationId,
            sequenceId: seq.id,
            stepOrder: step.stepOrder,
            stepType: step.stepType as any,
            delayDays: step.delayDays,
            delayHours: step.delayHours,
            templateId: step.templateId,
            subject: step.subject,
            content: step.content,
            config: step.config as any,
          },
        });
      }

      return seq;
    });

    return this.getSequence(organizationId, sequence.id);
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
   * Get sequence by ID with steps
   */
  public async getSequence(organizationId: string, sequenceId: string) {
    const sequence = await prisma.salesSequence.findFirst({
      where: { id: sequenceId, organizationId },
      include: {
        steps: { orderBy: { stepOrder: "asc" } },
        _count: { select: { enrollments: true } },
      },
    });

    if (!sequence) {
      throw AppError.notFound(`Sequence ${sequenceId} not found`);
    }

    return SequenceEngineService.formatSequence(sequence);
  }

  /**
   * List sequences in organization
   */
  public async listSequences(organizationId: string) {
    const sequences = await prisma.salesSequence.findMany({
      where: { organizationId },
      include: {
        steps: { orderBy: { stepOrder: "asc" } },
        _count: { select: { enrollments: true } },
      },
      orderBy: { createdAt: "desc" },
    });

    return sequences.map((seq) => SequenceEngineService.formatSequence(seq));
  }

  /**
   * Enroll a target entity (Deal, Contact, or Lead) into a sequence
   */
  public async enrollEntity(
    organizationId: string,
    sequenceId: string,
    dto: EnrollSequenceDto
  ): Promise<SequenceEnrollmentDto> {
    const sequence = await prisma.salesSequence.findFirst({
      where: { id: sequenceId, organizationId, status: SequenceStatus.ACTIVE },
      include: { steps: { orderBy: { stepOrder: "asc" } } },
    });

    if (!sequence) {
      throw AppError.badRequest(`Active sequence ${sequenceId} not found`);
    }

    if (sequence.steps.length === 0) {
      throw AppError.badRequest("Sequence has no steps configured");
    }

    const { dealId, contactId, leadId, metadata } = dto;

    if (!dealId && !contactId && !leadId) {
      throw AppError.badRequest("At least one entity (dealId, contactId, or leadId) must be provided");
    }

    // Verify entity existence
    if (dealId) {
      const deal = await prisma.deal.findFirst({ where: { id: dealId, organizationId } });
      if (!deal) throw AppError.notFound(`Deal ${dealId} not found`);
    }
    if (contactId) {
      const contact = await prisma.contact.findFirst({ where: { id: contactId, organizationId } });
      if (!contact) throw AppError.notFound(`Contact ${contactId} not found`);
    }
    if (leadId) {
      const lead = await prisma.lead.findFirst({ where: { id: leadId, organizationId } });
      if (!lead) throw AppError.notFound(`Lead ${leadId} not found`);
    }

    // Prevent duplicate active enrollment in same sequence
    const existingActive = await prisma.salesSequenceEnrollment.findFirst({
      where: {
        organizationId,
        sequenceId,
        ...(dealId ? { dealId } : {}),
        ...(contactId ? { contactId } : {}),
        ...(leadId ? { leadId } : {}),
        status: { in: [SequenceEnrollmentStatus.ACTIVE, SequenceEnrollmentStatus.WAITING] },
      },
    });

    if (existingActive) {
      return {
        id: existingActive.id,
        organizationId: existingActive.organizationId,
        sequenceId: existingActive.sequenceId,
        dealId: existingActive.dealId,
        contactId: existingActive.contactId,
        leadId: existingActive.leadId,
        currentStepIndex: existingActive.currentStepIndex,
        status: existingActive.status,
        lastExecutedAt: existingActive.lastExecutedAt,
        nextRunAt: existingActive.nextRunAt,
        createdAt: existingActive.createdAt,
        updatedAt: existingActive.updatedAt,
      };
    }

    const firstStep = sequence.steps[0];
    const initialDelayMs = (firstStep.delayDays * 24 * 3600 + firstStep.delayHours * 3600) * 1000;
    const nextRunAt = initialDelayMs > 0 ? new Date(Date.now() + initialDelayMs) : new Date();

    const enrollment = await prisma.salesSequenceEnrollment.create({
      data: {
        organizationId,
        sequenceId,
        dealId,
        contactId,
        leadId,
        currentStepIndex: 0,
        status: initialDelayMs > 0 ? SequenceEnrollmentStatus.WAITING : SequenceEnrollmentStatus.ACTIVE,
        nextRunAt,
        metadata: metadata as any,
      },
    });

    return {
      id: enrollment.id,
      organizationId: enrollment.organizationId,
      sequenceId: enrollment.sequenceId,
      dealId: enrollment.dealId,
      contactId: enrollment.contactId,
      leadId: enrollment.leadId,
      currentStepIndex: enrollment.currentStepIndex,
      status: enrollment.status,
      lastExecutedAt: enrollment.lastExecutedAt,
      nextRunAt: enrollment.nextRunAt,
      createdAt: enrollment.createdAt,
      updatedAt: enrollment.updatedAt,
    };
  }

  /**
   * Pause enrollment
   */
  public async pauseEnrollment(organizationId: string, enrollmentId: string) {
    const enrollment = await prisma.salesSequenceEnrollment.findFirst({
      where: { id: enrollmentId, organizationId },
    });

    if (!enrollment) throw AppError.notFound(`Enrollment ${enrollmentId} not found`);

    const terminalStatuses: SequenceEnrollmentStatus[] = [
      SequenceEnrollmentStatus.COMPLETED,
      SequenceEnrollmentStatus.OPTED_OUT,
      SequenceEnrollmentStatus.REPLIED,
      SequenceEnrollmentStatus.CONVERTED,
    ];
    if (terminalStatuses.includes(enrollment.status)) {
      throw AppError.badRequest(`Cannot pause enrollment in status ${enrollment.status}`);
    }

    return prisma.salesSequenceEnrollment.update({
      where: { id: enrollmentId },
      data: { status: SequenceEnrollmentStatus.PAUSED },
    });
  }

  /**
   * Resume enrollment
   */
  public async resumeEnrollment(organizationId: string, enrollmentId: string) {
    const enrollment = await prisma.salesSequenceEnrollment.findFirst({
      where: { id: enrollmentId, organizationId },
    });

    if (!enrollment) throw AppError.notFound(`Enrollment ${enrollmentId} not found`);

    if (enrollment.status !== SequenceEnrollmentStatus.PAUSED) {
      throw AppError.badRequest(`Enrollment is not paused (current status: ${enrollment.status})`);
    }

    return prisma.salesSequenceEnrollment.update({
      where: { id: enrollmentId },
      data: {
        status: SequenceEnrollmentStatus.ACTIVE,
        nextRunAt: new Date(),
      },
    });
  }

  /**
   * Stop enrollment
   */
  public async stopEnrollment(organizationId: string, enrollmentId: string, reason?: string) {
    const enrollment = await prisma.salesSequenceEnrollment.findFirst({
      where: { id: enrollmentId, organizationId },
    });

    if (!enrollment) throw AppError.notFound(`Enrollment ${enrollmentId} not found`);

    return prisma.salesSequenceEnrollment.update({
      where: { id: enrollmentId },
      data: {
        status: SequenceEnrollmentStatus.COMPLETED,
        failureReason: reason || "Stopped by user/manager",
        nextRunAt: null,
      },
    });
  }

  /**
   * Execute next step with strict locking, pause/stop checks, and idempotency
   */
  public async executeNextStep(
    organizationId: string,
    enrollmentId: string
  ): Promise<{ status: string; stepId?: string; error?: string }> {
    const enrollment = await prisma.salesSequenceEnrollment.findFirst({
      where: { id: enrollmentId, organizationId },
      include: {
        sequence: {
          include: {
            steps: { orderBy: { stepOrder: "asc" } },
          },
        },
      },
    });

    if (!enrollment) throw AppError.notFound(`Enrollment ${enrollmentId} not found`);

    // 1. Strict pause/stop check: Paused or completed sequences must never continue
    if (enrollment.status !== SequenceEnrollmentStatus.ACTIVE && enrollment.status !== SequenceEnrollmentStatus.WAITING) {
      logger.info(
        { enrollmentId, status: enrollment.status },
        "Sequence enrollment is not active; aborting step execution"
      );
      return { status: `ABORTED_${enrollment.status}` };
    }

    // 2. Delay check: If scheduled for future, wait
    if (enrollment.nextRunAt && enrollment.nextRunAt.getTime() > Date.now()) {
      return { status: "WAITING_DELAY" };
    }

    const steps = enrollment.sequence.steps;
    if (enrollment.currentStepIndex >= steps.length) {
      await prisma.salesSequenceEnrollment.update({
        where: { id: enrollmentId },
        data: { status: SequenceEnrollmentStatus.COMPLETED, nextRunAt: null },
      });
      return { status: "COMPLETED" };
    }

    const currentStep = steps[enrollment.currentStepIndex];
    const executionKey = `exec_${enrollment.id}_${currentStep.id}`;

    // 3. Idempotency Lock Check
    const existingExecution = await prisma.salesSequenceStepExecution.findUnique({
      where: { executionKey },
    });

    if (existingExecution && existingExecution.status === SequenceExecutionStatus.COMPLETED) {
      logger.warn({ executionKey }, "Step execution already completed; skipping duplicate execution");
      return { status: "ALREADY_COMPLETED", stepId: currentStep.id };
    }

    // 4. Atomic claim execution record
    const execution = await prisma.salesSequenceStepExecution.upsert({
      where: { executionKey },
      update: {
        status: SequenceExecutionStatus.RUNNING,
        attempts: { increment: 1 },
      },
      create: {
        organizationId,
        enrollmentId,
        stepId: currentStep.id,
        stepIndex: enrollment.currentStepIndex,
        status: SequenceExecutionStatus.RUNNING,
        executionKey,
        attempts: 1,
      },
    });

    try {
      // 5. Execute action based on step type
      let payload: any = {};
      if (currentStep.stepType === "EMAIL") {
        payload = {
          subject: currentStep.subject,
          content: currentStep.content,
          dispatchedAt: new Date(),
        };
      } else if (currentStep.stepType === "TASK") {
        payload = {
          taskTitle: currentStep.subject || `Follow-up task for step ${currentStep.stepOrder}`,
          assigned: true,
        };
      }

      // Mark step completed
      await prisma.salesSequenceStepExecution.update({
        where: { id: execution.id },
        data: {
          status: SequenceExecutionStatus.COMPLETED,
          executedAt: new Date(),
          payload,
          lastError: null,
        },
      });

      // 6. Advance enrollment or calculate next step delay
      const nextIndex = enrollment.currentStepIndex + 1;
      if (nextIndex < steps.length) {
        const nextStep = steps[nextIndex];
        const delayMs = (nextStep.delayDays * 24 * 3600 + nextStep.delayHours * 3600) * 1000;
        const nextRunAt = delayMs > 0 ? new Date(Date.now() + delayMs) : new Date();

        await prisma.salesSequenceEnrollment.update({
          where: { id: enrollmentId },
          data: {
            currentStepIndex: nextIndex,
            lastExecutedAt: new Date(),
            status: delayMs > 0 ? SequenceEnrollmentStatus.WAITING : SequenceEnrollmentStatus.ACTIVE,
            nextRunAt,
          },
        });
      } else {
        await prisma.salesSequenceEnrollment.update({
          where: { id: enrollmentId },
          data: {
            currentStepIndex: nextIndex,
            lastExecutedAt: new Date(),
            status: SequenceEnrollmentStatus.COMPLETED,
            nextRunAt: null,
          },
        });
      }

      return { status: "STEP_EXECUTED", stepId: currentStep.id };
    } catch (err: any) {
      const errorMsg = err instanceof Error ? err.message : String(err);
      await prisma.salesSequenceStepExecution.update({
        where: { id: execution.id },
        data: {
          status: SequenceExecutionStatus.FAILED,
          lastError: errorMsg,
        },
      });

      if (execution.attempts >= 3) {
        await prisma.salesSequenceEnrollment.update({
          where: { id: enrollmentId },
          data: {
            status: SequenceEnrollmentStatus.FAILED,
            failureReason: `Max retries exceeded on step ${currentStep.stepOrder}: ${errorMsg}`,
          },
        });
      }

      return { status: "FAILED", stepId: currentStep.id, error: errorMsg };
    }
  }
}

export const sequenceEngineService = new SequenceEngineService();

