import { prisma } from "../lib/prisma";

export async function seedDemoData() {
  console.log("🌱 Seeding Zyoris Monday Demo Data...");

  const org = await prisma.organization.upsert({
    where: { slug: "zyoris" },
    create: { name: "Zyoris", slug: "zyoris" },
    update: {},
  });

  const demoUser = await prisma.user.findUnique({ where: { email: "demo@zyoris.local" } }) 
    || await prisma.user.findFirst({ where: { organizationId: org.id } });

  if (!demoUser) {
    console.error("❌ No demo user found. Run seedRoles first.");
    return;
  }

  const now = new Date();
  const fourHoursAgo = new Date(now.getTime() - 4 * 60 * 60 * 1000);
  const yesterday = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  const twoDaysAgo = new Date(now.getTime() - 48 * 60 * 60 * 1000);

  // 1. Create 3 leads 4 hours ago
  const leadsData = [
    { name: "Acme Corp Cloud Migration Lead", company: "Acme Corp", email: "procurement@acmecorp.com", phone: "+1-555-0101", status: "NEW" as const },
    { name: "Apex Industries Expansion", company: "Apex Industries", email: "contracts@apex.com", phone: "+1-555-0102", status: "NEW" as const },
    { name: "Horizon Tech Security Upgrade", company: "Horizon Tech", email: "ciso@horizontech.io", phone: "+1-555-0103", status: "NEW" as const },
  ];

  for (const l of leadsData) {
    const existing = await prisma.lead.findFirst({ where: { organizationId: org.id, email: l.email } });
    if (!existing) {
      await prisma.lead.create({
        data: {
          organizationId: org.id,
          name: l.name,
          company: l.company,
          email: l.email,
          phone: l.phone,
          status: l.status,
          assignedToId: demoUser.id,
          createdAt: fourHoursAgo,
        },
      });
    }
  }

  // 2. Create 2 overdue tasks & 2 high priority tasks due today
  const tasksData = [
    { title: "Review Acme Corp contract proposal & pricing discount", priority: "HIGH" as const, dueDate: yesterday, status: "TODO" as const },
    { title: "Follow up on overdue invoices from Global Retail ($45,000)", priority: "HIGH" as const, dueDate: yesterday, status: "IN_PROGRESS" as const },
    { title: "Review North territory lead conversion drop (-12%) with sales team", priority: "HIGH" as const, dueDate: now, status: "TODO" as const },
    { title: "Prepare Monday executive demo briefing for stakeholders", priority: "HIGH" as const, dueDate: now, status: "IN_PROGRESS" as const },
  ];

  for (const t of tasksData) {
    const existing = await prisma.task.findFirst({ where: { organizationId: org.id, title: t.title } });
    if (!existing) {
      await prisma.task.create({
        data: {
          organizationId: org.id,
          title: t.title,
          priority: t.priority,
          dueDate: t.dueDate,
          status: t.status,
          assignedToId: demoUser.id,
          createdAt: twoDaysAgo,
        },
      });
    }
  }

  // 3. Create 1 urgent client email from Acme Corp
  const existingEmail = await prisma.email.findFirst({ where: { organizationId: org.id, subject: { contains: "Acme Corp" } } });
  if (!existingEmail) {
    await prisma.email.create({
      data: {
        organizationId: org.id,
        to: "demo@zyoris.local",
        subject: "URGENT: Acme Corp Contract Proposal & Pricing Discount Review",
        body: "Hi Ayush / Team, we need immediate confirmation on our contract proposal and the 5% pricing drop before close of business today so our executive board can sign off.",
        status: "SENT",
        sentById: demoUser.id,
        createdAt: fourHoursAgo,
      },
    });
  }

  // 4. Create 2 overdue invoices
  const invoicesData = [
    { clientName: "Acme Corp Enterprise", dueDate: twoDaysAgo, amount: 45000 },
    { clientName: "Global Retail Solutions", dueDate: twoDaysAgo, amount: 12500 },
  ];

  for (const inv of invoicesData) {
    const existingInv = await prisma.invoice.findFirst({ where: { organizationId: org.id, clientName: inv.clientName } });
    if (!existingInv) {
      const createdInv = await prisma.invoice.create({
        data: {
          organizationId: org.id,
          clientName: inv.clientName,
          dueDate: inv.dueDate,
          status: "OVERDUE",
        },
      });
      await prisma.invoiceItem.create({
        data: {
          invoiceId: createdInv.id,
          description: "Enterprise SaaS License Q3",
          quantity: 1,
          price: inv.amount,
        },
      });
    }
  }

  // 5. Create 3 deals updated recently
  const dealsData = [
    { name: "Acme Corp Contract Renewal ($120,000)", stage: "HOT" as const, amount: 120000, sourceSystem: "CRM" },
    { name: "Apex Industries Analytics Suite ($50,000)", stage: "WARM" as const, amount: 50000, sourceSystem: "CRM" },
    { name: "Horizon Tech Security Deployment ($25,000)", stage: "WON" as const, amount: 25000, sourceSystem: "CRM" },
  ];

  for (const d of dealsData) {
    const existingDeal = await prisma.deal.findFirst({ where: { organizationId: org.id, name: d.name } });
    if (!existingDeal) {
      await prisma.deal.create({
        data: {
          organizationId: org.id,
          name: d.name,
          stage: d.stage,
          amount: d.amount,
          currency: "USD",
          sourceSystem: d.sourceSystem,
          assignedToId: demoUser.id,
          updatedAt: fourHoursAgo,
        },
      });
    }
  }

  // 6. Create 1 high-priority activity note mentioning a pricing drop
  const noteMessage = "URGENT / HIGH PRIORITY NOTE: Pricing drop of 5% requested on the Acme Corp deal proposal ($120k). Needs executive approval right away.";
  const existingAct = await prisma.activity.findFirst({ where: { organizationId: org.id, message: noteMessage } });
  if (!existingAct) {
    await prisma.activity.create({
      data: {
        organizationId: org.id,
        entityType: "DEAL",
        entityId: demoUser.id,
        type: "NOTE",
        message: noteMessage,
        createdById: demoUser.id,
        createdAt: fourHoursAgo,
      },
    });
  }

  console.log("✅ Monday Demo Data successfully seeded!");
}
