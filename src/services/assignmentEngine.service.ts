import { prisma } from "../lib/prisma";
import { findMatchingAssignmentRule } from "../utils/assignmentRuleMatcher";
import { getActiveAssignmentRules } from "./assignmentRule.service";
import { getRoundRobinAssignee } from "./strategy/roundRobin.strategy";
import { getEqualDistributionAssignee } from "./strategy/equalDistribution.strategy";
import { LeadActivityType, LeadAssignmentStrategy } from "@prisma/client";
import { getCountryAssignee } from "./strategy/country.strategy";
import { getLanguageAssignee } from "./strategy/language.strategy";
import { getPinCodeAssignee } from "./strategy/pincode.strategy";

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
                territory: lead.territory,
                product: lead.product,
                city: lead.city,
                state: lead.state,
                country: lead.country,
                language: lead.language,
                pinCode: lead.pinCode,
                budget: lead.budget,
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
                input.organizationId,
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
    if (
        matchedRule.strategy ===
        LeadAssignmentStrategy.COUNTRY
    ) {
        assignedToId =
            await getCountryAssignee(
                input.organizationId,
                matchedRule.assigneeIds,
                lead.country
            );
    }

    if (
        matchedRule.strategy ===
        LeadAssignmentStrategy.LANGUAGE
    ) {
        assignedToId =
            await getLanguageAssignee(
                input.organizationId,
                matchedRule.assigneeIds,
                lead.language
            );
    }

    if (
        matchedRule.strategy ===
        LeadAssignmentStrategy.PIN_CODE
    ) {
        assignedToId =
            await getPinCodeAssignee(
                input.organizationId,
                matchedRule.assigneeIds,
                lead.pinCode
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
        await tx.leadAssignmentHistory.create({
            data: {
                organizationId: input.organizationId,
                leadId: lead.id,
                assignmentRuleId: matchedRule.id,
                strategy: matchedRule.strategy,
                assignedToId,
                assignedById: input.createdById,
                country: lead.country,
                language: lead.language,
                pinCode: lead.pinCode,
                reason: "Auto Assignment",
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