import { Request, Response } from "express";
import asyncHandler from "../utils/asyncHandler";
import { getLeadAssignmentHistory } from "../services/assignmentHistory.service";

export const getLeadAssignmentHistoryController =
    asyncHandler(async (req: Request, res: Response) => {
        const user = req.user;

        if (!user || !user.organizationId) {
            throw new Error("Unauthorized");
        }

        const organizationId = user.organizationId;

        if (!organizationId) {
            throw new Error("Organization not found.");
        }

        const history =
            await getLeadAssignmentHistory(
                organizationId
            );

        res.status(200).json({
            success: true,
            data: history,
        });
    });