import { NextFunction, Request, Response } from "express";
import { AppError } from "../shared/error";
import {
  createAssignmentRule,
  listAssignmentRules,
  getAssignmentRuleById,
  updateAssignmentRule,
  deleteAssignmentRule,
  assignmentRuleExists,
  validateAssignmentRuleAssignees,
} from "../services/assignmentRule.service";
import {
  createAssignmentRuleSchema,
  listAssignmentRuleSchema,
  updateAssignmentRuleSchema,
  assignmentRuleIdParamsSchema,
} from "../validators/assignmentRule.validator";

export async function createAssignmentRuleController(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const organizationId = req.user?.organizationId;

    if (!organizationId) {
      return next(
        AppError.badRequest("Organization not found.")
      );
    }

    const input =
      createAssignmentRuleSchema.parse(req.body);

    const exists =
      await assignmentRuleExists(
        organizationId,
        input.name
      );

    if (exists) {
      return next(
        AppError.conflict(
          "Assignment rule already exists."
        )
      );
    }

    const valid =
      await validateAssignmentRuleAssignees(
        organizationId,
        input.assigneeIds
      );

    if (!valid) {
      return next(
        AppError.badRequest(
          "One or more assignees do not belong to this organization."
        )
      );
    }

    const rule =
      await createAssignmentRule(
        organizationId,
        input
      );

    return res.status(201).json({
      success: true,
      data: rule,
    });
  } catch (err) {
    next(err);
  }
}

export async function listAssignmentRuleController(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const organizationId = req.user?.organizationId;

    if (!organizationId) {
      return next(
        AppError.badRequest("Organization not found.")
      );
    }

    const input =
      listAssignmentRuleSchema.parse(req.query);

    const rules =
      await listAssignmentRules(
        organizationId,
        input
      );

    return res.json({
      success: true,
      data: rules,
    });
  } catch (err) {
    next(err);
  }
}

export async function getAssignmentRuleByIdController(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const organizationId = req.user?.organizationId;

    if (!organizationId) {
      return next(
        AppError.badRequest("Organization not found.")
      );
    }

    const { id } =
      assignmentRuleIdParamsSchema.parse(
        req.params
      );

    const rule =
      await getAssignmentRuleById(
        organizationId,
        id
      );

    if (!rule) {
      return next(
        AppError.notFound(
          "Assignment rule not found."
        )
      );
    }

    return res.json({
      success: true,
      data: rule,
    });
  } catch (err) {
    next(err);
  }
}

export async function updateAssignmentRuleController(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const organizationId = req.user?.organizationId;

    if (!organizationId) {
      return next(
        AppError.badRequest("Organization not found.")
      );
    }

    const { id } =
      assignmentRuleIdParamsSchema.parse(
        req.params
      );

    const input =
      updateAssignmentRuleSchema.parse(
        req.body
      );

    if (input.assigneeIds) {
      const valid =
        await validateAssignmentRuleAssignees(
          organizationId,
          input.assigneeIds
        );

      if (!valid) {
        return next(
          AppError.badRequest(
            "One or more assignees do not belong to this organization."
          )
        );
      }
    }

    const updated =
      await updateAssignmentRule(
        organizationId,
        id,
        input
      );

    return res.json({
      success: true,
      data: updated,
    });
  } catch (err) {
    next(err);
  }
}

export async function deleteAssignmentRuleController(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const organizationId = req.user?.organizationId;

    if (!organizationId) {
      return next(
        AppError.badRequest("Organization not found.")
      );
    }

    const { id } =
      assignmentRuleIdParamsSchema.parse(
        req.params
      );

    await deleteAssignmentRule(
      organizationId,
      id
    );

    return res.json({
      success: true,
      message:
        "Assignment rule deleted successfully.",
    });
  } catch (err) {
    next(err);
  }
}