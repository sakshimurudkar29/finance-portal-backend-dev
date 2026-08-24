<<<<<<< HEAD
import { Prisma, PrismaClient } from "@prisma/client";
import { applyOrgScopeMiddleware } from "./prismaOrgScope";

export const prisma = new PrismaClient();
applyOrgScopeMiddleware(prisma);
export type ExtendedPrismaClient = PrismaClient;
export type PrismaTransactionClient = Prisma.TransactionClient;
=======
import { Prisma, PrismaClient } from "@prisma/client";
import { applyOrgScopeMiddleware } from "./prismaOrgScope";

export const prisma = new PrismaClient();
applyOrgScopeMiddleware(prisma);
export type ExtendedPrismaClient = PrismaClient;
export type PrismaTransactionClient = Prisma.TransactionClient;
>>>>>>> ba2fe54 (add Integration domain schema foundation)
