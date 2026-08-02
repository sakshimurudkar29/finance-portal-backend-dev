import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { AppError } from "../shared/error";

export const myCompanyRouter = Router();

const gstNumber = z.string().trim().toUpperCase()
  .regex(/^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]$/, "Invalid GST number");
const panNumber = z.string().trim().toUpperCase()
  .regex(/^[A-Z]{5}\d{4}[A-Z]$/, "Invalid PAN number");
const ifscCode = z.string().trim().toUpperCase()
  .regex(/^[A-Z]{4}0[A-Z0-9]{6}$/, "Invalid IFSC code");
const nullableText = z.string().trim().min(1).max(500).nullable().optional();

const createMyCompanySchema = z.object({
  isGstRegistered: z.boolean(),
  companyName: z.string().trim().min(2).max(120),
  legalName: nullableText,
  businessType: z.string().trim().min(1).max(500),
  incorporationDate: z.coerce.date().nullable().optional(),
  address: z.object({
    line1: z.string().trim().min(1).max(500),
    line2: nullableText,
    city: z.string().trim().min(1).max(200),
    state: z.string().trim().min(1).max(200),
    pincode: z.string().trim().min(3).max(20),
    country: z.string().trim().min(1).max(200),
  }),
  contact: z.object({
    phone: z.string().trim().min(7).max(25),
    email: z.string().trim().email(),
    website: z.string().trim().url().nullable().optional(),
  }),
  tax: z.object({
    gstNumber: gstNumber.nullable().optional(),
    panNumber: panNumber.nullable().optional(),
    cinNumber: nullableText,
  }),
  bank: z.object({
    bankName: z.string().trim().min(1).max(500),
    accountHolderName: z.string().trim().min(1).max(500),
    accountNumber: z.string().trim().min(4).max(64),
    ifscCode,
  }),
}).superRefine((value, ctx) => {
  if (value.isGstRegistered) {
    if (!value.legalName) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["legalName"], message: "legalName is required for GST-registered businesses" });
    if (!value.tax.gstNumber) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["tax", "gstNumber"], message: "gstNumber is required for GST-registered businesses" });
    if (!value.tax.panNumber) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["tax", "panNumber"], message: "panNumber is required for GST-registered businesses" });
  }
});

const updateMyCompanySchema = z.object({
  isGstRegistered: z.boolean().optional(),
  companyName: z.string().trim().min(2).max(120).optional(),
  legalName: nullableText,
  businessType: z.string().trim().min(1).max(500).nullable().optional(),
  incorporationDate: z.coerce.date().nullable().optional(),
  address: z.object({
    line1: nullableText, line2: nullableText, city: nullableText, state: nullableText,
    pincode: z.string().trim().min(3).max(20).nullable().optional(), country: nullableText,
  }).optional(),
  contact: z.object({
    phone: z.string().trim().min(7).max(25).nullable().optional(),
    email: z.string().trim().email().nullable().optional(),
    website: z.string().trim().url().nullable().optional(),
  }).optional(),
  tax: z.object({ gstNumber: gstNumber.nullable().optional(), panNumber: panNumber.nullable().optional(), cinNumber: nullableText }).optional(),
  bank: z.object({
    bankName: nullableText, accountHolderName: nullableText,
    accountNumber: z.string().trim().min(4).max(64).nullable().optional(), ifscCode: ifscCode.nullable().optional(),
  }).optional(),
});

type StoredProfile = Awaited<ReturnType<typeof prisma.organization.findUniqueOrThrow>>;

function canManageMyCompany(role?: string) {
  return role === "ADMIN" || role === "CEO";
}

function serializeProfile(org: NonNullable<StoredProfile>) {
  return {
    id: org.id,
    isGstRegistered: org.isGstRegistered,
    companyName: org.name,
    legalName: org.legalName,
    businessType: org.businessType,
    incorporationDate: org.incorporationDate,
    address: { line1: org.addressLine1, line2: org.addressLine2, city: org.city, state: org.state, pincode: org.pincode, country: org.country },
    contact: { phone: org.phone, email: org.email, website: org.website },
    tax: { gstNumber: org.gstNumber, panNumber: org.panNumber, cinNumber: org.cinNumber },
    bank: { bankName: org.bankName, accountHolderName: org.accountHolderName, accountNumber: org.accountNumber, ifscCode: org.ifscCode },
    createdAt: org.createdAt,
    updatedAt: org.updatedAt,
  };
}

