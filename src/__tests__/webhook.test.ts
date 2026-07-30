import { jest } from "@jest/globals";

const emitMock = jest.fn();
const toMock = jest.fn().mockReturnValue({ emit: emitMock });

jest.mock("../lib/socket", () => ({
  getIO: () => ({
    to: toMock,
    emit: emitMock,
  }),
}));

import { webhookDispatcher } from "../services/webhook/webhookDispatcher.service";
import { registerWebhookHandlers } from "../services/webhook/webhookModuleRegistry";

describe("webhook dispatcher", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    registerWebhookHandlers();
  });

  it("dispatches CRM webhooks and emits refresh events", async () => {
    const result = await webhookDispatcher.dispatch({
      organizationId: "org-1",
      source: "CRM",
      event: "LEAD_CREATED",
      payload: { leadId: "lead-1" },
      requestId: "req-1",
      receivedAt: new Date("2026-01-01T00:00:00.000Z"),
    });

    expect(result.success).toBe(true);
    expect(result.processed).toBe(true);
    expect(toMock).toHaveBeenCalledWith("org:org-1");
    expect(emitMock).toHaveBeenCalledWith(
      "crm:refresh",
      expect.objectContaining({ organizationId: "org-1", event: "LEAD_CREATED", source: "CRM" })
    );
    expect(emitMock).toHaveBeenCalledWith(
      "dashboard:refresh",
      expect.objectContaining({ organizationId: "org-1", event: "LEAD_CREATED", source: "CRM" })
    );
  });
});
