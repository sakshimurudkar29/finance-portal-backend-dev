import { prisma } from "../lib/prisma";
import { buildActivity } from "../lib/activityLogger";


export const withActivityLog = (options: any) => {
    return (handler: any) => async (req: any, res: any, next: any) => {
        const userId = req.user?.userId;
        const orgId = req.user?.organizationId;

        try {
            // capture response
            const originalJson = res.json;

            res.json = async (data: any) => {
                try {
                    const entityId =
                        options.getEntityId?.(req, data) || req.params.id;

                    const message =
                        typeof options.message === "function"
                            ? options.message(req, data)
                            : options.message;

                    await prisma.activity.create({
                        data: buildActivity({
                            organizationId: orgId,
                            entityType: options.entityType,
                            entityId,
                            type: options.type,
                            message,
                            userId,
                            metadata: options.metadata?.(req, data) // metadata
                        }),
                    });
                } catch (e) {
                    console.error("Activity log failed:", e);
                }

                return originalJson.call(res, data);
            };

            await handler(req, res, next);
        } catch (err) {
            next(err);
        }
    };
};