function hasProfile(org: NonNullable<StoredProfile>) {
  return org.myCompanyProfileCreatedAt !== null;
}

function toProfileData(input: z.infer<typeof createMyCompanySchema>) {
  return {
    name: input.companyName, legalName: input.legalName ?? null, businessType: input.businessType,
    incorporationDate: input.incorporationDate ?? null, isGstRegistered: input.isGstRegistered,
    addressLine1: input.address.line1, addressLine2: input.address.line2 ?? null, city: input.address.city,
    state: input.address.state, pincode: input.address.pincode, country: input.address.country,
    phone: input.contact.phone, email: input.contact.email, website: input.contact.website ?? null,
    gstNumber: input.tax.gstNumber ?? null, panNumber: input.tax.panNumber ?? null, cinNumber: input.tax.cinNumber ?? null,
    bankName: input.bank.bankName, accountHolderName: input.bank.accountHolderName,
    accountNumber: input.bank.accountNumber, ifscCode: input.bank.ifscCode,
  };
}

function partialProfileData(input: z.infer<typeof updateMyCompanySchema>) {
  return {
    ...(input.companyName !== undefined ? { name: input.companyName } : {}),
    ...(input.legalName !== undefined ? { legalName: input.legalName } : {}),
    ...(input.businessType !== undefined ? { businessType: input.businessType } : {}),
    ...(input.incorporationDate !== undefined ? { incorporationDate: input.incorporationDate } : {}),
    ...(input.isGstRegistered !== undefined ? { isGstRegistered: input.isGstRegistered } : {}),
    ...(input.address?.line1 !== undefined ? { addressLine1: input.address.line1 } : {}),
    ...(input.address?.line2 !== undefined ? { addressLine2: input.address.line2 } : {}),
    ...(input.address?.city !== undefined ? { city: input.address.city } : {}),
    ...(input.address?.state !== undefined ? { state: input.address.state } : {}),
    ...(input.address?.pincode !== undefined ? { pincode: input.address.pincode } : {}),
    ...(input.address?.country !== undefined ? { country: input.address.country } : {}),
    ...(input.contact?.phone !== undefined ? { phone: input.contact.phone } : {}),
    ...(input.contact?.email !== undefined ? { email: input.contact.email } : {}),
    ...(input.contact?.website !== undefined ? { website: input.contact.website } : {}),
    ...(input.tax?.gstNumber !== undefined ? { gstNumber: input.tax.gstNumber } : {}),
    ...(input.tax?.panNumber !== undefined ? { panNumber: input.tax.panNumber } : {}),
    ...(input.tax?.cinNumber !== undefined ? { cinNumber: input.tax.cinNumber } : {}),
    ...(input.bank?.bankName !== undefined ? { bankName: input.bank.bankName } : {}),
    ...(input.bank?.accountHolderName !== undefined ? { accountHolderName: input.bank.accountHolderName } : {}),
    ...(input.bank?.accountNumber !== undefined ? { accountNumber: input.bank.accountNumber } : {}),
    ...(input.bank?.ifscCode !== undefined ? { ifscCode: input.bank.ifscCode } : {}),
  };
}

function validateGstState(profile: { isGstRegistered: boolean; legalName: string | null; gstNumber: string | null; panNumber: string | null }) {
  if (profile.isGstRegistered && (!profile.legalName || !profile.gstNumber || !profile.panNumber)) {
    throw AppError.badRequest("GST-registered businesses require legalName, tax.gstNumber, and tax.panNumber");
  }
}

async function currentOrganization(organizationId?: string | null) {
  if (!organizationId) throw AppError.badRequest("Organization ID missing");
  const organization = await prisma.organization.findUnique({ where: { id: organizationId } });
  if (!organization) throw AppError.notFound("Organization not found");
  return organization;
}

