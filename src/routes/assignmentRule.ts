import { Router } from "express";
import {
  createAssignmentRuleController,
  listAssignmentRuleController,
} from "../controllers/assignmentRule.controller";

export const assignmentRuleRouter =
  Router();

/**
 * @openapi
 * /assignment-rules/create:
 *   post:
 *     tags:
 *       - Lead Assignment Rules
 *     summary: Create Lead Assignment Rule
 *     description: |
 *       Creates a new Lead Assignment Rule for the authenticated organization.
 *
 *       Supported strategies:
 *
 *       - ROUND_ROBIN
 *       - EQUAL_DISTRIBUTION
 *
 *       Rules can be filtered using:
 *
 *       - Territory
 *       - Product
 *       - City
 *       - State
 *       - Budget Range
 *
 *       Rules are evaluated by ascending priority.
 *
 *     security:
 *       - bearerAuth: []
 *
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
 *                 example: Hyderabad Enterprise Leads
 *               strategy:
 *                 type: string
 *                 enum:
 *                   - ROUND_ROBIN
 *                   - EQUAL_DISTRIBUTION
 *               priority:
 *                 type: integer
 *                 example: 1
 *               status:
 *                 type: string
 *                 enum:
 *                   - ACTIVE
 *                   - INACTIVE
 *               territories:
 *                 type: array
 *                 items:
 *                   type: string
 *                 example:
 *                   - South
 *                   - East
 *               products:
 *                 type: array
 *                 items:
 *                   type: string
 *                 example:
 *                   - CRM
 *                   - ERP
 *               cities:
 *                 type: array
 *                 items:
 *                   type: string
 *                 example:
 *                   - Hyderabad
 *                   - Bangalore
 *               states:
 *                 type: array
 *                 items:
 *                   type: string
 *                 example:
 *                   - Telangana
 *                   - Karnataka
 *               minBudget:
 *                 type: number
 *                 example: 50000
 *               maxBudget:
 *                 type: number
 *                 example: 250000
 *               assigneeIds:
 *                 type: array
 *                 minItems: 1
 *                 items:
 *                   type: string
 *
 *     responses:
 *       201:
 *         description: Assignment rule created successfully.
 *
 *       400:
 *         description: Validation error.
 *
 *       401:
 *         description: Unauthorized.
 *
 *       403:
 *         description: Forbidden.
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
 *     description: |
 *       Returns all Lead Assignment Rules for the authenticated organization.
 *
 *       Supports optional filtering by:
 *
 *       - Status
 *       - Strategy
 *
 *     security:
 *       - bearerAuth: []
 *
 *     parameters:
 *       - in: query
 *         name: status
 *         schema:
 *           type: string
 *           enum:
 *             - ACTIVE
 *             - INACTIVE
 *
 *       - in: query
 *         name: strategy
 *         schema:
 *           type: string
 *           enum:
 *             - ROUND_ROBIN
 *             - EQUAL_DISTRIBUTION
 *
 *     responses:
 *       200:
 *         description: Assignment rules fetched successfully.
 *
 *       401:
 *         description: Unauthorized.
 *
 *       403:
 *         description: Forbidden.
 */
assignmentRuleRouter.get(
  "/list",
  listAssignmentRuleController
);

export default assignmentRuleRouter;