import { prisma } from "../../lib/prisma";
import { reconcilePnLExpenses } from "./expenseCoordinator.service";

export async function getPnLReport(organizationId: string) {
  const [revenues, pnlExpenses] = await Promise.all([
    prisma.revenue.findMany({
      where: { organizationId },
    }),
    reconcilePnLExpenses(organizationId),
  ]);

  const totalRevenue = revenues.reduce(
    (sum, item) => sum + item.amount,
    0
  );

  const totalExpenses = pnlExpenses.totalExpenses;
  const profit = totalRevenue - totalExpenses;

  return {
    totalRevenue,
    totalExpenses,
    externalExpensesTotal: pnlExpenses.externalExpensesTotal,
    internalExpensesTotal: pnlExpenses.internalExpensesTotal,
    flaggedDuplicates: pnlExpenses.flaggedDuplicates,
    potentialDuplicateAmount: pnlExpenses.potentialDuplicateAmount,
    adjustedExpensesIfDuplicatesExcluded: pnlExpenses.adjustedExpensesIfDuplicatesExcluded,
    profit,
    loss: profit < 0,
  };
}

export async function getRevenueReport(organizationId: string) {
  const revenues = await prisma.revenue.findMany({
    where: { organizationId },
    orderBy: {
      date: "desc",
    },
  });

  const total = revenues.reduce(
    (sum, item) => sum + item.amount,
    0
  );

  return {
    total,
    count: revenues.length,
    data: revenues,
  };
}

export async function getExpenseReport(organizationId: string) {
  const pnlExpenses = await reconcilePnLExpenses(organizationId);

  return {
    total: pnlExpenses.totalExpenses,
    externalTotal: pnlExpenses.externalExpensesTotal,
    internalTotal: pnlExpenses.internalExpensesTotal,
    count: pnlExpenses.externalExpensesCount + pnlExpenses.internalExpensesCount,
    data: pnlExpenses.externalExpenses,
    internalExpenses: pnlExpenses.validInternalExpenses,
    flaggedDuplicates: pnlExpenses.flaggedDuplicates,
    potentialDuplicateAmount: pnlExpenses.potentialDuplicateAmount,
  };
}

export async function getCashVsAccrualReport(organizationId: string) {
  const [invoices, payments, revenues] = await Promise.all([
    prisma.invoice.findMany({
      where: {
        organizationId,
        status: { in: ["SENT", "PARTIALLY_PAID", "PAID", "OVERDUE"] },
      },
      select: {
        id: true,
        totalAmount: true,
        paidAmount: true,
        balanceDue: true,
        status: true,
      },
    }),
    prisma.payment.findMany({
      where: {
        invoice: { organizationId },
        status: { in: ["PAID", "REFUNDED"] },
      },
      select: {
        id: true,
        amount: true,
        status: true,
        events: {
          select: { metadata: true, status: true },
        },
      },
    }),
    prisma.revenue.findMany({
      where: { organizationId },
      select: { amount: true },
    }),
  ]);

  const invoicedRevenue = Number(
    invoices.reduce((sum, inv) => sum + (Number(inv.totalAmount) || 0), 0).toFixed(2)
  );

  const outstandingReceivables = Number(
    invoices
      .filter((inv) => ["SENT", "PARTIALLY_PAID", "OVERDUE"].includes(inv.status))
      .reduce((sum, inv) => sum + (Number(inv.balanceDue) || 0), 0)
      .toFixed(2)
  );

  let cashCollected = 0;
  for (const p of payments) {
    if (p.status === "REFUNDED") continue;
    if (p.status !== "PAID") continue;
    const originalAmount = Number(p.amount || 0);
    let totalRefunded = 0;
    if (Array.isArray(p.events)) {
      for (const evt of p.events) {
        const meta = evt.metadata as Record<string, any> | null;
        if (meta && meta.refundAmount !== undefined && meta.refundAmount !== null) {
          totalRefunded += Number(meta.refundAmount);
        }
      }
    }
    cashCollected += Math.max(0, originalAmount - totalRefunded);
  }
  cashCollected = Number(cashCollected.toFixed(2));

  const accrualRevenue = Number(
    revenues.reduce((sum, rev) => sum + (Number(rev.amount) || 0), 0).toFixed(2)
  );

  const accrualVsCashVariance = Number((accrualRevenue - cashCollected).toFixed(2));
  const invoicedVsCashVariance = Number((invoicedRevenue - cashCollected).toFixed(2));

  return {
    invoicedRevenue,
    cashCollected,
    outstandingReceivables,
    accrualRevenue,
    accrualVsCashVariance,
    invoicedVsCashVariance,
    invoiceCount: invoices.length,
    paymentCount: payments.length,
  };
}
