import { z } from "zod";

export const createContactRelationshipSchema = z.object({
  companyId: z.string().cuid().optional().nullable(),
});

export const updateContactRelationshipSchema = z.object({
  companyId: z.string().cuid().optional().nullable(),
});

export const createDealRelationshipSchema = z.object({
  contactId: z.string().cuid().optional().nullable(),
  companyId: z.string().cuid().optional().nullable(),
});

export const updateDealRelationshipSchema = z.object({
  contactId: z.string().cuid().optional().nullable(),
  companyId: z.string().cuid().optional().nullable(),
});