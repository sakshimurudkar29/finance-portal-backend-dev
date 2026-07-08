import { prisma } from "../../lib/prisma";

export async function getPnLReport() {
  const [revenues, expenses] = await Promise.all([
    prisma.revenue.findMany(),
    prisma.expense.findMany(),
  ]);

  const totalRevenue = revenues.reduce(
    (sum, item) => sum + item.amount,
    0
  );

  const totalExpenses = expenses.reduce(
    (sum, item) => sum + item.amount,
    0
  );

  const profit = totalRevenue - totalExpenses;

  return {
    totalRevenue,
    totalExpenses,
    profit,
    loss: profit < 0,
  };
}

export async function getRevenueReport() {
  const revenues = await prisma.revenue.findMany({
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

export async function getExpenseReport() {
  const expenses = await prisma.expense.findMany({
    orderBy: {
      date: "desc",
    },
  });

  const total = expenses.reduce(
    (sum, item) => sum + item.amount,
    0
  );

  return {
    total,
    count: expenses.length,
    data: expenses,
  };
}