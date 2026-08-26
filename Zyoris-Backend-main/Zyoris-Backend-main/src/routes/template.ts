import express from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";

export const templateRouter = express.Router();

const createTemplateSchema = z.object({
  name: z.string().min(1),
  subject: z.string().min(1),
  body: z.string().min(1),
});

templateRouter.post("/create", async (req, res, next) => {
  try {
    const user = req.user!;

    const input = createTemplateSchema.parse(req.body);

    const template = await prisma.emailTemplate.create({
      data: {
        organizationId: user.organizationId!,
        name: input.name,
        subject: input.subject,
        body: input.body,
      },
    });

    return res.status(201).json(template);
  } catch (err) {
    next(err);
  }
});

templateRouter.get("/get-templates", async (req, res, next) => {
  try {
    const user = req.user!;

    const templates = await prisma.emailTemplate.findMany({
      where: {
        organizationId: user.organizationId!,
      },
      orderBy: {
        createdAt: "desc",
      },
    });

    return res.json(templates);
  } catch (err) {
    next(err);
  }
});