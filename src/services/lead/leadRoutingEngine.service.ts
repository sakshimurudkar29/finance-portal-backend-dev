import { LeadActivityType, LeadAssignmentStrategy, Prisma } from "@prisma/client";
import { prisma } from "../../lib/prisma";
import { logger } from "../../shared/logger";
import { AppError, ErrorCode } from "../../shared/error";
import {
  Rep,
  RoutingOutput,
  RoutingOutputSchema,
} from "../../validators/scoringRouting.validator";
import { assignLeadByRule } from "../assignmentEngine.service";

export interface RouteLeadOptions {
  leadId: string;
  organizationId?: string | null;
  userId?: string | null;
}

export class LeadRoutingEngine {
  /**
   * Routes a lead deterministically using capacity-aware rep evaluation or
   * database-driven assignment rules (round-robin, territory, pincode, etc.).
   */
  async routeLead(
    options: RouteLeadOptions,
    reps?: Rep[]
  ): Promise<RoutingOutput> {
    const { leadId, organizationId, userId } = options;

    if (!leadId || leadId.trim().length === 0) {
      throw new AppError(ErrorCode.VALIDATION_ERROR, "Lead ID is required", 400);
    }

    logger.info({ leadId, organizationId, repCount: reps?.length }, "Routing lead");

    // ─────────────────────────────────────────────────────────────────────────
    // PATH 1: CAPACITY-AWARE REP EVALUATION (When explicit reps are provided)
    // ─────────────────────────────────────────────────────────────────────────
    if (reps && reps.length > 0) {
      const available = reps.filter((rep) => rep.capacity > 0);

      if (available.length === 0) {
        logger.warn({ leadId }, "No capacity available among provided reps");
        throw new AppError(ErrorCode.SERVICE_UNAVAILABLE, "No capacity available", 503);
      }

      // Deterministic load-aware assignment (highest capacity first, then tie-break by ID)
      const sorted = [...available].sort((a, b) => {
        if (b.capacity !== a.capacity) {
          return b.capacity - a.capacity;
        }
        return a.id.localeCompare(b.id);
      });
      const assignedRep = sorted[0];

      const auditTrail = [
        `Lead ${leadId} entered routing engine`,
        `Checked ${reps.length} reps for capacity (${available.length} available)`,
        `Assigned to ${assignedRep.id} due to highest capacity (${assignedRep.capacity})`,
      ];

      // If lead exists in DB, attempt to persist assignment safely
      if (organizationId) {
        await this.persistRepAssignment(leadId, organizationId, assignedRep.id, userId, auditTrail);
      }

      const result: RoutingOutput = {
        assignedOwnerId: assignedRep.id,
        routingRuleMatched: "Highest Capacity Rule",
        auditTrail,
        assignedToName: assignedRep.name,
        leadId,
        routedAt: new Date().toISOString(),
      };

      return RoutingOutputSchema.parse(result);
    }

    // ─────────────────────────────────────────────────────────────────────────
    // PATH 2: RULE-BASED DATABASE ROUTING ENGINE
    // ─────────────────────────────────────────────────────────────────────────
    if (!organizationId) {
      // If no reps provided and no org context, check if lead exists to get org
      const dbLead = await prisma.lead.findUnique({
        where: { id: leadId },
        select: { id: true, organizationId: true },
      });
      if (!dbLead) {
        throw new AppError(ErrorCode.NOT_FOUND, "Lead not found", 404);
      }
      return this.routeLead({ leadId, organizationId: dbLead.organizationId, userId });
    }

    const lead = await prisma.lead.findFirst({
      where: { id: leadId, organizationId },
      include: {
        assignedTo: { select: { id: true, name: true, email: true } },
      },
    });

    if (!lead) {
      throw new AppError(ErrorCode.NOT_FOUND, "Lead not found in this organization", 404);
    }

    // Try matching active assignment rules
    const ruleAssignment = await assignLeadByRule({
      leadId,
      organizationId,
      createdById: userId ?? "system",
    });

    if (ruleAssignment) {
      const assignedUser = await prisma.user.findUnique({
        where: { id: ruleAssignment.assignedToId },
        select: { id: true, name: true, email: true },
      });

      const auditTrail = [
        `Lead ${leadId} entered rule-based routing engine`,
        `Matched assignment rule '${ruleAssignment.assignmentRuleId}'`,
        `Executed strategy '${ruleAssignment.strategy}'`,
        `Assigned to user '${assignedUser?.name || ruleAssignment.assignedToId}'`,
      ];

      const result: RoutingOutput = {
        assignedOwnerId: ruleAssignment.assignedToId,
        routingRuleMatched: `${ruleAssignment.strategy} Rule`,
        auditTrail,
        assignedToName: assignedUser?.name ?? undefined,
        assignmentRuleId: ruleAssignment.assignmentRuleId,
        strategy: ruleAssignment.strategy,
        leadId,
        routedAt: new Date().toISOString(),
      };

      return RoutingOutputSchema.parse(result);
    }

    // Fallback if no rule matches: Find active sales reps in org
    const orgUsers = await prisma.user.findMany({
      where: {
        organizationId,
        isActive: true,
      },
      select: { id: true, name: true, email: true },
      take: 10,
    });

    if (orgUsers.length === 0) {
      throw new AppError(ErrorCode.SERVICE_UNAVAILABLE, "No available representatives in organization", 503);
    }

    // Assign to first available active user as default owner
    const defaultUser = orgUsers[0];
    const auditTrail = [
      `Lead ${leadId} entered routing engine`,
      `No specific assignment rule matched; applying fallback organization assignment`,
      `Assigned to active representative '${defaultUser.name}'`,
    ];

    await this.persistRepAssignment(leadId, organizationId, defaultUser.id, userId, auditTrail);

    const result: RoutingOutput = {
      assignedOwnerId: defaultUser.id,
      routingRuleMatched: "Default Active Representative",
      auditTrail,
      assignedToName: defaultUser.name,
      leadId,
      routedAt: new Date().toISOString(),
    };

    return RoutingOutputSchema.parse(result);
  }

