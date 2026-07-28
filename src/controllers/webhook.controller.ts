import { Request, Response, NextFunction } from "express";

import {
  WebhookRequest,
} from "../types/webhook";

import {
  webhookService,
} from "../services/webhook/webhook.service";

export class WebhookController {
  async receive(
    req: Request,
    res: Response,
    next: NextFunction
  ) {
    try {
      const result =
        await webhookService.process(
          req as WebhookRequest
        );

      return res.status(200).json(
        webhookService.success(
          result
        )
      );
    } catch (error) {
      return next(error);
    }
  }
}

export const webhookController =
  new WebhookController();