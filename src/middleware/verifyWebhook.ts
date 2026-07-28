import { Request, Response, NextFunction } from "express";
import { randomUUID } from "crypto";

import {
    validateWebhookRequest,
} from "../security/webhook";

import {
    validateWebhookEnvelope,
} from "../validators/webhook.validator";

import {
    AppError,
    ErrorCode,
} from "../shared/error";

import {
    WebhookRequest,
    WebhookSource,
    WebhookEvent,
} from "../types/webhook";

export async function verifyWebhook(
    req: WebhookRequest,
    _res: Response,
    next: NextFunction
) {
    try {
        const signature =
            String(
                req.headers["x-webhook-signature"] ??
                req.headers.signature ??
                ""
            );

        const body = req.body as {
            source?: string;
        };

        const source = String(
            req.headers["x-webhook-source"] ??
            body.source ??
            ""
        ).toUpperCase();

        const payload =
            typeof req.body === "string"
                ? req.body
                : JSON.stringify(req.body);

        const valid =
            validateWebhookRequest(
                payload,
                signature,
                source
            );

        if (!valid) {
            throw new AppError(
                ErrorCode.UNAUTHORIZED,
                "Invalid webhook request.",
                401
            );
        }

        const envelope =
            validateWebhookEnvelope(
                req.body
            );

        req.webhook = {
            requestId:
                envelope.metadata?.requestId ??
                randomUUID(),

            organizationId:
                envelope.metadata?.organizationId ??
                "",

            source:
                envelope.source as WebhookSource,

            event:
                envelope.event as WebhookEvent,

            receivedAt:
                envelope.metadata?.timestamp
                    ? new Date(
                        envelope.metadata.timestamp
                    )
                    : new Date(),

            signature,
        };

        return next();
    } catch (error) {
        return next(error);
    }
}