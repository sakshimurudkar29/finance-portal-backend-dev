import { prisma, PrismaTransactionClient } from "../lib/prisma";
import { CustomerEventProducer } from "../contracts/customerTimelineEvent.contract";
import { AppError } from "../shared/error";

type DbClient = typeof prisma | PrismaTransactionClient;

export async function resolveCustomerId(
  producer: CustomerEventProducer,
  entityId: string,
  organizationId: string,
  client: DbClient = prisma,
): Promise<string> {
  if (producer === "activity") {
    const activity = await client.activity.findFirst({ where: { id: entityId, organizationId }, select: { entityType: true, entityId: true } });
    if (!activity) throw AppError.badRequest("Activity does not belong to the supplied organization.");
    if (activity.entityType === "CONTACT") {
      const contact = await client.contact.findFirst({ where: { id: activity.entityId, organizationId }, select: { clientId: true } });
      if (contact?.clientId) return contact.clientId;
    }
    if (activity.entityType === "LEAD") return resolveLeadCustomer(client, activity.entityId, organizationId);
    if (activity.entityType === "DEAL") return resolveDealCustomer(client, activity.entityId, organizationId);
    if (activity.entityType === "COMPANY") throw AppError.badRequest("Company has no canonical customer link.");
  }

  if (producer === "deal") return resolveDealCustomer(client, entityId, organizationId);
  if (producer === "task") {
    const task = await client.task.findFirst({ where: { id: entityId, organizationId }, select: { leadId: true, dealId: true, projectId: true } });
    if (!task) throw AppError.badRequest("Task does not belong to the supplied organization.");
    if (task.dealId) return resolveDealCustomer(client, task.dealId, organizationId);
    if (task.leadId) return resolveLeadCustomer(client, task.leadId, organizationId);
    if (task.projectId) {
      const project = await client.project.findFirst({ where: { id: task.projectId, organizationId }, select: { clientId: true } });
      if (project?.clientId) return project.clientId;
    }
  }
  if (producer === "invoice") return resolveInvoiceCustomer(client, entityId, organizationId);
  if (producer === "payment") {
    const payment = await client.payment.findFirst({ where: { id: entityId }, select: { invoiceId: true, invoice: { select: { organizationId: true } } } });
    if (!payment || payment.invoice.organizationId !== organizationId) throw AppError.badRequest("Payment does not belong to the supplied organization.");
    return resolveInvoiceCustomer(client, payment.invoiceId, organizationId);
  }
  throw AppError.badRequest(`Unable to resolve a customer for ${producer} ${entityId}.`);
}

async function resolveLeadCustomer(client: DbClient, leadId: string, organizationId: string) {
  const lead = await client.lead.findFirst({ where: { id: leadId, organizationId }, select: { email: true, phone: true } });
  if (lead) {
    const customer = await client.client.findFirst({
      where: {
        organizationId,
        OR: [
          ...(lead.email ? [{ email: lead.email }] : []),
          ...(lead.phone ? [{ phone: lead.phone }] : []),
        ],
      },
      select: { id: true },
    });
    if (customer) return customer.id;
  }
  throw AppError.badRequest("Lead has no linked customer.");
}

async function resolveDealCustomer(client: DbClient, dealId: string, organizationId: string) {
  const deal = await client.deal.findFirst({ where: { id: dealId, organizationId }, select: { leadId: true } });
  if (deal?.leadId) return resolveLeadCustomer(client, deal.leadId, organizationId);
  throw AppError.badRequest("Deal has no linked customer.");
}

async function resolveInvoiceCustomer(client: DbClient, invoiceId: string, organizationId: string) {
  const invoice = await client.invoice.findFirst({ where: { id: invoiceId, organizationId }, select: { clientId: true, dealId: true } });
  if (invoice?.clientId) return invoice.clientId;
  if (invoice?.dealId) return resolveDealCustomer(client, invoice.dealId, organizationId);
  throw AppError.badRequest("Invoice has no linked customer.");
}

async function resolveCompanyCustomer(_client: DbClient, _companyId: string, _organizationId: string): Promise<never> {
  throw AppError.badRequest("Company has no canonical customer link.");
}