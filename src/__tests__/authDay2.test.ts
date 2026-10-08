import request from "supertest";
import { app } from "../app";
import { prisma } from "../lib/prisma";
import * as bcrypt from "bcryptjs";

describe("Auth Day 2 - OTP & Password Recovery", () => {
  const testEmail = "test-day2-otp@example.com";
  const testPassword = "InitialPassword123!";
  let user: any;
  let capturedOtp: string | null = null;
  const originalConsoleLog = console.log;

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
        name: "Test User Day 2",
        roleId: role.id,
      },
    });

    console.log = (...args: any[]) => {
      if (typeof args[0] === 'string' && args[0].includes('[DEV-ONLY] OTP for')) {
        const match = args[0].match(/OTP for .*: (\d+)/);
        if (match) capturedOtp = match[1];
      }
      // originalConsoleLog(...args); // Keep console clean during tests
    };
  });

  afterAll(async () => {
    console.log = originalConsoleLog;
    await prisma.user.deleteMany({ where: { email: testEmail } });
    await prisma.$disconnect();
  });

  describe("Angle 1: Happy Path", () => {
    it("should generate OTP, intercept log, and reset password successfully", async () => {
      // Create a refresh token to verify it gets revoked
      await prisma.refreshToken.create({
        data: {
          userId: user.id,
          tokenHash: "fake-hash-to-be-revoked",
          expiresAt: new Date(Date.now() + 100000)
        }
      });

      // 1. Forgot password
      const resForgot = await request(app)
        .post("/auth/forgot-password")
        .send({ email: testEmail });
      
      expect(resForgot.status).toBe(200);
      expect(resForgot.body.success).toBe(true);
      expect(capturedOtp).toBeDefined();
      expect(capturedOtp?.length).toBe(6);

      // 2. Verify Email (just testing the endpoint)
      // For verify email we need EMAIL_VERIFY type OTP, but forgot-password creates PASSWORD_RESET.
      // Let's create an EMAIL_VERIFY token manually for this part.
      const verifyOtp = "112233";
      await prisma.otpToken.create({
        data: {
          userId: user.id,
          type: "EMAIL_VERIFY",
          tokenHash: await bcrypt.hash(verifyOtp, 10),
          expiresAt: new Date(Date.now() + 5 * 60000)
        }
      });
      const resVerify = await request(app)
        .post("/auth/verify-email")
        .send({ email: testEmail, otp: verifyOtp });
      expect(resVerify.status).toBe(200);
      expect(resVerify.body.success).toBe(true);

      // 3. Reset Password using the intercepted OTP
      const newPassword = "NewPassword123!";
      const resReset = await request(app)
        .post("/auth/reset-password")
        .send({ email: testEmail, otp: capturedOtp, newPassword });
      
      expect(resReset.status).toBe(200);
      expect(resReset.body.success).toBe(true);

      // Verify DB changes
      const updatedUser = await prisma.user.findUnique({ where: { id: user.id } });
      const passwordMatch = await bcrypt.compare(newPassword, updatedUser!.password);
      expect(passwordMatch).toBe(true);
    });
  });

  describe("Angle 2: Expiry & Limits", () => {
    it("should reject expired OTPs", async () => {
      await prisma.otpToken.deleteMany({ where: { userId: user.id } });
      const expiredOtp = "445566";
      await prisma.otpToken.create({
        data: {
          userId: user.id,
          type: "PASSWORD_RESET",
          tokenHash: await bcrypt.hash(expiredOtp, 10),
          expiresAt: new Date(Date.now() - 10000) // Expired
        }
      });

      const res = await request(app)
        .post("/auth/reset-password")
        .send({ email: testEmail, otp: expiredOtp, newPassword: "SomePassword1!" });
      expect(res.status).toBe(400);
      expect(res.body.message).toBe("OTP has expired.");
    });

    it("should increment attempts and reject after 3 wrong attempts", async () => {
      await prisma.otpToken.deleteMany({ where: { userId: user.id } });
      const validOtp = "999999";
      await prisma.otpToken.create({
        data: {
          userId: user.id,
          type: "PASSWORD_RESET",
          tokenHash: await bcrypt.hash(validOtp, 10),
          expiresAt: new Date(Date.now() + 5 * 60000)
        }
      });

      for (let i = 0; i < 3; i++) {
        const res = await request(app)
          .post("/auth/reset-password")
          .send({ email: testEmail, otp: "000000", newPassword: "StrongPassword1!" });
        expect(res.status).toBe(400);
        expect(res.body.message).toBe("Invalid OTP.");
      }

      const res4 = await request(app)
        .post("/auth/reset-password")
        .send({ email: testEmail, otp: "000000", newPassword: "StrongPassword1!" });
      expect(res4.status).toBe(400);
      expect(res4.body.message).toBe("Too many failed attempts. Please request a new OTP.");
    });

    it("should respect cooldown on resend", async () => {
      // First call was in Angle 1. But let's create a fresh cooldown record.
      await prisma.otpToken.deleteMany({ where: { userId: user.id } });
      await prisma.otpToken.create({
        data: {
          userId: user.id,
          type: "PASSWORD_RESET",
          tokenHash: "hash",
          createdAt: new Date(), // Created just now
          expiresAt: new Date(Date.now() + 5 * 60000)
        }
      });

      capturedOtp = null; // Reset interception

      const res = await request(app)
        .post("/auth/forgot-password")
        .send({ email: testEmail });
      
      expect(res.status).toBe(200);
      // Cooldown triggers success message but DOES NOT generate new OTP
      expect(capturedOtp).toBeNull();
    });
  });

  describe("Angle 3: Reconnaissance Security", () => {
    it("should return identical success message for non-existent email", async () => {
      const res = await request(app)
        .post("/auth/forgot-password")
        .send({ email: "definitely-not-real@example.com" });
      
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.message).toBe("If an account exists with that email, we have sent a password reset OTP.");
    });
  });

  describe("Angle 4: Session Invalidation", () => {
    it("should revoke existing refresh tokens after password reset", async () => {
      // 1. Create a refresh token
      await prisma.refreshToken.create({
        data: {
          userId: user.id,
          tokenHash: "active-token-hash",
          expiresAt: new Date(Date.now() + 100000),
          revokedAt: null
        }
      });

      // 2. Do a reset
      await prisma.otpToken.deleteMany({ where: { userId: user.id } });
      const resetOtp = "123123";
      await prisma.otpToken.create({
        data: {
          userId: user.id,
          type: "PASSWORD_RESET",
          tokenHash: await bcrypt.hash(resetOtp, 10),
          expiresAt: new Date(Date.now() + 5 * 60000)
        }
      });

      const res = await request(app)
        .post("/auth/reset-password")
        .send({ email: testEmail, otp: resetOtp, newPassword: "AnotherPassword1!" });
      
      expect(res.status).toBe(200);

      // 3. Verify token is revoked
      const tokens = await prisma.refreshToken.findMany({ where: { userId: user.id } });
      expect(tokens.every(t => t.revokedAt !== null)).toBe(true);
    });
  });
});
