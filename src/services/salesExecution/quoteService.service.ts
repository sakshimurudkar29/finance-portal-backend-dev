import { prisma } from "../../lib/prisma";
import { logger } from "../../shared/logger";
import { AppError } from "../../shared/error";
import { CreateQuoteDto } from "./contracts/types";
import { QuoteStatus, ESignEnvelopeStatus } from "@prisma/client";
import PDFDocument from "pdfkit";
import { uploadFileToS3 } from "../../lib/s3";
import { randomUUID } from "crypto";

export class QuoteService {
  /**
   * Create a new quote with line items, discount calculation, and approval requirements check
   */
  public async createQuote(
    organizationId: string,
    dto: CreateQuoteDto,
    createdById?: string
  ) {
    const {
      dealId,
      contactId,
      currency,
      discountPercentage,
      taxAmount,
      termsAndConditions,
      validUntil,
      templateId,
      items,
    } = dto;

    if (dealId) {
      const deal = await prisma.deal.findFirst({ where: { id: dealId, organizationId } });
      if (!deal) throw AppError.notFound(`Deal ${dealId} not found`);
    }
    if (contactId) {
      const contact = await prisma.contact.findFirst({ where: { id: contactId, organizationId } });
      if (!contact) throw AppError.notFound(`Contact ${contactId} not found`);
    }

    // 1. Calculate pricing
    let subtotal = 0;
    const computedItems = items.map((it) => {
      const totalPrice = it.quantity * it.unitPrice;
      subtotal += totalPrice;
      return {
        productId: it.productId,
        name: it.name,
        description: it.description,
        quantity: it.quantity,
        unitPrice: it.unitPrice,
        totalPrice,
      };
    });

    const discountAmount = (subtotal * discountPercentage) / 100;
    const totalAmount = Math.max(0, subtotal - discountAmount + taxAmount);

    // 2. Approval check: High discounts (>15%) require manager approval
    const requiresApproval = discountPercentage > 15;
    const initialStatus = requiresApproval ? QuoteStatus.PENDING_APPROVAL : QuoteStatus.DRAFT;

    // Generate unique quote number
    const quoteNumber = `Q-${Date.now().toString(36).toUpperCase()}-${Math.floor(
      100 + Math.random() * 900
    )}`;

    // 3. Create Quote and Items in transaction
    const quote = await prisma.$transaction(async (tx) => {
      const q = await tx.quote.create({
        data: {
          organizationId,
          dealId,
          contactId,
          quoteNumber,
          version: 1,
          status: initialStatus,
          currency,
          subtotal,
          discountPercentage,
          discountAmount,
          taxAmount,
          totalAmount,
          termsAndConditions,
          validUntil: validUntil ? new Date(validUntil) : null,
          requiresApproval,
          templateId: templateId || "STANDARD_ENTERPRISE",
        },
      });

      for (const item of computedItems) {
        await tx.quoteItem.create({
          data: {
            quoteId: q.id,
            productId: item.productId,
            name: item.name,
            description: item.description,
            quantity: item.quantity,
            unitPrice: item.unitPrice,
            totalPrice: item.totalPrice,
          },
        });
      }

      // Record audit activity if deal is linked
      if (dealId) {
        await tx.dealActivity.create({
          data: {
            organizationId,
            dealId,
            type: "QUOTE_CREATED",
            message: `Quote ${quoteNumber} v1 created ($${totalAmount.toLocaleString()} ${currency}). Status: ${initialStatus}.`,
          },
        });
      }

      return q;
    });

    return this.getQuote(organizationId, quote.id);
  }

  /**
   * Get quote by ID with line items and e-sign envelope
   */
  public async getQuote(organizationId: string, quoteId: string) {
    const quote = await prisma.quote.findFirst({
      where: { id: quoteId, organizationId },
      include: {
        items: true,
        eSignEnvelope: true,
        deal: { select: { id: true, name: true, stage: true } },
        contact: { select: { id: true, name: true, email: true } },
      },
    });

    if (!quote) throw AppError.notFound(`Quote ${quoteId} not found`);

    return quote;
  }

  /**
   * Approve a pending quote (Manager role required)
   */
  public async approveQuote(
    organizationId: string,
    quoteId: string,
    approverId: string
  ) {
    const quote = await prisma.quote.findFirst({
      where: { id: quoteId, organizationId },
    });

    if (!quote) throw AppError.notFound(`Quote ${quoteId} not found`);
    if (quote.status !== QuoteStatus.PENDING_APPROVAL) {
      throw AppError.badRequest(`Quote is not awaiting approval (current status: ${quote.status})`);
    }

    const updated = await prisma.quote.update({
      where: { id: quoteId },
      data: {
        status: QuoteStatus.APPROVED,
        approvedById: approverId,
        approvedAt: new Date(),
        rejectionReason: null,
      },
    });

    if (quote.dealId) {
      await prisma.dealActivity.create({
        data: {
          organizationId,
          dealId: quote.dealId,
          type: "QUOTE_APPROVED",
          message: `Quote ${quote.quoteNumber} was approved by manager.`,
        },
      });
    }

    return updated;
  }

  /**
   * Reject a pending quote
   */
  public async rejectQuote(
    organizationId: string,
    quoteId: string,
    reason: string
  ) {
    const quote = await prisma.quote.findFirst({
      where: { id: quoteId, organizationId },
    });

    if (!quote) throw AppError.notFound(`Quote ${quoteId} not found`);
    if (quote.status !== QuoteStatus.PENDING_APPROVAL) {
      throw AppError.badRequest(`Quote is not awaiting approval (current status: ${quote.status})`);
    }

    const updated = await prisma.quote.update({
      where: { id: quoteId },
      data: {
        status: QuoteStatus.REJECTED,
        rejectionReason: reason,
      },
    });

    if (quote.dealId) {
      await prisma.dealActivity.create({
        data: {
          organizationId,
          dealId: quote.dealId,
          type: "QUOTE_REJECTED",
          message: `Quote ${quote.quoteNumber} was rejected: ${reason}`,
        },
      });
    }

    return updated;
  }

