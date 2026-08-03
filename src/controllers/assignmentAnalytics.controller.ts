import { Request, Response, NextFunction } from "express";
import { getAssignmentAnalytics } from "../services/assignmentAnalytics.service";
import { assignmentAnalyticsQuerySchema } from "../validators/assignmentAnalytics.validator";

export async function assignmentAnalytics(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const organizationId =
      req.user?.organizationId;

    if (!organizationId) {
      return res.status(400).json({
        success: false,
        message:
          "User is not associated with an organization",
      });
    }

    const query =
      assignmentAnalyticsQuerySchema.parse({
        ...req.query,
        from:
          req.query.from ??
          req.query.startDate,
        to:
          req.query.to ??
          req.query.endDate,
        userId:
          req.query.userId ??
          req.query.assigneeId,
      });

    const analytics =
      await getAssignmentAnalytics(
        organizationId,
        query
      );

    return res.status(200).json({
      success: true,
      data: analytics,
    });
  } catch (error) {
    next(error);
  }
}