  /**
   * Retrieves routing status, current assignment, and audit history for a lead.
   */
  async getLeadRoutingStatus(organizationId: string, leadId: string) {
    const lead = await prisma.lead.findFirst({
      where: { id: leadId, organizationId },
      include: {
        assignedTo: { select: { id: true, name: true, email: true } },
        assignments: {
          orderBy: { assignedAt: "desc" },
          take: 5,
          include: {
            assignedTo: { select: { id: true, name: true, email: true } },
            assignedBy: { select: { id: true, name: true, email: true } },
          },
        },
        assignmentHistory: {
          orderBy: { id: "desc" },
          take: 5,
          include: {
            assignedTo: { select: { id: true, name: true } },
            assignmentRule: { select: { id: true, name: true, strategy: true } },
          },
        },
      },
    });

    if (!lead) {
      throw new AppError(ErrorCode.NOT_FOUND, "Lead not found in this organization", 404);
    }

    const auditTrail: string[] = [];
    if (lead.assignedTo) {
      auditTrail.push(`Currently assigned to ${lead.assignedTo.name} (${lead.assignedTo.email})`);
    } else {
      auditTrail.push("Lead is currently unassigned");
    }

    for (const h of lead.assignmentHistory) {
      auditTrail.push(
        `Assignment via ${h.strategy}${h.assignmentRule ? ` (${h.assignmentRule.name})` : ""}: assigned to ${h.assignedTo?.name || h.assignedToId || "representative"}`
      );
    }

    return {
      leadId: lead.id,
      assignedOwnerId: lead.assignedToId,
      assignedOwner: lead.assignedTo,
      isAssigned: !!lead.assignedToId,
      routingRuleMatched: lead.assignmentHistory[0]?.strategy || (lead.assignedToId ? "MANUAL" : "UNASSIGNED"),
      recentAssignments: lead.assignments,
      assignmentHistory: lead.assignmentHistory,
      auditTrail,
    };
  }

  /**
   * Persists assignment to Lead, LeadAssignment, and LeadActivity if the assigned user exists in DB.
   */
  private async persistRepAssignment(
    leadId: string,
    organizationId: string,
    assignedUserId: string,
    creatorUserId?: string | null,
    auditTrail?: string[]
  ): Promise<void> {
    try {
      // Verify user exists and belongs to the same organization (strict tenant isolation)
      const user = await prisma.user.findFirst({
        where: { id: assignedUserId, organizationId },
      });

      if (!user) {
        // If user is not in DB (e.g. test mock "rep_2"), skip DB persistence
        return;
      }

      await prisma.$transaction(async (tx) => {
        await tx.lead.update({
          where: { id: leadId },
          data: { assignedToId: user.id },
        });

        await tx.leadAssignment.create({
          data: {
            leadId,
            assignedToId: user.id,
            assignedById: creatorUserId ?? null,
          },
        });

        await tx.leadAssignmentHistory.create({
          data: {
            organizationId,
            leadId,
            strategy: LeadAssignmentStrategy.EQUAL_DISTRIBUTION,
            assignedToId: user.id,
            assignedById: creatorUserId ?? null,
            reason: auditTrail?.[2] || "Capacity-based routing",
          },
        });

        await tx.leadActivity.create({
          data: {
            leadId,
            type: LeadActivityType.ASSIGNED,
            message: `Lead routed to ${user.name}`,
            createdById: creatorUserId ?? null,
            metadata: {
              assignedUserId: user.id,
              auditTrail,
            } as Prisma.InputJsonValue,
          },
        });
      });
    } catch (err: any) {
      logger.warn({ err: err.message, leadId, assignedUserId }, "Could not persist assignment to DB");
    }
  }
}

export const leadRoutingEngine = new LeadRoutingEngine();