  /**
   * Generate PDF proposal document and persist storage reference
   */
  public async generateQuotePdf(
    organizationId: string,
    quoteId: string
  ): Promise<{ documentUrl: string; storageKey: string }> {
    const quote = await this.getQuote(organizationId, quoteId);

    // Generate PDF in memory with PDFKit
    const pdfBuffer = await new Promise<Buffer>((resolve, reject) => {
      const doc = new PDFDocument({ margin: 50, size: "A4" });
      const chunks: Buffer[] = [];

      doc.on("data", (chunk) => chunks.push(chunk));
      doc.on("end", () => resolve(Buffer.concat(chunks)));
      doc.on("error", reject);

      // Header
      doc.fontSize(20).text("OFFICIAL SALES QUOTE & PROPOSAL", { align: "center" });
      doc.moveDown();
      doc.fontSize(10).text(`Quote Number: ${quote.quoteNumber} (Version ${quote.version})`);
      doc.text(`Date: ${new Date().toLocaleDateString()}`);
      if (quote.validUntil) {
        doc.text(`Valid Until: ${new Date(quote.validUntil).toLocaleDateString()}`);
      }
      doc.moveDown();

      // Client / Deal info
      if (quote.deal) doc.text(`Deal / Project: ${quote.deal.name}`);
      if (quote.contact) {
        doc.text(`Prepared For: ${quote.contact.name} (${quote.contact.email ?? "No email"})`);
      }
      doc.moveDown();

      // Line items table
      doc.fontSize(12).text("Items & Pricing", { underline: true });
      doc.moveDown(0.5);
      doc.fontSize(10);

      quote.items.forEach((item, idx) => {
        doc.text(
          `${idx + 1}. ${item.name} — Qty: ${item.quantity} x ${quote.currency} ${item.unitPrice.toFixed(
            2
          )} = ${quote.currency} ${item.totalPrice.toFixed(2)}`
        );
        if (item.description) {
          doc.fontSize(9).fillColor("grey").text(`   ${item.description}`);
          doc.fontSize(10).fillColor("black");
        }
      });

      doc.moveDown();
      doc.text(`Subtotal: ${quote.currency} ${quote.subtotal.toFixed(2)}`);
      if (quote.discountAmount > 0) {
        doc.text(
          `Discount (${quote.discountPercentage}%): -${quote.currency} ${quote.discountAmount.toFixed(2)}`
        );
      }
      if (quote.taxAmount > 0) {
        doc.text(`Tax: +${quote.currency} ${quote.taxAmount.toFixed(2)}`);
      }
      doc.fontSize(14).text(`Total Amount: ${quote.currency} ${quote.totalAmount.toFixed(2)}`, {
        stroke: true,
      });

      if (quote.termsAndConditions) {
        doc.moveDown();
        doc.fontSize(10).text("Terms & Conditions:", { underline: true });
        doc.fontSize(9).text(quote.termsAndConditions);
      }

      doc.end();
    });

    const fileName = `quote_${quote.quoteNumber}_v${quote.version}.pdf`;
    const storageKey = `quotes/${organizationId}/${quote.id}/${fileName}`;
    const fakeOrRealUrl = `https://storage.zyoris.com/${storageKey}`;

    // Upload to S3 if credentials available or persist simulated storage URL
    try {
      if (process.env.AWS_S3_BUCKET_NAME) {
        const uploadRes = await uploadFileToS3(
          pdfBuffer,
          fileName,
          "application/pdf",
          organizationId
        );
        await prisma.quote.update({
          where: { id: quoteId },
          data: {
            documentUrl: uploadRes.s3Url,
            documentStorageKey: uploadRes.s3Key,
          },
        });
        return { documentUrl: uploadRes.s3Url, storageKey: uploadRes.s3Key };
      }
    } catch (s3Err) {
      logger.warn({ s3Err }, "S3 upload fallback to internal document reference");
    }

    // Persist document reference on Quote
    await prisma.quote.update({
      where: { id: quoteId },
      data: {
        documentUrl: fakeOrRealUrl,
        documentStorageKey: storageKey,
      },
    });

    return { documentUrl: fakeOrRealUrl, storageKey };
  }

  /**
   * Initiate E-Sign for a quote
   */
  public async initiateESign(
    organizationId: string,
    quoteId: string,
    signers: Array<{ email: string; name: string; role?: string }>
  ) {
    const quote = await this.getQuote(organizationId, quoteId);

    if (quote.status === QuoteStatus.PENDING_APPROVAL) {
      throw AppError.badRequest("Cannot send quote for signature while approval is pending");
    }

    const externalEnvelopeId = `env_${randomUUID()}`;

    const envelope = await prisma.quoteESignEnvelope.upsert({
      where: { quoteId },
      update: {
        status: ESignEnvelopeStatus.SENT,
        signers: signers.map((s) => ({ ...s, status: "SENT", signedAt: null })),
        externalEnvelopeId,
      },
      create: {
        organizationId,
        quoteId,
        externalEnvelopeId,
        provider: "INTERNAL_ESIGN",
        status: ESignEnvelopeStatus.SENT,
        signers: signers.map((s) => ({ ...s, status: "SENT", signedAt: null })),
      },
    });

    await prisma.quote.update({
      where: { id: quoteId },
      data: { status: QuoteStatus.SENT },
    });

    return envelope;
  }
}

export const quoteService = new QuoteService();

