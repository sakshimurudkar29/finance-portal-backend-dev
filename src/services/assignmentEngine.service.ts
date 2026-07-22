import { prisma } from "../lib/prisma";
import { findMatchingAssignmentRule } from "../utils/assignmentRuleMatcher";
import { getActiveAssignmentRules } from "./assignmentRule.service";
import { getRoundRobinAssignee } from "./strategy/roundRobin.strategy";
import { getEqualDistributionAssignee } from "./strategy/equalDistribution.strategy";
import { LeadActivityType, LeadAssignmentStrategy } from "@prisma/client";

type AssignLeadInput = {
    leadId: string;
    organizationId: string;
    createdById: string;
};

export async function assignLeadByRule(
    input: AssignLeadInput
) {
    const lead = await prisma.lead.findFirst({
        where: {
            id: input.leadId,
            organizationId: input.organizationId,
        },
    });

    if (!lead) {
        return null;
    }

    const rules =
        await getActiveAssignmentRules(
            input.organizationId
        );

    if (!rules.length) {
        return null;
    }

    const matchedRule =
        findMatchingAssignmentRule(
            rules,
            {
                territory:
                    lead.territory,
                product:
                    lead.product,
                city:
                    lead.city,
                state:
                    lead.state,
                budget:
                    lead.budget,
            }
        );

    if (!matchedRule) {
        return null;
    }

    let assignedToId:
        | string
        | null = null;

    if (
        matchedRule.strategy ===
        LeadAssignmentStrategy.ROUND_ROBIN
    ) {
        assignedToId =
            await getRoundRobinAssignee(
                matchedRule.id,
                matchedRule.assigneeIds
            );
    }

    if (
        matchedRule.strategy ===
        LeadAssignmentStrategy.EQUAL_DISTRIBUTION
    ) {
        assignedToId =
            await getEqualDistributionAssignee(
                input.organizationId,
                matchedRule.assigneeIds
            );
    }

    if (!assignedToId) {
        return null;
    }

    await prisma.$transaction(async (tx) => {
        await tx.lead.update({
            where: {
                id: lead.id,
            },
            data: {
                assignedToId,
            },
        });

        await tx.leadAssignment.create({
            data: {
                leadId: lead.id,
                assignedToId,
                assignedById:
                    input.createdById,
            },
        });

        await tx.leadActivity.create({
            data: {
                leadId: lead.id,
                type: LeadActivityType.ASSIGNED,
                message:
                    "Lead auto assigned",
                createdById:
                    input.createdById,
                metadata: {
                    assignmentRuleId:
                        matchedRule.id,
                    strategy:
                        matchedRule.strategy,
                },
            },
        });
    });

    return {
        leadId: lead.id,
        assignedToId,
        assignmentRuleId:
            matchedRule.id,
        strategy:
            matchedRule.strategy,
    };
}