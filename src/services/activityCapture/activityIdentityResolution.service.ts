import { PrismaClient } from "@prisma/client";
import { prisma as defaultPrisma } from "../../lib/prisma";
import {
  IdentityResolutionStatus,
  NormalizedActivityContract,
} from "../../contracts/capturedActivity.contract";
import { resolveCustomerIdentity } from "../customerResolutionService";
import { normalizeEmail, normalizePhone } from "../../utils/identityNormalization";

export interface ActivityIdentityResolutionResult {
  identityStatus: IdentityResolutionStatus;
  confidence: number;
  matchReasons: string[];
  customerId: string | null;
  contactId: string | null;
  companyId: string | null;
  dealId: string | null;
  leadId: string | null;
  isAmbiguous: boolean;
  manualReviewRequired: boolean;
  candidateCustomerIds: string[];
  candidateDealIds: string[];
  candidateContactIds: string[];
  candidateIdentities?: any[];
  conflictingFields?: string[];
  reviewReason?: string;
}

export class ActivityIdentityResolutionService {
  /**
   * Resolves CRM identity for an incoming normalized activity.
   * Enforces:
   * 1. Deterministic matching first (known IDs, exact email/phone, external IDs, deal references).
   * 2. Confidence-based matching second (via existing Customer Core resolution engine).
   * 3. Ambiguous match detection routing to manual review (prevents silent false linking).
   */
  async resolveActivityIdentity(
    contract: NormalizedActivityContract,
    tx: any = defaultPrisma
  ): Promise<ActivityIdentityResolutionResult> {
    const orgId = contract.organizationId;
    const matchReasons: string[] = [];

    let customerId: string | null = contract.customerId || null;
    let contactId: string | null = contract.contactId || null;
    let companyId: string | null = contract.companyId || null;
    let dealId: string | null = contract.dealId || null;
    let leadId: string | null = contract.leadId || null;

    // ─── STEP 1: Deal Reference Inheritance ────────────────────────────────
    if (dealId) {
      const deal = await tx.deal.findFirst({
        where: { id: dealId, organizationId: orgId },
        select: { id: true, customerId: true, contactId: true, companyId: true, leadId: true },
      });
      if (deal) {
        matchReasons.push("EXPLICIT_DEAL_REFERENCE");
        if (!customerId && deal.customerId) customerId = deal.customerId;
        if (!contactId && deal.contactId) contactId = deal.contactId;
        if (!companyId && deal.companyId) companyId = deal.companyId;
        if (!leadId && deal.leadId) leadId = deal.leadId;
      }
    }

    // ─── STEP 2: Extract Primary External Contact Signals ──────────────────
    // Find the first external participant with email or phone
    const primaryParticipant = contract.participants.find((p) => p.isExternal) || contract.participants[0];
    const candidateEmail = normalizeEmail(primaryParticipant?.email || contract.actor?.email);
    const candidatePhone = normalizePhone(primaryParticipant?.phone || contract.actor?.phone);

    // ─── STEP 3: Delegate to Existing Customer Core Identity Resolution ─────
    const coreResolution = await resolveCustomerIdentity(
      orgId,
      {
        email: candidateEmail || undefined,
        phone: candidatePhone || undefined,
        contactId: contactId || undefined,
        companyId: companyId || undefined,
        leadId: leadId || undefined,
        externalId: contract.externalId || undefined,
        externalSystem: contract.source,
      },
      tx
    );

    // Case 3A: Ambiguous Match / Conflicting Signals Detected
    if (coreResolution.isAmbiguous || (coreResolution.candidateCustomerIds && coreResolution.candidateCustomerIds.length > 1)) {
      const candidateIds = coreResolution.candidateCustomerIds || [];
      return {
        identityStatus: "AMBIGUOUS",
        confidence: 0.5,
        matchReasons: coreResolution.matchReasons,
        customerId: null, // DO NOT silently link an ambiguous match!
        contactId,
        companyId,
        dealId,
        leadId,
        isAmbiguous: true,
        manualReviewRequired: true,
        candidateCustomerIds: candidateIds,
        candidateDealIds: dealId ? [dealId] : [],
        candidateContactIds: contactId ? [contactId] : [],
        conflictingFields: ["email", "phone"],
        reviewReason: `Conflicting identity signals matched multiple customers: ${candidateIds.join(", ")}`,
      };
    }

    // Case 3B: Unambiguous Customer Match with High Confidence
    if (coreResolution.matched && coreResolution.customerId && coreResolution.identityConfidence >= 0.75) {
      customerId = coreResolution.customerId;
      matchReasons.push(...coreResolution.matchReasons);

      // Hydrate linked contact/company if available on customer record
      if (coreResolution.customer) {
        if (!contactId && coreResolution.customer.contactId) {
          contactId = coreResolution.customer.contactId;
        }
        if (!companyId && coreResolution.customer.companyId) {
          companyId = coreResolution.customer.companyId;
        }
        if (!leadId && coreResolution.customer.leadId) {
          leadId = coreResolution.customer.leadId;
        }
      }

      return {
        identityStatus: "RESOLVED",
        confidence: coreResolution.identityConfidence,
        matchReasons,
        customerId,
        contactId,
        companyId,
        dealId,
        leadId,
        isAmbiguous: false,
        manualReviewRequired: false,
        candidateCustomerIds: [customerId],
        candidateDealIds: dealId ? [dealId] : [],
        candidateContactIds: contactId ? [contactId] : [],
      };
    }

    // ─── STEP 4: Secondary Deterministic Lookup on Contact Table ────────────
    if (!customerId && (candidateEmail || candidatePhone)) {
      const candidateContacts = await tx.contact.findMany({
        where: {
          organizationId: orgId,
          OR: [
            ...(candidateEmail ? [{ email: { equals: candidateEmail, mode: "insensitive" as const } }] : []),
            ...(candidatePhone ? [{ phone: { contains: candidatePhone } }] : []),
          ],
        },
        select: { id: true, companyId: true },
        take: 5,
      });

      if (candidateContacts.length === 1) {
        const matchedContact = candidateContacts[0];
        contactId = matchedContact.id;
        if (!companyId && matchedContact.companyId) companyId = matchedContact.companyId;
        matchReasons.push("CONTACT_EXACT_MATCH");

        return {
          identityStatus: "RESOLVED",
          confidence: 0.85,
          matchReasons,
          customerId: null,
          contactId,
          companyId,
          dealId,
          leadId,
          isAmbiguous: false,
          manualReviewRequired: false,
          candidateCustomerIds: [],
          candidateDealIds: dealId ? [dealId] : [],
          candidateContactIds: [matchedContact.id],
        };
      } else if (candidateContacts.length > 1) {
        return {
          identityStatus: "AMBIGUOUS",
          confidence: 0.5,
          matchReasons: ["MULTIPLE_CONTACTS_MATCHED"],
          customerId: null,
          contactId: null,
          companyId,
          dealId,
          leadId,
          isAmbiguous: true,
          manualReviewRequired: true,
          candidateCustomerIds: [],
          candidateDealIds: dealId ? [dealId] : [],
          candidateContactIds: candidateContacts.map((c: any) => c.id),
          conflictingFields: ["email", "phone"],
          reviewReason: `Signals matched ${candidateContacts.length} distinct contact records in the organization.`,
        };
      }
    }

    // ─── STEP 5: Explicit known CRM IDs provided directly ───────────────────
    if (customerId || contactId || dealId || companyId || leadId) {
      matchReasons.push("EXPLICIT_CRM_REFERENCE");
      return {
        identityStatus: "RESOLVED",
        confidence: 0.95,
        matchReasons,
        customerId,
        contactId,
        companyId,
        dealId,
        leadId,
        isAmbiguous: false,
        manualReviewRequired: false,
        candidateCustomerIds: customerId ? [customerId] : [],
        candidateDealIds: dealId ? [dealId] : [],
        candidateContactIds: contactId ? [contactId] : [],
      };
    }

    // ─── STEP 6: Unresolved ────────────────────────────────────────────────
    return {
      identityStatus: "UNRESOLVED",
      confidence: 0.0,
      matchReasons: ["NO_CRM_IDENTITY_MATCHED"],
      customerId: null,
      contactId: null,
      companyId: null,
      dealId: null,
      leadId: null,
      isAmbiguous: false,
      manualReviewRequired: false,
      candidateCustomerIds: [],
      candidateDealIds: [],
      candidateContactIds: [],
    };
  }
}

export const activityIdentityResolutionService = new ActivityIdentityResolutionService();
