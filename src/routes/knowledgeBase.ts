import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { requirePermission } from "../middleware/permission";

export const knowledgeBaseRouter = Router();

const createCategorySchema = z.object({
name: z.string(),
});

const createKnowledgeSchema = z.object({
title: z.string(),
content: z.string(),
tags: z.array(z.string()).optional().default([]),
categoryId: z.string().optional(),
});

/**
 * @openapi
 * /knowledge-base/categories:
 *   post:
 *     tags:
 *       - Knowledge Base
 *     summary: Create knowledge category
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - name
 *             properties:
 *               name:
 *                 type: string
 *     responses:
 *       201:
 *         description: Category created successfully
 */
knowledgeBaseRouter.post("/categories", requirePermission("knowledge.create"), async (req, res, next) => {
try {
const body = createCategorySchema.parse(req.body);

const category = await prisma.knowledgeCategory.create({
  data: {
    name: body.name,
    organizationId: req.user!.organizationId!,
  },
});

return res.status(201).json(category);

} catch (err) {
return next(err);
}
});

/**
 * @openapi
 * /knowledge-base/categories:
 *   get:
 *     tags:
 *       - Knowledge Base
 *     summary: Get all categories
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Knowledge categories
 *         content:
 *           application/json:
 *             schema:
 *               type: array
 *               items:
 *                 type: object
 */
knowledgeBaseRouter.get("/categories", requirePermission("knowledge.view"), async (req, res, next) => {
try {
const categories = await prisma.knowledgeCategory.findMany({
where: {
organizationId: req.user!.organizationId!,
},
orderBy: {
createdAt: "desc",
},
});

return res.json(categories);

} catch (err) {
return next(err);
}
});

/**
 * @openapi
 * /knowledge-base/categories/{id}:
 *   patch:
 *     tags:
 *       - Knowledge Base
 *     summary: Update category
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
 *             properties:
 *               name:
 *                 type: string
 *     responses:
 *       200:
 *         description: Category updated successfully
 *       404:
 *         description: Category not found
 */
knowledgeBaseRouter.patch("/categories/:id", requirePermission("knowledge.update"), async (req, res, next) => {
try {
const body = createCategorySchema.partial().parse(req.body);

const existingCategory = await prisma.knowledgeCategory.findFirst({
  where: {
    id: req.params.id,
    organizationId: req.user!.organizationId!,
  },
});

if (!existingCategory) {
  return res.status(404).json({
    message: "Category not found",
  });
}

const category = await prisma.knowledgeCategory.update({
  where: {
    id: existingCategory.id,
  },
  data: body,
});

return res.json(category);

} catch (err) {
return next(err);
}
});

/**
 * @openapi
 * /knowledge-base/categories/{id}:
 *   delete:
 *     tags:
 *       - Knowledge Base
 *     summary: Delete category
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Category deleted successfully
 *       404:
 *         description: Category not found
 */
knowledgeBaseRouter.delete("/categories/:id", requirePermission("knowledge.delete"), async (req, res, next) => {
try {
const result = await prisma.knowledgeCategory.deleteMany({
where: {
id: req.params.id,
organizationId: req.user!.organizationId!,
},
});

if (result.count === 0) {
  return res.status(404).json({
    message: "Category not found",
  });
}

return res.json({
  success: true,
});

} catch (err) {
return next(err);
}
});

/**
 * @openapi
 * /knowledge-base/create:
 *   post:
 *     tags:
 *       - Knowledge Base
 *     summary: Create knowledge article
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - title
 *               - content
 *             properties:
 *               title:
 *                 type: string
 *               content:
 *                 type: string
 *               tags:
 *                 type: array
 *                 items:
 *                   type: string
 *               categoryId:
 *                 type: string
 *     responses:
 *       201:
 *         description: Knowledge article created successfully
 */
knowledgeBaseRouter.post("/create", requirePermission("knowledge.create"), async (req, res, next) => {
try {
const body = createKnowledgeSchema.parse(req.body);

const article = await prisma.knowledge.create({
  data: {
    title: body.title,
    content: body.content,
    tags: body.tags,
    categoryId: body.categoryId,
    organizationId: req.user!.organizationId!,
  },
  include: {
    category: true,
  },
});

return res.status(201).json(article);

} catch (err) {
return next(err);
}
});

