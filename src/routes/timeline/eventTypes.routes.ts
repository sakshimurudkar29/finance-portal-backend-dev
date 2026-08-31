import { Request, Response } from "express";
import { CUSTOMER_TIMELINE_EVENT_REGISTRY } from "../../contracts/customerTimelineEvent.contract";

export const getEventTypes = (_req: Request, res: Response) => {
  return res.json({ success: true, data: CUSTOMER_TIMELINE_EVENT_REGISTRY });
};
