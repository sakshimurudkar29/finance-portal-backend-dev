console.log(process.env.DATABASE_URL);
import bcrypt from "bcryptjs";
import { prisma } from "../lib/prisma";

export async function seedRoles() {
  const passwordHash = await bcrypt.hash("ChangeMe123!", 10);
  const demoPasswordHash = await bcrypt.hash("Zyoris!", 10);

  // Create roles
  const roles = [
    { id: "role_admin", name: "ADMIN", description: "Administrator role" },
    { id: "role_ceo", name: "CEO", description: "Chief Executive Officer" },
    { id: "role_cfo", name: "CFO", description: "Chief Financial Officer" },
    { id: "role_sales_head", name: "SALES_HEAD", description: "Sales Head" },
    { id: "role_operations_head", name: "OPERATIONS_HEAD", description: "Operations Head" },
    { id: "role_user", name: "USER", description: "Regular user role" },
    { id: "role_sales_executive", name: "SALES_EXECUTIVE", description: "Sales Executive" },
    { id: "role_project_manager", name: "PROJECT_MANAGER", description: "Project Manager" },
    { id: "role_hr_manager", name: "HR_MANAGER", description: "HR Manager" },
    { id: "role_hr_executive", name: "HR_EXECUTIVE", description: "HR Executive" },
    { id: "role_finance_manager", name: "FINANCE_MANAGER", description: "Finance Manager" },
    { id: "role_finance_executive", name: "FINANCE_EXECUTIVE", description: "Finance Executive" },
    { id: "role_marketing_manager", name: "MARKETING_MANAGER", description: "Marketing Manager" },
    { id: "role_marketing_executive", name: "MARKETING_EXECUTIVE", description: "Marketing Executive" },
    { id: "role_support_executive", name: "SUPPORT_EXECUTIVE", description: "Support Executive" },
    { id: "role_client_success_manager", name: "CLIENT_SUCCESS_MANAGER", description: "Client Success Manager" },
    { id: "role_viewer", name: "VIEWER", description: "Read Only User" },
    { id: "role_manager", name: "MANAGER", description: "Manager role" },
    { id: "role_sales_user", name: "SALES_USER", description: "Sales User role" },
  ];

  for (const role of roles) {
    await prisma.role.upsert({
      where: { name: role.name },
      create: { id: role.id, name: role.name, description: role.description },
      update: {
        description: role.description,
      },
    });
  }

  // Get or create default organization
  const org = await prisma.organization.upsert({
    where: { slug: "zyoris" },
    create: { name: "Zyoris", slug: "zyoris" },
    update: {},
  });

  // Create users
  const users = [
    { email: "admin@zyoris.local", name: "ADMIN", roleId: "role_admin" },
    { email: "ceo@zyoris.local", name: "CEO", roleId: "role_ceo" },
    { email: "cfo@zyoris.local", name: "CFO", roleId: "role_cfo" },
    { email: "sales@zyoris.local", name: "SALES_HEAD", roleId: "role_sales_head" },
    { email: "ops@zyoris.local", name: "OPERATIONS_HEAD", roleId: "role_operations_head" },
  ];

  for (const u of users) {
    const user = await prisma.user.upsert({
      where: { email: u.email },
      create: { email: u.email, name: u.name, password: passwordHash, roleId: u.roleId, organizationId: org.id },
      update: { roleId: u.roleId, organizationId: org.id },
    });
    await prisma.organizationMembership.upsert({
      where: { organizationId_userId: { organizationId: org.id, userId: user.id } },
      create: { organizationId: org.id, userId: user.id, roleId: u.roleId },
      update: { roleId: u.roleId },
    });
  }

  // Demo user
  const demoUser = await prisma.user.upsert({
    where: { email: "demo@zyoris.local" },
    create: {
      email: "demo@zyoris.local",
      name: "Demo User",
      password: demoPasswordHash,
      roleId: "role_admin",
      organizationId: org.id,
      designation: "Demo Operator",
      companyName: "Zyoris Demo Corp",
      companyAbout: "Simulated enterprise dataset for investor previews",
      businessType: "SaaS",
    },
    update: { roleId: "role_admin", organizationId: org.id },
  });
  await prisma.organizationMembership.upsert({
    where: { organizationId_userId: { organizationId: org.id, userId: demoUser.id } },
    create: { organizationId: org.id, userId: demoUser.id, roleId: "role_admin" },
    update: { roleId: "role_admin" },
  });
}