/**
 * @openapi
 * /knowledge-base:
 *   get:
 *     tags:
 *       - Knowledge Base
 *     summary: Get all knowledge articles
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Knowledge articles
 *         content:
 *           application/json:
 *             schema:
 *               type: array
 *               items:
 *                 type: object
 */
knowledgeBaseRouter.get("/", requirePermission("knowledge.view"), async (req, res, next) => {
try {
const articles = await prisma.knowledge.findMany({
where: {
organizationId: req.user!.organizationId!,
},
include: {
category: true,
},
orderBy: {
createdAt: "desc",
},
});

return res.json(articles);

} catch (err) {
return next(err);
}
});

/**
 * @openapi
 * /knowledge-base/search:
 *   get:
 *     tags:
 *       - Knowledge Base
 *     summary: Search knowledge articles
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: q
 *         required: true
 *         schema:
 *           type: string
 *         description: Search text
 *     responses:
 *       200:
 *         description: Matching knowledge articles
 */
knowledgeBaseRouter.get("/search", requirePermission("knowledge.view"), async (req, res, next) => {
try {
const q = String(req.query.q || "");

const articles = await prisma.knowledge.findMany({
  where: {
    organizationId: req.user!.organizationId!,
    OR: [
      {
        title: {
          contains: q,
          mode: "insensitive",
        },
      },
      {
        content: {
          contains: q,
          mode: "insensitive",
        },
      },
    ],
  },
  include: {
    category: true,
  },
});

return res.json(articles);

} catch (err) {
return next(err);
}
});

/**
 * @openapi
 * /knowledge-base/{id}:
 *   get:
 *     tags:
 *       - Knowledge Base
 *     summary: Get knowledge article by id
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Knowledge article
 *       404:
 *         description: Knowledge article not found
 */
knowledgeBaseRouter.get("/:id", requirePermission("knowledge.view"), async (req, res, next) => {
try {
const article = await prisma.knowledge.findFirst({
where: {
id: req.params.id,
organizationId: req.user!.organizationId!,
},
include: {
category: true,
},
});

return res.json(article);

} catch (err) {
return next(err);
}
});

/**
 * @openapi
 * /knowledge-base/{id}:
 *   patch:
 *     tags:
 *       - Knowledge Base
 *     summary: Update knowledge article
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
 *             properties:
 *               title:
 *                 type: string
 *               content:
 *                 type: string
 *               tags:
 *                 type: array
 *                 items:
 *                   type: string
 *               categoryId:
 *                 type: string
 *     responses:
 *       200:
 *         description: Knowledge article updated successfully
 *       404:
 *         description: Knowledge article not found
 */
knowledgeBaseRouter.patch("/:id", requirePermission("knowledge.update"), async (req, res, next) => {
try {
const body = createKnowledgeSchema.partial().parse(req.body);

const existingArticle = await prisma.knowledge.findFirst({
  where: {
    id: req.params.id,
    organizationId: req.user!.organizationId!,
  },
});

if (!existingArticle) {
  return res.status(404).json({
    message: "Article not found",
  });
}

const article = await prisma.knowledge.update({
  where: {
    id: existingArticle.id,
  },
  data: body,
  include: {
    category: true,
  },
});

return res.json(article);

} catch (err) {
return next(err);
}
});

/**
 * @openapi
 * /knowledge-base/{id}:
 *   delete:
 *     tags:
 *       - Knowledge Base
 *     summary: Delete knowledge article
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Knowledge article deleted successfully
 *       404:
 *         description: Knowledge article not found
 */
knowledgeBaseRouter.delete("/:id", requirePermission("knowledge.delete"), async (req, res, next) => {
try {
const result = await prisma.knowledge.deleteMany({
where: {
id: req.params.id,
organizationId: req.user!.organizationId!,
},
});

if (result.count === 0) {
  return res.status(404).json({
    message: "Article not found",
  });
}

return res.json({
  success: true,
});

} catch (err) {
return next(err);
}
});
