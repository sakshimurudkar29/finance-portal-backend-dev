import {
  FinanceExpenseCategory,
  FinanceExpenseStatus,
} from "@prisma/client";
import { prisma } from "../lib/prisma";

export async function seedFinance() {
  const organizations = await prisma.organization.findMany({
    include: {
      users: true,
    },
  });

  for (const organization of organizations) {
    const submittedBy = organization.users[0];

    if (!submittedBy) continue;

    const count = await prisma.financeExpense.count({
      where: {
        organizationId: organization.id,
      },
    });

    if (count > 0) {
      console.log(
        `Finance data already exists for ${organization.name}. Skipping.`
      );
      continue;
    }

    await prisma.financeExpense.createMany({
      data: [
        {
          organizationId: organization.id,
          submittedById: submittedBy.id,
          category: FinanceExpenseCategory.OFFICE,
          status: FinanceExpenseStatus.APPROVED,
          amount: 2500,
          description: "Office supplies",
          expenseDate: new Date(),
        },
        {
          organizationId: organization.id,
          submittedById: submittedBy.id,
          category: FinanceExpenseCategory.TRAVEL,
          status: FinanceExpenseStatus.APPROVED,
          amount: 8000,
          description: "Business travel",
          expenseDate: new Date(),
        },
        {
          organizationId: organization.id,
          submittedById: submittedBy.id,
          category: FinanceExpenseCategory.SALARY,
          status: FinanceExpenseStatus.APPROVED,
          amount: 75000,
          description: "Employee salary",
          expenseDate: new Date(),
        },
        {
          organizationId: organization.id,
          submittedById: submittedBy.id,
          category: FinanceExpenseCategory.MARKETING,
          status: FinanceExpenseStatus.APPROVED,
          amount: 12000,
          description: "Marketing campaign",
          expenseDate: new Date(),
        },
        {
          organizationId: organization.id,
          submittedById: submittedBy.id,
          category: FinanceExpenseCategory.OTHER,
          status: FinanceExpenseStatus.APPROVED,
          amount: 1500,
          description: "Miscellaneous expense",
          expenseDate: new Date(),
        },
      ],
    });

    console.log(`Finance data seeded for ${organization.name}`);
  }

  console.log("Finance seed completed.");
}