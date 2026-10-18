import express from "express";
import request from "supertest";
import * as jwt from "jsonwebtoken";

process.env.JWT_SECRET = "dev-secret";

const JWT_SECRET = "dev-secret";

jest.mock("../lib/prisma", () => ({
  prisma: {
    user: {
      findUnique: jest.fn().mockImplementation(({ where }) => {
        if (where.id === "user-normal") {
          return Promise.resolve({
            isActive: true,
            isSuspended: false,
            organizationId: "org-1",
            role: "USER",
          });
        }

        if (where.id === "user-admin") {
          return Promise.resolve({
            isActive: true,
            isSuspended: false,
            organizationId: "org-1",
            role: "ADMIN",
          });
        }

        if (where.id === "user-admin-b") {
          return Promise.resolve({
            isActive: true,
            isSuspended: false,
            organizationId: "org-b",
            role: "ADMIN",
          });
        }

        return Promise.resolve(null);
      }),
    },

    organization: {
      findFirst: jest.fn().mockImplementation(({ where }) =>
        Promise.resolve({
          id: where?.id ?? "org-1",
        })
      ),
    },

    deal: {
      upsert: jest.fn().mockResolvedValue({}),
    },

    revenue: {
      upsert: jest.fn().mockResolvedValue({}),
    },

    expense: {
      upsert: jest.fn().mockResolvedValue({}),
    },

    marketingSpend: {
      upsert: jest.fn().mockResolvedValue({}),
    },

    inventory: {
      upsert: jest.fn().mockResolvedValue({}),
    },
  },
}));

import { ingestionRouter } from "../routes/ingestion";
import {
  requireAuth,
  requireOrganization,
  requireRole,
} from "../middleware/auth";
import { errorHandler } from "../middleware/errorHandler";


const testApp = express();

testApp.use(express.json());

testApp.use(
  "/ingestion",
  requireAuth,
  requireOrganization,
  requireRole(["ADMIN", "DEVELOPER"]),
  ingestionRouter
);

testApp.use(errorHandler);


const generateToken = (
  payload: any,
  expiresIn: number = 7200
) => {
  return jwt.sign(
    {
      ...payload,
      tokenType: "access",
    },
    JWT_SECRET,
    {
      expiresIn,
    }
  );
};


describe("Lead Ingestion Center Security Tests (Issues 6 & 7)", () => {

  it("Test Angle 1 (Normal User): should return 403 Forbidden", async () => {

    const token = generateToken({
      userId: "user-normal",
      role: "USER",
      organizationId: "org-1",
    });


    const res = await request(testApp)
      .post("/ingestion/run")
      .set("Authorization", `Bearer ${token}`);


    console.log("NORMAL USER:", res.status, res.body);

    expect(res.status).toBe(403);
  });



  it("Test Angle 2 (Authorized Admin): should pass authentication", async () => {

    const token = generateToken({
      userId: "user-admin",
      role: "ADMIN",
      organizationId: "org-1",
    });


    const res = await request(testApp)
      .post("/ingestion/run")
      .set("Authorization", `Bearer ${token}`);


    console.log("ADMIN:", res.status, res.body);


    expect(res.status).not.toBe(401);
    expect(res.status).not.toBe(403);
  });



  it("Test Angle 3 (Expired Session): should return 401 Unauthorized", async () => {

    const token = generateToken(
      {
        userId: "user-admin",
        role: "ADMIN",
        organizationId: "org-1",
      },
      -3600
    );


    const res = await request(testApp)
      .post("/ingestion/run")
      .set("Authorization", `Bearer ${token}`);


    console.log("EXPIRED:", res.status, res.body);


    expect(res.status).toBe(401);
  });



  it("Test Angle 4 (Cross-Org Check): should allow valid admin org", async () => {

    const token = generateToken({
      userId: "user-admin-b",
      role: "ADMIN",
      organizationId: "org-b",
    });


    const res = await request(testApp)
      .post("/ingestion/run")
      .set("Authorization", `Bearer ${token}`);


    console.log("CROSS ORG:", res.status, res.body);


    expect(res.status).not.toBe(401);
    expect(res.status).not.toBe(403);
  });

});