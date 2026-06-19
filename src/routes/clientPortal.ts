import { Router } from "express";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import {
  requireClientAuth,
  signClientToken,
} from "../middleware/clientPortalAuth";
import {
  requireAuth,
  requireOrganization,
  requireRole,
} from "../middleware/auth";
import { AppError, ErrorCode } from "../shared/error";

export const clientPortalRouter = Router();

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

const setClientPasswordSchema = z.object({
  password: z.string().min(8).max(128),
});

/**
 * @openapi
 * /portal/login:
 *   post:
 *     tags: [Client Portal]
 *     summary: Sign in to the client portal
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [email, password]
 *             properties:
 *               email:
 *                 type: string
 *                 format: email
 *               password:
 *                 type: string
 *                 format: password
 *     responses:
 *       200:
 *         description: Client signed in successfully
 *       401:
 *         description: Invalid email or password
 */
clientPortalRouter.post("/login", async (req, res, next) => {
  try {
    const input = loginSchema.parse(req.body);
    const candidates = await prisma.client.findMany({
      where: {
        email: {
          equals: input.email,
          mode: "insensitive",
        },
        passwordHash: {
          not: null,
        },
      },
    });

    const matches = [];
    for (const candidate of candidates) {
      if (
        candidate.passwordHash &&
        (await bcrypt.compare(input.password, candidate.passwordHash))
      ) {
        matches.push(candidate);
      }
    }

    if (matches.length !== 1) {
      return next(
        new AppError(
          ErrorCode.INVALID_CREDENTIALS,
          "Invalid email or password.",
          401,
        ),
      );
    }

    const client = matches[0];
    const token = signClientToken({
      clientId: client.id,
      organizationId: client.organizationId,
    });

    return res.json({
      token,
      client: {
        id: client.id,
        name: client.name,
        email: client.email,
        organizationId: client.organizationId,
      },
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /portal/clients/{id}/password:
 *   put:
 *     tags: [Client Portal]
 *     summary: Set or reset a client portal password
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [password]
 *             properties:
 *               password:
 *                 type: string
 *                 format: password
 *                 minLength: 8
 *                 maxLength: 128
 *     responses:
 *       200:
 *         description: Client password updated successfully
 *       404:
 *         description: Client not found
 */
clientPortalRouter.put(
  "/clients/:id/password",
  requireAuth,
  requireOrganization,
  requireRole(["ADMIN"]),
  async (req, res, next) => {
    try {
      const input = setClientPasswordSchema.parse(req.body);
      const client = await prisma.client.findFirst({
        where: {
          id: req.params.id,
          organizationId: req.user!.organizationId!,
        },
        select: {
          id: true,
        },
      });

      if (!client) {
        return next(AppError.notFound("Client not found."));
      }

      const passwordHash = await bcrypt.hash(input.password, 10);
      await prisma.client.update({
        where: {
          id: client.id,
        },
        data: {
          passwordHash,
        },
      });

      return res.json({ success: true });
    } catch (err) {
      return next(err);
    }
  },
);

clientPortalRouter.use(requireClientAuth);

/**
 * @openapi
 * /portal/dashboard:
 *   get:
 *     tags: [Client Portal]
 *     summary: Get client portal dashboard counts
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Client dashboard counts
 */
clientPortalRouter.get("/dashboard", async (req, res, next) => {
  try {
    const where = {
      clientId: req.client!.clientId,
      organizationId: req.client!.organizationId,
    };
    const [projectCount, invoiceCount, documentCount] =
      await prisma.$transaction([
        prisma.project.count({ where }),
        prisma.invoice.count({ where }),
        prisma.fileUpload.count({ where }),
      ]);

    return res.json({ projectCount, invoiceCount, documentCount });
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /portal/projects:
 *   get:
 *     tags: [Client Portal]
 *     summary: Get projects for the authenticated client
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Client projects
 */
clientPortalRouter.get("/projects", async (req, res, next) => {
  try {
    const projects = await prisma.project.findMany({
      where: {
        clientId: req.client!.clientId,
        organizationId: req.client!.organizationId,
      },
      include: {
        milestones: true,
      },
      orderBy: {
        createdAt: "desc",
      },
    });

    return res.json(projects);
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /portal/invoices:
 *   get:
 *     tags: [Client Portal]
 *     summary: Get invoices for the authenticated client
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Client invoices
 */
clientPortalRouter.get("/invoices", async (req, res, next) => {
  try {
    const invoices = await prisma.invoice.findMany({
      where: {
        clientId: req.client!.clientId,
        organizationId: req.client!.organizationId,
      },
      include: {
        items: true,
      },
      orderBy: {
        createdAt: "desc",
      },
    });

    return res.json(invoices);
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /portal/documents:
 *   get:
 *     tags: [Client Portal]
 *     summary: Get documents for the authenticated client
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Client documents
 */
clientPortalRouter.get("/documents", async (req, res, next) => {
  try {
    const documents = await prisma.fileUpload.findMany({
      where: {
        clientId: req.client!.clientId,
        organizationId: req.client!.organizationId,
      },
      orderBy: {
        createdAt: "desc",
      },
    });

    return res.json(documents);
  } catch (err) {
    return next(err);
  }
});