/**
 * @openapi
 * /api/my-company/create:
 *   post:
 *     tags: [My Company]
 *     summary: Create the current workspace's My Company profile
 *     description: One profile may exist per workspace. GST registered businesses must send legalName, tax.gstNumber and tax.panNumber.
 *     security: [{ bearerAuth: [] }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/MyCompanyCreateRequest'
 *     responses:
 *       201: { description: Company profile created }
 *       409: { description: Company profile already exists }
 */
myCompanyRouter.post("/create", async (req, res, next) => {
  try {
    if (!canManageMyCompany(req.user?.role)) return next(AppError.forbidden("Only organization administrators can manage My Company"));
    const input = createMyCompanySchema.parse(req.body);
    const org = await currentOrganization(req.user?.organizationId);
    if (hasProfile(org)) return next(AppError.conflict("My Company profile already exists"));
    const updated = await prisma.organization.update({ where: { id: org.id }, data: { ...toProfileData(input), myCompanyProfileCreatedAt: new Date() } });
    return res.status(201).json({ success: true, message: "Company profile created successfully", data: { id: updated.id } });
  } catch (error) { return next(error); }
});

/**
 * @openapi
 * /api/my-company/profile:
 *   get:
 *     tags: [My Company]
 *     summary: Get the current workspace's My Company profile
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200:
 *         description: Company profile with nested address, contact, tax and bank objects
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/MyCompanyProfile' }
 *       404: { description: Company profile not found }
 */
myCompanyRouter.get("/profile", async (req, res, next) => {
  try {
    const org = await currentOrganization(req.user?.organizationId);
    if (!hasProfile(org)) return next(AppError.notFound("Company profile not found"));
    return res.json(serializeProfile(org));
  } catch (error) { return next(error); }
});

/**
 * @openapi
 * /api/my-company/update:
 *   patch:
 *     tags: [My Company]
 *     summary: Partially update the current workspace's My Company profile
 *     security: [{ bearerAuth: [] }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema: { $ref: '#/components/schemas/MyCompanyUpdateRequest' }
 *     responses:
 *       200: { description: Company profile updated }
 *       404: { description: Company profile not found }
 */
myCompanyRouter.patch("/update", async (req, res, next) => {
  try {
    if (!canManageMyCompany(req.user?.role)) return next(AppError.forbidden("Only organization administrators can manage My Company"));
    const input = updateMyCompanySchema.parse(req.body);
    const org = await currentOrganization(req.user?.organizationId);
    if (!hasProfile(org)) return next(AppError.notFound("Company profile not found"));
    const data = partialProfileData(input);
    validateGstState({
      isGstRegistered: data.isGstRegistered ?? org.isGstRegistered,
      legalName: data.legalName !== undefined ? data.legalName : org.legalName,
      gstNumber: data.gstNumber !== undefined ? data.gstNumber : org.gstNumber,
      panNumber: data.panNumber !== undefined ? data.panNumber : org.panNumber,
    });
    await prisma.organization.update({ where: { id: org.id }, data });
    return res.json({ success: true, message: "Company profile updated successfully" });
  } catch (error) { return next(error); }
});

/**
 * @openapi
 * /api/my-company/delete:
 *   delete:
 *     tags: [My Company]
 *     summary: Reset the current workspace's My Company profile
 *     description: Keeps the workspace itself intact and clears only its business-profile data.
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: Company profile deleted }
 *       404: { description: Company profile not found }
 */
myCompanyRouter.delete("/delete", async (req, res, next) => {
  try {
    if (!canManageMyCompany(req.user?.role)) return next(AppError.forbidden("Only organization administrators can manage My Company"));
    const org = await currentOrganization(req.user?.organizationId);
    if (!hasProfile(org)) return next(AppError.notFound("Company profile not found"));
    await prisma.organization.update({ where: { id: org.id }, data: {
      legalName: null, businessType: null, incorporationDate: null, isGstRegistered: false, myCompanyProfileCreatedAt: null,
      addressLine1: null, addressLine2: null, city: null, state: null, pincode: null, country: null,
      phone: null, email: null, website: null, gstNumber: null, panNumber: null, cinNumber: null,
      bankName: null, accountHolderName: null, accountNumber: null, ifscCode: null,
    } });
    return res.json({ success: true, message: "Company profile deleted successfully" });
  } catch (error) { return next(error); }
});
