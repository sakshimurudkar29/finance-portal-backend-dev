import { Prisma, PrismaClient } from "@prisma/client";
import { applyOrgScopeMiddleware } from "./prismaOrgScope";

export const prisma = new PrismaClient();
applyOrgScopeMiddleware(prisma);
export type ExtendedPrismaClient = PrismaClient;
export type PrismaTransactionClient = Prisma.TransactionClient;
