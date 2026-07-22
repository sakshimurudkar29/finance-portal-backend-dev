import { Request, Response, NextFunction } from "express";
import { AppError } from "../shared/error";
import {
  createAssignmentRule,
  assignmentRuleExists,
  listAssignmentRules,
  validateAssignmentRuleAssignees,
} from "../services/assignmentRule.service";
import {
  createAssignmentRuleSchema,
  listAssignmentRuleSchema,
} from "../validators/assignmentRule.validator";

export async function createAssignmentRuleController(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const user = req.user!;

    const input =
      createAssignmentRuleSchema.parse(
        req.body
      );

    const existing =
      await assignmentRuleExists(
        user.organizationId!,
        input.name
      );

    if (existing) {
      return next(
        AppError.badRequest(
          "Assignment rule already exists."
        )
      );
    }

    const valid =
      await validateAssignmentRuleAssignees(
        user.organizationId!,
        input.assigneeIds
      );

    if (!valid) {
      return next(
        AppError.badRequest(
          "Invalid assignees."
        )
      );
    }

    const rule =
      await createAssignmentRule(
        user.organizationId!,
        input
      );

    return res
      .status(201)
      .json(rule);
  } catch (error) {
    return next(error);
  }
}

export async function listAssignmentRuleController(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const user = req.user!;

    const input =
      listAssignmentRuleSchema.parse(
        req.query
      );

    const rules =
      await listAssignmentRules(
        user.organizationId!,
        input
      );

    return res.json(rules);
  } catch (error) {
    return next(error);
  }
}