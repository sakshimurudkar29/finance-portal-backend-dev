import request from "supertest";
import { app } from "../app";
import { prisma } from "../lib/prisma";
import * as bcrypt from "bcryptjs";

describe("Auth Day 1 - Security and Session Foundation", () => {
  const testEmail = "test-day1-auth@example.com";
  const testPassword = "SuperSecurePassword123!";
  let user: any;

  beforeAll(async () => {
    await prisma.user.deleteMany({ where: { email: testEmail } });
    
    let role = await prisma.role.findUnique({ where: { name: "USER" } });
    if (!role) {
      role = await prisma.role.create({ data: { name: "USER" } });
    }

    const hashedPassword = await bcrypt.hash(testPassword, 10);
    user = await prisma.user.create({
      data: {
        email: testEmail,
        password: hashedPassword,
        name: "Test User",
        roleId: role.id,
      },
    });
  });

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { email: testEmail } });
    await prisma.$disconnect();
  });

  describe("Angle 1: The Happy Path", () => {
    it("should login successfully, generate tokens and cookies, and allow accessing protected route", async () => {
      const res = await request(app)
        .post("/auth/login")
        .send({ email: testEmail, password: testPassword });

      expect(res.status).toBe(200);
      expect(res.body.token).toBeDefined();
      expect(res.body.refreshToken).toBeDefined();
      expect(res.body.user).toBeDefined();
      expect(res.body.user.email).toBe(testEmail);
      expect(res.body.user.password).toBeUndefined();

      // Check cookies
      const rawCookies = res.headers["set-cookie"];
      expect(rawCookies).toBeDefined();
      const cookies = Array.isArray(rawCookies) ? rawCookies : [rawCookies || ""];
      const hasAccessTokenCookie = cookies.some((c: string) => c.includes("accessToken="));
      const hasHttpOnly = cookies.some((c: string) => c.includes("HttpOnly"));
      expect(hasAccessTokenCookie).toBe(true);
      expect(hasHttpOnly).toBe(true);

      // Access protected route using the token via Authorization Header
      const meResHeader = await request(app)
        .get("/auth/me")
        .set("Authorization", `Bearer ${res.body.token}`);
      expect(meResHeader.status).toBe(200);
      expect(meResHeader.body.data.email).toBe(testEmail);

      // Access protected route using the token via Cookie
      const meResCookie = await request(app)
        .get("/auth/me")
        .set("Cookie", [`accessToken=${res.body.token}`]);
      expect(meResCookie.status).toBe(200);
      expect(meResCookie.body.data.email).toBe(testEmail);
    });
  });

  describe("Angle 2: Input Vulnerabilities", () => {
    it("should fail gracefully on missing fields", async () => {
      const res = await request(app)
        .post("/auth/login")
        .send({});
      expect(res.status).toBe(400); 
    });

    it("should fail gracefully on malformed emails", async () => {
      const res = await request(app)
        .post("/auth/login")
        .send({ email: "invalid-email", password: testPassword });
      expect(res.status).toBe(400);
    });
  });

  describe("Angle 3: Session Security", () => {
    it("should reject accessing protected APIs without a token", async () => {
      const res = await request(app).get("/auth/me");
      expect(res.status).toBe(401);
    });

    it("should reject accessing protected APIs with an expired or invalid token", async () => {
      const res = await request(app)
        .get("/auth/me")
        .set("Authorization", "Bearer invalid-token.abc.def");
      expect(res.status).toBe(401);
    });

    it("should clear session cookies on logout", async () => {
      const loginRes = await request(app)
        .post("/auth/login")
        .send({ email: testEmail, password: testPassword });
      
      const refreshToken = loginRes.body.refreshToken;
      
      const logoutRes = await request(app)
        .post("/auth/logout")
        .send({ refreshToken });
        
      expect(logoutRes.status).toBe(200);
      const rawCookies = logoutRes.headers["set-cookie"];
      expect(rawCookies).toBeDefined();
      const cookies = Array.isArray(rawCookies) ? rawCookies : [rawCookies || ""];
      const clearsAccessToken = cookies.some((c: string) => c.includes("accessToken=;") || c.includes("accessToken=;") || c.includes("Max-Age=0") || c.includes("Expires="));
      expect(clearsAccessToken).toBe(true);
    });
  });

  describe("Angle 4: Reconnaissance Prevention", () => {
    it("should yield the exact same error for Unknown Email and Wrong Password", async () => {
      const resUnknownEmail = await request(app)
        .post("/auth/login")
        .send({ email: "nonexistent-fake-email-123@example.com", password: "Password123!" });
      
      const resWrongPassword = await request(app)
        .post("/auth/login")
        .send({ email: testEmail, password: "WrongPassword123!" });

      expect(resUnknownEmail.status).toBe(401);
      expect(resWrongPassword.status).toBe(401);
      expect(resUnknownEmail.body.error).toBe(resWrongPassword.body.error);
      expect(resUnknownEmail.body.message).toBe(resWrongPassword.body.message);
      expect(resUnknownEmail.body.success).toBe(resWrongPassword.body.success);
      expect(resUnknownEmail.body.message).toBe("Invalid email or password.");
    });
  });
});
