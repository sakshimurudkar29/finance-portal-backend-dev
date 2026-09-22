import {
  templateRegistry,
  formatNotificationContent,
  renderEmailForNotification,
} from "../services/notification/templates/templateRegistry.service";
import { resolveDeepLink } from "../services/notification/templates/deepLink";
import {
  NOTIFICATION_EVENT_TYPES,
  NotificationEventEnvelope,
} from "../contracts/notificationEvent.contract";

describe("Notification Template Registry & Content Rendering (Unit 5)", () => {
  const baseEvent: NotificationEventEnvelope = {
    eventId: "evt-test-1",
    organizationId: "org-1",
    eventType: "TASK.ASSIGNED",
    aggregateType: "TASK",
    aggregateId: "task-100",
    idempotencyKey: "idemp-test-1",
    payload: {},
    timestamp: new Date("2026-09-21T12:00:00.000Z"),
  };

  describe("1. Catalog Event Coverage", () => {
    it("has a registered template definition for every cataloged NOTIFICATION_EVENT_TYPES", () => {
      const registeredTypes = new Set(templateRegistry.getRegisteredEventTypes());

      for (const eventType of NOTIFICATION_EVENT_TYPES) {
        expect(registeredTypes.has(eventType)).toBe(true);

        const rendered = templateRegistry.renderInApp({
          ...baseEvent,
          eventType,
        });

        expect(rendered.title).toBeTruthy();
        expect(rendered.message).toBeTruthy();
        expect(["INFO", "SUCCESS", "WARNING", "ERROR"]).toContain(rendered.type);
      }
    });
  });

  describe("2. Lead Domain Template Rendering", () => {
    it("renders LEAD.CREATED with preserved wording", () => {
      const event: NotificationEventEnvelope = {
        ...baseEvent,
        eventType: "LEAD.CREATED",
        aggregateType: "LEAD",
        aggregateId: "lead-1",
        payload: { leadName: "Acme Corp" },
      };

      const content = templateRegistry.renderInApp(event);
      expect(content.title).toBe("New lead created");
      expect(content.message).toBe("Acme Corp was created");
      expect(content.type).toBe("INFO");
    });

    it("renders LEAD.ASSIGNED with actor name and lead name", () => {
      const event: NotificationEventEnvelope = {
        ...baseEvent,
        eventType: "LEAD.ASSIGNED",
        aggregateType: "LEAD",
        aggregateId: "lead-2",
        actor: { id: "user-1", name: "Alice" },
        payload: { leadName: "Wayne Enterprises" },
      };

      const content = templateRegistry.renderInApp(event);
      expect(content.title).toBe("Lead assigned to you");
      expect(content.message).toBe("Alice assigned you lead: Wayne Enterprises");
      expect(content.type).toBe("INFO");
    });

    it("renders LEAD.CONVERTED with preserved wording", () => {
      const event: NotificationEventEnvelope = {
        ...baseEvent,
        eventType: "LEAD.CONVERTED",
        aggregateType: "LEAD",
        aggregateId: "lead-3",
        payload: { leadName: "Stark Industries" },
      };

      const content = templateRegistry.renderInApp(event);
      expect(content.title).toBe("Lead converted");
      expect(content.message).toBe("Lead Stark Industries was successfully converted");
      expect(content.type).toBe("SUCCESS");
    });
  });

  describe("3. Deal Domain Template Rendering", () => {
    it("renders DEAL.WON with deal name and formatted amount", () => {
      const event: NotificationEventEnvelope = {
        ...baseEvent,
        eventType: "DEAL.WON",
        aggregateType: "DEAL",
        aggregateId: "deal-1",
        payload: { dealName: "Enterprise Tier 1", amount: 50000 },
      };

      const content = templateRegistry.renderInApp(event);
      expect(content.title).toBe("Deal Won!");
      expect(content.message).toBe("Deal Enterprise Tier 1 won for $50000");
      expect(content.type).toBe("SUCCESS");
    });

    it("renders DEAL.LOST with deal name", () => {
      const event: NotificationEventEnvelope = {
        ...baseEvent,
        eventType: "DEAL.LOST",
        aggregateType: "DEAL",
        aggregateId: "deal-2",
        payload: { dealName: "Midmarket Cloud" },
      };

      const content = templateRegistry.renderInApp(event);
      expect(content.title).toBe("Deal lost");
      expect(content.message).toBe('Deal "Midmarket Cloud" was marked as lost');
      expect(content.type).toBe("WARNING");
    });
  });

  describe("4. Task Domain Template Rendering", () => {
    it("renders TASK.ASSIGNED with actor and taskTitle", () => {
      const event: NotificationEventEnvelope = {
        ...baseEvent,
        eventType: "TASK.ASSIGNED",
        aggregateType: "TASK",
        aggregateId: "task-10",
        actor: { id: "user-2", name: "Bob" },
        payload: { taskTitle: "Review security findings" },
      };

      const content = templateRegistry.renderInApp(event);
      expect(content.title).toBe("New task assigned");
      expect(content.message).toBe("Bob assigned you task: Review security findings");
      expect(content.type).toBe("INFO");
    });

    it("renders TASK.OVERDUE with preserved wording", () => {
      const event: NotificationEventEnvelope = {
        ...baseEvent,
        eventType: "TASK.OVERDUE",
        aggregateType: "TASK",
        aggregateId: "task-11",
        payload: { taskTitle: "Submit quarterly report" },
      };

      const content = templateRegistry.renderInApp(event);
      expect(content.title).toBe("Task is overdue");
      expect(content.message).toBe("Task Submit quarterly report has passed its due date");
      expect(content.type).toBe("WARNING");
    });
  });

  describe("5. Payment Domain Template Rendering", () => {
    it("renders PAYMENT.RECEIVED with amount", () => {
      const event: NotificationEventEnvelope = {
        ...baseEvent,
        eventType: "PAYMENT.RECEIVED",
        aggregateType: "PAYMENT",
        aggregateId: "pay-1",
        payload: { amount: 1500 },
      };

      const content = templateRegistry.renderInApp(event);
      expect(content.title).toBe("Payment received");
      expect(content.message).toBe("Payment of $1500 received");
      expect(content.type).toBe("SUCCESS");
    });

    it("renders PAYMENT.FAILED with invoice number and error type", () => {
      const event: NotificationEventEnvelope = {
        ...baseEvent,
        eventType: "PAYMENT.FAILED",
        aggregateType: "PAYMENT",
        aggregateId: "pay-2",
        payload: { invoiceNumber: "INV-9901" },
      };

      const content = templateRegistry.renderInApp(event);
      expect(content.title).toBe("Payment failed");
      expect(content.message).toBe("Payment attempt failed for invoice: INV-9901");
      expect(content.type).toBe("ERROR");
    });
  });

  describe("6. Safe Fallbacks for Missing Data", () => {
    it("falls back to 'Someone' when actor is omitted in TASK.ASSIGNED", () => {
      const event: NotificationEventEnvelope = {
        ...baseEvent,
        eventType: "TASK.ASSIGNED",
        actor: undefined,
        payload: { taskTitle: "Fix typo" },
      };

      const content = templateRegistry.renderInApp(event);
      expect(content.message).toBe("Someone assigned you task: Fix typo");
    });

    it("falls back to 'A lead' when leadName is omitted in LEAD.CREATED", () => {
      const event: NotificationEventEnvelope = {
        ...baseEvent,
        eventType: "LEAD.CREATED",
        payload: {},
      };

      const content = templateRegistry.renderInApp(event);
      expect(content.message).toBe("A lead was created");
    });

    it("falls back to $0 when amount is missing in PAYMENT.RECEIVED", () => {
      const event: NotificationEventEnvelope = {
        ...baseEvent,
        eventType: "PAYMENT.RECEIVED",
        payload: {},
      };

      const content = templateRegistry.renderInApp(event);
      expect(content.message).toBe("Payment of $0 received");
    });
  });

  describe("7. Unknown / Custom Event Fallback", () => {
    it("returns clean, generic content for unknown event types without crashing", () => {
      const event: NotificationEventEnvelope = {
        ...baseEvent,
        eventType: "CUSTOM.NON_EXISTENT_EVENT" as any,
        aggregateType: "SYSTEM",
      };

      const content = templateRegistry.renderInApp(event);
      expect(content.title).toBe("New notification");
      expect(content.message).toBe("A new notification is available.");
      expect(content.type).toBe("INFO");
    });

    it("respects producer-supplied title and message on unknown events", () => {
      const event: NotificationEventEnvelope = {
        ...baseEvent,
        eventType: "CUSTOM.ANALYTICS_EVENT" as any,
        aggregateType: "SYSTEM",
        payload: {
          title: "Custom Report Generated",
          message: "Q3 executive report is ready for download.",
          type: "SUCCESS",
        },
      };

      const content = templateRegistry.renderInApp(event);
      expect(content.title).toBe("Custom Report Generated");
      expect(content.message).toBe("Q3 executive report is ready for download.");
      expect(content.type).toBe("SUCCESS");
    });
  });

  describe("8. Multi-Channel Content Representation", () => {
    it("renders Email content with subject, clean text and formatted HTML with deepLink", () => {
      const event: NotificationEventEnvelope = {
        ...baseEvent,
        eventType: "TASK.ASSIGNED",
        aggregateType: "TASK",
        aggregateId: "task-55",
        actor: { id: "u-1", name: "Sarah" },
        payload: { taskTitle: "Review architecture" },
      };

      const emailContent = templateRegistry.renderEmail(event);
      expect(emailContent.subject).toBe("New task assigned");
      expect(emailContent.text).toBe("Sarah assigned you task: Review architecture");
      expect(emailContent.html).toContain("<h2>New task assigned</h2>");
      expect(emailContent.html).toContain("<p>Sarah assigned you task: Review architecture</p>");
      expect(emailContent.html).toContain('href="/tasks/task-55"');
      expect(emailContent.html).toContain("View Details");
    });

    it("renders Email content from persisted notification record for delivery worker", () => {
      const notification = {
        title: "Deal Closed",
        message: "Deal Acme Corp was closed by Rep",
        deepLink: "/crm/deals/deal-101",
      };

      const rendered = renderEmailForNotification(notification);
      expect(rendered.subject).toBe("Deal Closed");
      expect(rendered.text).toBe("Deal Acme Corp was closed by Rep");
      expect(rendered.html).toContain("<h2>Deal Closed</h2>");
      expect(rendered.html).toContain('href="/crm/deals/deal-101"');
      expect(rendered.html).toContain("View Details");
    });

    it("renders WhatsApp and Push content representations", () => {
      const event: NotificationEventEnvelope = {
        ...baseEvent,
        eventType: "COMMUNICATION.WHATSAPP_RECEIVED",
        aggregateType: "COMMUNICATION",
        aggregateId: "conv-99",
        actor: { id: "u-3", name: "David" },
        payload: { messagePreview: "Can you send the contract?" },
      };

      const rendered = templateRegistry.renderAll(event);
      expect(rendered.whatsapp.text).toContain("WhatsApp message from David");
      expect(rendered.whatsapp.text).toContain("Can you send the contract?");
      expect(rendered.push.title).toBe("WhatsApp message from David");
      expect(rendered.push.body).toBe("Can you send the contract?");
      expect(rendered.push.deepLink).toBe("/inbox/conversations/conv-99");
    });
  });

  describe("9. Deep Link Generation", () => {
    it("generates correct cross-module deep links", () => {
      expect(resolveDeepLink("LEAD", "lead-1")).toBe("/crm/leads/lead-1");
      expect(resolveDeepLink("DEAL", "deal-2")).toBe("/crm/deals/deal-2");
      expect(resolveDeepLink("TASK", "task-3")).toBe("/tasks/task-3");
      expect(resolveDeepLink("MEETING", "meet-4")).toBe("/meetings/meet-4");
      expect(resolveDeepLink("WHATSAPP", "chat-5")).toBe("/inbox/conversations/chat-5");
      expect(resolveDeepLink("INVOICE", "inv-6")).toBe("/finance/invoices/inv-6");
      expect(resolveDeepLink("PAYMENT", "pay-7")).toBe("/finance/payments/pay-7");
      expect(resolveDeepLink("PROJECT", "proj-8")).toBe("/projects/proj-8");
      expect(resolveDeepLink("SYSTEM", "sys-9")).toBe("/settings");
    });

    it("respects explicit deepLink override when provided", () => {
      expect(resolveDeepLink("TASK", "task-1", "/custom/task/link")).toBe("/custom/task/link");
    });
  });

  describe("10. Drop-in Orchestrator and Aggregation Compatibility", () => {
    it("formatNotificationContent function matches expected interface for orchestrator", () => {
      const event: NotificationEventEnvelope = {
        ...baseEvent,
        eventType: "COMMUNICATION.WHATSAPP_RECEIVED",
        actor: { id: "u-1", name: "Alice" },
        payload: { messagePreview: "Hello world" },
      };

      const content = formatNotificationContent(event);
      expect(content).toHaveProperty("title", "WhatsApp message from Alice");
      expect(content).toHaveProperty("message", "Hello world");
      expect(content).toHaveProperty("type", "INFO");

      // Verify aggregation title composition
      const aggregatedTitle = `${content.title} (3)`;
      expect(aggregatedTitle).toBe("WhatsApp message from Alice (3)");
    });
  });
});
