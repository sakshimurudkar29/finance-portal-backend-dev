import { Router } from "express";
import {
  createAssignmentRuleController,
  listAssignmentRuleController,
  getAssignmentRuleByIdController,
  updateAssignmentRuleController,
  deleteAssignmentRuleController,
} from "../controllers/assignmentRule.controller";

export const assignmentRuleRouter = Router();

/**
 * @openapi
 * /assignment-rules/create:
 *   post:
 *     tags:
 *       - Lead Assignment Rules
 *     summary: Create Lead Assignment Rule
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
 *               - strategy
 *               - priority
 *               - assigneeIds
 *             properties:
 *               name:
 *                 type: string
 *               strategy:
 *                 type: string
 *                 enum:
 *                   - ROUND_ROBIN
 *                   - EQUAL_DISTRIBUTION
 *                   - COUNTRY
 *                   - LANGUAGE
 *                   - PIN_CODE
 *                   - AI_RECOMMENDATION
 *                   - MANUAL
 *               priority:
 *                 type: integer
 *               status:
 *                 type: string
 *                 enum:
 *                   - ACTIVE
 *                   - INACTIVE
 *               territories:
 *                 type: array
 *                 items:
 *                   type: string
 *               products:
 *                 type: array
 *                 items:
 *                   type: string
 *               cities:
 *                 type: array
 *                 items:
 *                   type: string
 *               states:
 *                 type: array
 *                 items:
 *                   type: string
 *               countries:
 *                 type: array
 *                 items:
 *                   type: string
 *               languages:
 *                 type: array
 *                 items:
 *                   type: string
 *               pinCodes:
 *                 type: array
 *                 items:
 *                   type: string
 *               minBudget:
 *                 type: number
 *               maxBudget:
 *                 type: number
 *               assigneeIds:
 *                 type: array
 *                 items:
 *                   type: string
 *     responses:
 *       201:
 *         description: Assignment rule created successfully.
 */
assignmentRuleRouter.post(
  "/create",
  createAssignmentRuleController
);

/**
 * @openapi
 * /assignment-rules/list:
 *   get:
 *     tags:
 *       - Lead Assignment Rules
 *     summary: List Lead Assignment Rules
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: status
 *         schema:
 *           type: string
 *       - in: query
 *         name: strategy
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Assignment rules fetched successfully.
 */
assignmentRuleRouter.get(
  "/list",
  listAssignmentRuleController
);

/**
 * @openapi
 * /assignment-rules/{id}:
 *   get:
 *     tags:
 *       - Lead Assignment Rules
 *     summary: Get Assignment Rule By Id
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
 *         description: Assignment rule fetched successfully.
 */
assignmentRuleRouter.get(
  "/:id",
  getAssignmentRuleByIdController
);

/**
 * @openapi
 * /assignment-rules/{id}:
 *   patch:
 *     tags:
 *       - Lead Assignment Rules
 *     summary: Update Assignment Rule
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
 *     responses:
 *       200:
 *         description: Assignment rule updated successfully.
 */
assignmentRuleRouter.patch(
  "/:id",
  updateAssignmentRuleController
);

/**
 * @openapi
 * /assignment-rules/{id}:
 *   delete:
 *     tags:
 *       - Lead Assignment Rules
 *     summary: Delete Assignment Rule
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
 *         description: Assignment rule deleted successfully.
 */
assignmentRuleRouter.delete(
  "/:id",
  deleteAssignmentRuleController
);

export default assignmentRuleRouter;