import { Router, Request, Response, NextFunction } from "express";
import { TimelineService } from "../../services/timeline/timeline.service";
import { CreateTimelineEventSchema } from "../../validators/timeline.validator";
import { requireAuth, requireOrganization } from "../../middleware/auth";
import { AppError, ErrorCode } from "../../shared/error";

const router = Router();
const service = new TimelineService();

router.post(
  "/customers/:id/timeline/events",
  requireAuth,
  requireOrganization,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { id } = req.params;
      const data = CreateTimelineEventSchema.parse({ ...req.body, customerId: id });
      
      // Additional validation: Ensure customer belongs to tenant
      const { prisma } = await import("../../lib/prisma");
      const customer = await prisma.client.findFirst({
        where: { id, organizationId: req.user!.organizationId! }
      });

      if (!customer) {
        return next(new AppError(ErrorCode.NOT_FOUND, "Customer not found.", 404));
      }

      const event = await service.createEvent(req.user!.organizationId!, data);
      res.status(201).json(event);
    } catch (error) {
      next(error);
    }
  }
);

router.get(
  "/customers/:id/timeline",
  requireAuth,
  requireOrganization,
  async (req: Request, res: Response, next: NextFunction) => {
    const { id } = req.params;
    const { cursor, types, from, to } = req.query;

    try {
      // Security: Verify customer belongs to tenant
      const { prisma } = await import("../../lib/prisma");
      const customer = await prisma.client.findFirst({
        where: { id, organizationId: req.user!.organizationId! }
      });
      if (!customer) {
        return next(new AppError(ErrorCode.NOT_FOUND, "Customer not found.", 404));
      }

      const result = await service.getEvents(req.user!.organizationId!, id, {
        cursor: cursor as string,
        types: types ? (types as string).split(",") : undefined,
        from: from ? new Date(from as string) : undefined,
        to: to ? new Date(to as string) : undefined,
      });
      res.json(result);
    } catch (error) {
      next(error);
    }
  }
);

export default router;
