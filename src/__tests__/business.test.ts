import request from "supertest";
import path from "path";
import fs from "fs";

import app from "../app";

describe("Business Smoke Test", () => {
  jest.setTimeout(120000);

  let adminToken = "";
  let employeeToken = "";

  let adminUserId = "";
  let organizationId = "";
  let employeeId = "";

  const timestamp = Date.now();

  const admin = {
    name: "Smoke Admin",
    email: `admin${timestamp}@test.com`,
    password: "Password123!",
  };

  const employee = {
    name: "Smoke Employee",
    email: `employee${timestamp}@test.com`,
    password: "Password123!",
  };

  it("should complete business smoke test", async () => {
    // Register Admin
    const registerRes = await request(app)
      .post("/auth/register")
      .send({
        name: admin.name,
        email: admin.email,
        password: admin.password,
        role: "ADMIN",
      });

    expect(registerRes.status).toBe(201);

    adminUserId = registerRes.body.user.id;

    // Login Admin
    const loginRes = await request(app)
      .post("/auth/login")
      .send({
        email: admin.email,
        password: admin.password,
      });

    expect(loginRes.status).toBe(200);

    adminToken = loginRes.body.token;

    expect(adminToken).toBeDefined();

    // Create Organization
  const organizationRes = await request(app)
  .post("/organizations/create-org")
  .set("Authorization", `Bearer ${adminToken}`)
  .send({
    name: `Smoke Org ${timestamp}`,
    userId: adminUserId,
    companyAbout: "Smoke test organization",
    businessType: "Software",
  });

expect(organizationRes.status).toBe(201);

// IMPORTANT: use the new token returned after organization creation
adminToken = organizationRes.body.accessToken;

organizationId = organizationRes.body.organization.id;
expect(organizationId).toBeDefined();

    expect(organizationId).toBeDefined();

    // Create Employee
    const createEmployeeRes = await request(app)
      .post("/hr/employees/create")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        name: employee.name,
        email: employee.email,
        password: employee.password,
        roleId: "role_user",
        designation: "Software Engineer",
        department: "Engineering",
        joinDate: new Date().toISOString(),
        salary: 50000,
      });

    expect(createEmployeeRes.status).toBe(201);

    employeeId = createEmployeeRes.body.id;

    expect(employeeId).toBeDefined();

    // Login Employee
    const employeeLoginRes = await request(app)
      .post("/auth/login")
      .send({
        email: employee.email,
        password: employee.password,
      });

    expect(employeeLoginRes.status).toBe(200);

    employeeToken = employeeLoginRes.body.token;

    expect(employeeToken).toBeDefined();

    // Apply Leave
    const leaveRes = await request(app)
      .post("/hr/leaves/apply")
      .set("Authorization", `Bearer ${employeeToken}`)
      .send({
        startDate: new Date().toISOString(),
        endDate: new Date(Date.now() + 86400000).toISOString(),
        reason: "Smoke Test Leave",
        type: "CASUAL",
      });

    expect(leaveRes.status).toBe(201);

    // Check In
    const checkInRes = await request(app)
      .post("/hr/attendance/check-in")
      .set("Authorization", `Bearer ${employeeToken}`);

    expect(checkInRes.status).toBe(201);

    // Check Out
    const checkOutRes = await request(app)
      .post("/hr/attendance/check-out")
      .set("Authorization", `Bearer ${employeeToken}`);

    expect(checkOutRes.status).toBe(200);

    // Create Invoice
    const invoiceRes = await request(app)
      .post("/finance/invoices/create")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        clientName: "Smoke Client",
        dueDate: new Date().toISOString(),
        status: "DRAFT",
        items: [
          {
            description: "Testing Service",
            quantity: 1,
            price: 1000,
          },
        ],
      });

    expect(invoiceRes.status).toBe(201);

    // Upload Document
    const tempFile = path.join(__dirname, "smoke-test.txt");

    fs.writeFileSync(tempFile, "Business smoke test");

    const uploadRes = await request(app)
      .post("/documents/upload")
      .set("Authorization", `Bearer ${adminToken}`)
      .attach("file", tempFile);

    expect(uploadRes.status).toBe(201);

    fs.unlinkSync(tempFile);
  });
});