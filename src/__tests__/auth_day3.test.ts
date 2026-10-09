import express from "express";
import request from "supertest";
import * as bcrypt from "bcryptjs";
import { authRouter } from "../routes/auth";
import { errorHandler } from "../middleware/errorHandler";

const testApp = express();
testApp.use(express.json());

const mockDb = {
  users: [
    { id: "u1", email: "test@example.com", password: bcrypt.hashSync("password123", 10), isActive: true, isSuspended: false, role: { name: "USER" }, organization: { id: "o1", name: "Org 1" } },
    { id: "u2", email: "disabled@example.com", password: bcrypt.hashSync("password123", 10), isActive: false, isSuspended: true, role: { name: "USER" }, organization: { id: "o1" } }
  ],
  refreshTokens: [
    { id: "r1", userId: "u1", tokenHash: "testhash", revokedAt: null, expiresAt: new Date(Date.now() + 100000) }
  ],
  otpTokens: [
    { id: "otp1", userId: "u1", type: "PASSWORD_RESET", tokenHash: "otphash", createdAt: new Date(Date.now() - 30 * 1000), expiresAt: new Date(Date.now() + 5 * 60 * 1000), attempts: 0 }
  ]
};

jest.mock("../lib/prisma", () => ({
  prisma: {
    user: {
      findUnique: jest.fn().mockImplementation(async ({ where }) => mockDb.users.find(u => u.email === where.email || u.id === where.id) || null),
      update: jest.fn().mockResolvedValue({}),
      create: jest.fn().mockImplementation(async ({ data }) => {
        const newUser = { id: "u" + Math.random(), ...data, role: { name: "USER" } };
        mockDb.users.push(newUser);
        return newUser;
      })
    },
    refreshToken: {
      updateMany: jest.fn().mockResolvedValue({}),
      create: jest.fn().mockResolvedValue({}),
      findUnique: jest.fn().mockImplementation(async () => mockDb.refreshTokens[0])
    },
    otpToken: {
      findFirst: jest.fn().mockImplementation(async ({ where }) => {
        return mockDb.otpTokens.find(o => o.userId === where.userId && o.type === where.type) || null;
      }),
      deleteMany: jest.fn().mockResolvedValue({}),
      create: jest.fn().mockResolvedValue({}),
    },
    role: {
      findUnique: jest.fn().mockResolvedValue({ id: "r1", name: "USER" })
    },
    organization: {
      findFirst: jest.fn().mockResolvedValue({ id: "o1", name: "Org 1" })
    },
    $transaction: jest.fn().mockImplementation(async (arg) => {
      if (typeof arg === "function") {
        return await arg({ user: { create: jest.fn().mockResolvedValue({ id: "u_new", email: "new@example.com", role: { name: "USER" } }) }, organizationMembership: { create: jest.fn() } });
      }
      return [];
    })
  }
}));

testApp.use("/auth", authRouter);
testApp.use(errorHandler);

describe("Auth Day 3 E2E Tests", () => {
  it("Angle 1: Normal Login (E2E Flow)", async () => {
    const res = await request(testApp).post("/auth/login").send({ email: "test@example.com", password: "password123" });
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.token).toBeDefined();
  });

  it("Angle 2: Disabled User Login", async () => {
    const res = await request(testApp).post("/auth/login").send({ email: "disabled@example.com", password: "password123" });
    expect(res.status).toBe(403);
    expect(res.body.success).toBe(false);
    expect(res.body.error).toBe("UNAUTHORIZED");
  });

  it("Angle 3: Duplicate OTP Request Rate Limiting", async () => {
    const res = await request(testApp).post("/auth/forgot-password").send({ email: "test@example.com" });
    expect(res.status).toBe(429);
    expect(res.body.success).toBe(false);
    expect(res.body.error).toBe("RATE_LIMIT_EXCEEDED");
  });
  
  it("Angle 4: Invalid Password format (Standardization)", async () => {
    const res = await request(testApp).post("/auth/login").send({ email: "test@example.com", password: "short" });
    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(res.body.error).toBe("VALIDATION_ERROR");
  });
});
