const mockPrisma: any = {
  notification: {
    findFirst: jest.fn(),
    findUnique: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    updateMany: jest.fn(),
  },
  notificationEvent: {
    findFirst: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    upsert: jest.fn(),
  },
  notificationRule: {
    findMany: jest.fn(),
  },
  notificationPreference: {
    findUnique: jest.fn(),
    findMany: jest.fn(),
  },
  notificationDelivery: {
    findMany: jest.fn(),
    findUnique: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    updateMany: jest.fn(),
  },
  campaign: {
    findFirst: jest.fn(),
    findUnique: jest.fn(),
  },
  fileUpload: {
    findFirst: jest.fn(),
    findUnique: jest.fn(),
  },
  lead: {
    findFirst: jest.fn(),
    findUnique: jest.fn(),
  },
  leadNote: {
    findFirst: jest.fn(),
    findUnique: jest.fn(),
  },
  deal: {
    findFirst: jest.fn(),
    findUnique: jest.fn(),
  },
  dealNote: {
    findFirst: jest.fn(),
    findUnique: jest.fn(),
  },
  user: {
    findMany: jest.fn(),
    findUnique: jest.fn(),
    findFirst: jest.fn(),
  },
  $transaction: jest.fn(),
};

jest.mock("../lib/prisma", () => ({ prisma: mockPrisma }));
jest.mock("../lib/socket", () => ({
  getIO: jest.fn().mockReturnValue({
    to: jest.fn().mockReturnValue({
      emit: jest.fn(),
    }),
  }),
}));

import { NotificationTemplateRegistry } from "../services/notification/templates/templateRegistry.service";
import { resolveDeepLink } from "../services/notification/templates/deepLink";
import { resolveRecipients } from "../services/notification/pipeline/recipient.service";
import { validateNotificationSourceContext } from "../services/notification/pipeline/sourceValidation.service";
import { ingestNotificationEvent } from "../services/notification/eventIngestion.service";
import { notificationMetrics } from "../services/notification/notificationMetrics.service";
import { NotificationEventEnvelope } from "../contracts/notificationEvent.contract";

describe("Unit 7: Marketing + Documents + Notes + Metrics", () => {
  const orgId = "org-test-unit7";
  const otherOrgId = "org-other-unit7";
  let registry: NotificationTemplateRegistry;

  beforeEach(() => {
    jest.clearAllMocks();
    notificationMetrics.reset();
    registry = new NotificationTemplateRegistry();

    mockPrisma.$transaction.mockImplementation(async (callback: any) => {
      return callback(mockPrisma);
    });
    mockPrisma.notificationRule.findMany.mockResolvedValue([]);
    mockPrisma.notificationPreference.findUnique.mockResolvedValue(null);
    mockPrisma.notificationEvent.create.mockImplementation((args: any) =>
      Promise.resolve({ id: `ne-${Date.now()}`, ...args.data })
    );
    mockPrisma.notification.create.mockImplementation((args: any) =>
      Promise.resolve({ id: `notif-${Date.now()}`, ...args.data })
    );
    mockPrisma.notificationDelivery.create.mockImplementation((args: any) =>
      Promise.resolve({ id: `del-${Date.now()}`, ...args.data })
    );
  });

  // =========================================================================
  // 1. TEMPLATE REGISTRY TESTS
  // =========================================================================
  describe("Template Registry & Content", () => {
    it("resolves all six Unit 7 event types from the registry", () => {
      const registeredTypes = registry.getRegisteredEventTypes();
      expect(registeredTypes).toContain("MARKETING.CAMPAIGN_LAUNCHED");
      expect(registeredTypes).toContain("MARKETING.CAMPAIGN_COMPLETED");
      expect(registeredTypes).toContain("FILE.PROCESSED");
      expect(registeredTypes).toContain("FILE.FAILED");
      expect(registeredTypes).toContain("LEAD.NOTE_ADDED");
      expect(registeredTypes).toContain("DEAL.NOTE_ADDED");
    });

    it("renders MARKETING.CAMPAIGN_LAUNCHED with SUCCESS visual type and /marketing deep link", () => {
      const tpl = registry.getTemplate("MARKETING.CAMPAIGN_LAUNCHED");
      expect(tpl).toBeDefined();

      const event: any = {
        eventId: "ev-camp-1",
        organizationId: orgId,
        eventType: "MARKETING.CAMPAIGN_LAUNCHED",
        aggregateType: "MARKETING",
        aggregateId: "camp-123",
        idempotencyKey: "idem-camp-1",
        payload: { name: "Summer Promo 2026", budget: 50000, channel: "Email" },
      };

      const inApp = tpl!.renderInApp(event);
      expect(inApp.title).toBe("Campaign Launched: Summer Promo 2026");
      expect(inApp.type).toBe("SUCCESS");

      const link = resolveDeepLink(event.aggregateType, event.aggregateId);
      expect(link).toBe("/marketing");
    });

    it("renders MARKETING.CAMPAIGN_COMPLETED with INFO visual type", () => {
      const tpl = registry.getTemplate("MARKETING.CAMPAIGN_COMPLETED");
      expect(tpl).toBeDefined();

      const event: any = {
        eventId: "ev-camp-2",
        organizationId: orgId,
        eventType: "MARKETING.CAMPAIGN_COMPLETED",
        aggregateType: "MARKETING",
        aggregateId: "camp-123",
        idempotencyKey: "idem-camp-2",
        payload: { name: "Winter Sale" },
      };

      const inApp = tpl!.renderInApp(event);
      expect(inApp.title).toBe("Campaign Completed: Winter Sale");
      expect(inApp.type).toBe("INFO");
    });

    it("renders FILE.PROCESSED with SUCCESS visual type and /documents deep link", () => {
      const tpl = registry.getTemplate("FILE.PROCESSED");
      expect(tpl).toBeDefined();

      const event: any = {
        eventId: "ev-file-1",
        organizationId: orgId,
        eventType: "FILE.PROCESSED",
        aggregateType: "DOCUMENT",
        aggregateId: "file-123",
        idempotencyKey: "idem-file-1",
        payload: { fileName: "leads.csv", rowsTotal: 500, rowsIngested: 500, leadsCreated: 450 },
      };

      const inApp = tpl!.renderInApp(event);
      expect(inApp.title).toBe("File Processing Completed: leads.csv");
      expect(inApp.type).toBe("SUCCESS");
      expect(inApp.message).toContain("500 rows ingested");

      const link = resolveDeepLink("DOCUMENT", "file-123");
      expect(link).toBe("/documents/file-123");
    });

    it("renders FILE.FAILED with ERROR visual type and error message", () => {
      const tpl = registry.getTemplate("FILE.FAILED");
      expect(tpl).toBeDefined();

      const event: any = {
        eventId: "ev-file-2",
        organizationId: orgId,
        eventType: "FILE.FAILED",
        aggregateType: "DOCUMENT",
        aggregateId: "file-123",
        idempotencyKey: "idem-file-2",
        payload: { fileName: "invalid.xlsx", errorMessage: "Corrupt file header" },
      };

      const inApp = tpl!.renderInApp(event);
      expect(inApp.title).toBe("File Processing Failed: invalid.xlsx");
      expect(inApp.type).toBe("ERROR");
      expect(inApp.message).toContain("Corrupt file header");
    });

    it("renders LEAD.NOTE_ADDED with INFO visual type and deep link to lead", () => {
      const tpl = registry.getTemplate("LEAD.NOTE_ADDED");
      expect(tpl).toBeDefined();

      const event: any = {
        eventId: "ev-ln-1",
        organizationId: orgId,
        eventType: "LEAD.NOTE_ADDED",
        aggregateType: "LEAD",
        aggregateId: "lead-456",
        idempotencyKey: "idem-ln-1",
        actor: { id: "user-author", name: "Alice" },
        payload: { leadName: "Acme Corp Lead", note: "Customer requested pricing deck" },
      };

      const inApp = tpl!.renderInApp(event);
      expect(inApp.title).toBe("New note added to lead Acme Corp Lead");
      expect(inApp.type).toBe("INFO");
      expect(inApp.message).toContain("Alice added a note");

      const link = resolveDeepLink("LEAD", "lead-456");
      expect(link).toBe("/crm/leads/lead-456");
    });

    it("renders DEAL.NOTE_ADDED with INFO visual type and deep link to deal", () => {
      const tpl = registry.getTemplate("DEAL.NOTE_ADDED");
      expect(tpl).toBeDefined();

      const event: any = {
        eventId: "ev-dn-1",
        organizationId: orgId,
        eventType: "DEAL.NOTE_ADDED",
        aggregateType: "DEAL",
        aggregateId: "deal-789",
        idempotencyKey: "idem-dn-1",
        actor: { id: "user-author", name: "Bob" },
        payload: { dealTitle: "Enterprise SaaS Deal", note: "Signed NDA received" },
      };

      const inApp = tpl!.renderInApp(event);
      expect(inApp.title).toBe("New note added to deal Enterprise SaaS Deal");
      expect(inApp.type).toBe("INFO");
      expect(inApp.message).toContain("Bob added a note");

      const link = resolveDeepLink("DEAL", "deal-789");
      expect(link).toBe("/crm/deals/deal-789");
    });
  });

  // =========================================================================
  // 2. RECIPIENT RESOLUTION TESTS
  // =========================================================================
  describe("Recipient Resolution", () => {
    it("resolves ADMIN, MARKETING_MANAGER, MARKETING_EXECUTIVE users for MARKETING events", async () => {
      mockPrisma.user.findMany
        .mockResolvedValueOnce([
          { id: "user-admin", email: "admin@test.com", name: "Admin User" },
          { id: "user-mktg", email: "mktg@test.com", name: "Marketing Lead" },
        ])
        .mockResolvedValueOnce([
          { id: "user-admin", email: "admin@test.com", name: "Admin User" },
          { id: "user-mktg", email: "mktg@test.com", name: "Marketing Lead" },
        ]);

      const event: any = {
        eventId: "ev-mktg-recip",
        organizationId: orgId,
        eventType: "MARKETING.CAMPAIGN_LAUNCHED",
        aggregateType: "MARKETING",
        aggregateId: "camp-123",
        idempotencyKey: "idem-mktg-recip",
      };

      const recipients = await resolveRecipients(event);
      expect(recipients).toHaveLength(2);
      expect(recipients.map((r) => r.userId)).toEqual(["user-admin", "user-mktg"]);

      expect(mockPrisma.user.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            organizationId: orgId,
            role: { name: { in: ["ADMIN", "MARKETING_MANAGER", "MARKETING_EXECUTIVE"], mode: "insensitive" } },
          }),
        })
      );
    });

    it("resolves file uploader for DOCUMENT events", async () => {
      mockPrisma.fileUpload.findFirst.mockResolvedValue({
        id: "file-123",
        organizationId: orgId,
        uploadedById: "user-uploader-1",
      });
      mockPrisma.user.findMany.mockResolvedValue([
        { id: "user-uploader-1", email: "uploader@test.com", name: "Uploader" },
      ]);

      const event: any = {
        eventId: "ev-doc-recip",
        organizationId: orgId,
        eventType: "FILE.PROCESSED",
        aggregateType: "DOCUMENT",
        aggregateId: "file-123",
        idempotencyKey: "idem-doc-recip",
      };

      const recipients = await resolveRecipients(event);
      expect(recipients).toHaveLength(1);
      expect(recipients[0].userId).toBe("user-uploader-1");
    });

    it("resolves lead assignee and excludes note author for LEAD.NOTE_ADDED", async () => {
      mockPrisma.lead.findFirst.mockResolvedValue({
        id: "lead-123",
        assignedToId: "rep-sales",
      });
      mockPrisma.user.findMany.mockResolvedValue([
        { id: "rep-sales", email: "sales@test.com", name: "Sales Rep" },
      ]);

      const event: any = {
        eventId: "ev-lead-recip",
        organizationId: orgId,
        eventType: "LEAD.NOTE_ADDED",
        aggregateType: "LEAD",
        aggregateId: "lead-123",
        idempotencyKey: "idem-lead-recip",
        actor: { id: "user-author" },
        targetRecipients: {
          excludeUserIds: ["user-author"],
        },
      };

      const recipients = await resolveRecipients(event);
      expect(recipients).toHaveLength(1);
      expect(recipients[0].userId).toBe("rep-sales");
    });

    it("excludes author even if author is the assigned user on a note", async () => {
      mockPrisma.lead.findFirst.mockResolvedValue({
        id: "lead-123",
        assignedToId: "user-author",
      });

      const event: any = {
        eventId: "ev-lead-self",
        organizationId: orgId,
        eventType: "LEAD.NOTE_ADDED",
        aggregateType: "LEAD",
        aggregateId: "lead-123",
        idempotencyKey: "idem-lead-self",
        actor: { id: "user-author" },
        targetRecipients: {
          excludeUserIds: ["user-author"],
        },
      };

      const recipients = await resolveRecipients(event);
      expect(recipients).toHaveLength(0);
    });
  });

  // =========================================================================
  // 3. SOURCE VALIDATION TESTS
  // =========================================================================
  describe("Source Validation", () => {
    it("validates campaign exists and is ACTIVE for CAMPAIGN_LAUNCHED", async () => {
      mockPrisma.campaign.findFirst.mockResolvedValue({
        id: "camp-active",
        status: "ACTIVE",
        organizationId: orgId,
      });

      const result = await validateNotificationSourceContext({
        organizationId: orgId,
        aggregateType: "MARKETING",
        aggregateId: "camp-active",
        eventType: "MARKETING.CAMPAIGN_LAUNCHED",
      });
      expect(result.isValid).toBe(true);
    });

    it("suppresses CAMPAIGN_LAUNCHED if current campaign status is not ACTIVE", async () => {
      mockPrisma.campaign.findFirst.mockResolvedValue({
        id: "camp-draft",
        status: "DRAFT",
        organizationId: orgId,
      });

      const result = await validateNotificationSourceContext({
        organizationId: orgId,
        aggregateType: "MARKETING",
        aggregateId: "camp-draft",
        eventType: "MARKETING.CAMPAIGN_LAUNCHED",
      });
      expect(result.isValid).toBe(false);
      expect(result.reason).toContain("status is not ACTIVE");
    });

    it("suppresses MARKETING event if campaign belongs to another tenant or is missing", async () => {
      mockPrisma.campaign.findFirst.mockResolvedValue(null);

      const result = await validateNotificationSourceContext({
        organizationId: otherOrgId,
        aggregateType: "MARKETING",
        aggregateId: "camp-other",
        eventType: "MARKETING.CAMPAIGN_COMPLETED",
      });
      expect(result.isValid).toBe(false);
      expect(result.reason).toContain("does not exist or does not belong");
    });

    it("validates FileUpload exists and suppresses FILE.PROCESSED if status is FAILED", async () => {
      mockPrisma.fileUpload.findFirst.mockResolvedValue({
        id: "file-failed",
        status: "FAILED",
        organizationId: orgId,
      });

      const result = await validateNotificationSourceContext({
        organizationId: orgId,
        aggregateType: "DOCUMENT",
        aggregateId: "file-failed",
        eventType: "FILE.PROCESSED",
      });
      expect(result.isValid).toBe(false);
      expect(result.reason).toContain("status is FAILED");
    });

    it("validates FILE.PROCESSED as valid when file status is DONE", async () => {
      mockPrisma.fileUpload.findFirst.mockResolvedValue({
        id: "file-done",
        status: "DONE",
        organizationId: orgId,
      });

      const result = await validateNotificationSourceContext({
        organizationId: orgId,
        aggregateType: "DOCUMENT",
        aggregateId: "file-done",
        eventType: "FILE.PROCESSED",
      });
      expect(result.isValid).toBe(true);
    });

    it("validates LEAD.NOTE_ADDED verifies both lead and leadNote existence", async () => {
      mockPrisma.lead.findFirst.mockResolvedValue({ id: "lead-1", organizationId: orgId });
      mockPrisma.leadNote.findFirst.mockResolvedValue({ id: "note-1", leadId: "lead-1" });

      const result = await validateNotificationSourceContext({
        organizationId: orgId,
        aggregateType: "LEAD",
        aggregateId: "lead-1",
        eventType: "LEAD.NOTE_ADDED",
        payload: { noteId: "note-1" },
      });
      expect(result.isValid).toBe(true);
    });

    it("suppresses LEAD.NOTE_ADDED if noteId does not exist on the lead", async () => {
      mockPrisma.lead.findFirst.mockResolvedValue({ id: "lead-1", organizationId: orgId });
      mockPrisma.leadNote.findFirst.mockResolvedValue(null);

      const result = await validateNotificationSourceContext({
        organizationId: orgId,
        aggregateType: "LEAD",
        aggregateId: "lead-1",
        eventType: "LEAD.NOTE_ADDED",
        payload: { noteId: "deleted-note" },
      });
      expect(result.isValid).toBe(false);
      expect(result.reason).toContain("does not exist on Lead");
    });

    it("suppresses DEAL.NOTE_ADDED if Deal belongs to another organization", async () => {
      mockPrisma.deal.findFirst.mockResolvedValue(null);

      const result = await validateNotificationSourceContext({
        organizationId: otherOrgId,
        aggregateType: "DEAL",
        aggregateId: "deal-1",
        eventType: "DEAL.NOTE_ADDED",
        payload: { noteId: "note-1" },
      });
      expect(result.isValid).toBe(false);
      expect(result.reason).toContain("does not exist or does not belong");
    });
  });

  // =========================================================================
  // 4. END-TO-END INGESTION & PIPELINE INTEGRATION
  // =========================================================================
  describe("End-to-End Ingestion Pipeline", () => {
    it("successfully ingests and creates notifications for MARKETING.CAMPAIGN_LAUNCHED", async () => {
      mockPrisma.campaign.findFirst.mockResolvedValue({
        id: "camp-100",
        status: "ACTIVE",
        organizationId: orgId,
      });
      mockPrisma.user.findMany
        .mockResolvedValueOnce([{ id: "user-admin", email: "admin@test.com" }])
        .mockResolvedValueOnce([{ id: "user-admin", email: "admin@test.com", name: "Admin" }]);

      const res = await ingestNotificationEvent({
        eventId: "event-camp-launch-1",
        organizationId: orgId,
        eventType: "MARKETING.CAMPAIGN_LAUNCHED",
        aggregateType: "MARKETING",
        aggregateId: "camp-100",
        idempotencyKey: "idem-camp-launch-1",
        payload: { name: "Q4 Blitz", budget: 20000 },
      });

      expect(res.result?.status).toBe("PROCESSED");
      expect(res.result?.notificationsCreated.length).toBe(1);

      const metrics = notificationMetrics.getMetrics();
      expect(metrics.eventsIngested).toBe(1);
      expect(metrics.eventsProcessed).toBe(1);
      expect(metrics.notificationsCreated).toBe(1);
    });

    it("idempotency prevents duplicate ingestion and increments duplicate metrics", async () => {
      mockPrisma.notificationEvent.findFirst.mockResolvedValue({
        id: "existing-ne",
        idempotencyKey: "idem-duplicate-unit7",
        status: "PROCESSED",
      });

      const res = await ingestNotificationEvent({
        eventId: "event-duplicate-1",
        organizationId: orgId,
        eventType: "FILE.PROCESSED",
        aggregateType: "DOCUMENT",
        aggregateId: "file-100",
        idempotencyKey: "idem-duplicate-unit7",
      });

      expect(res.result?.status).toBe("SKIPPED_DUPLICATE");
      const metrics = notificationMetrics.getMetrics();
      expect(metrics.eventsSkippedDuplicate).toBe(1);
    });

    it("suppresses notification when source context validation fails and records metric", async () => {
      mockPrisma.notificationEvent.findFirst.mockResolvedValue(null);
      mockPrisma.user.findMany
        .mockResolvedValueOnce([{ id: "user-admin", email: "admin@test.com" }])
        .mockResolvedValueOnce([{ id: "user-admin", email: "admin@test.com", name: "Admin" }]);

      // Campaign status is DRAFT, not ACTIVE -> source validation rejection
      mockPrisma.campaign.findFirst.mockResolvedValue({
        id: "camp-stale",
        status: "DRAFT",
        organizationId: orgId,
      });

      const res = await ingestNotificationEvent({
        eventId: "event-camp-stale-1",
        organizationId: orgId,
        eventType: "MARKETING.CAMPAIGN_LAUNCHED",
        aggregateType: "MARKETING",
        aggregateId: "camp-stale",
        idempotencyKey: "idem-camp-stale-1",
      });

      expect(res.result?.notificationsCreated.length).toBe(0);
      expect(res.result?.reason).toContain("Suppressed by source context re-check");
      const metrics = notificationMetrics.getMetrics();
      expect(metrics.suppression.bySourceContext).toBe(1);
    });

    it("successfully ingests FILE.FAILED and notifies uploader", async () => {
      mockPrisma.notificationEvent.findFirst.mockResolvedValue(null);
      mockPrisma.fileUpload.findFirst.mockResolvedValue({
        id: "file-err",
        status: "FAILED",
        organizationId: orgId,
        uploadedById: "user-uploader-2",
      });
      mockPrisma.user.findMany.mockResolvedValue([
        { id: "user-uploader-2", email: "uploader2@test.com", name: "Uploader Two" },
      ]);

      const res = await ingestNotificationEvent({
        eventId: "event-file-fail-1",
        organizationId: orgId,
        eventType: "FILE.FAILED",
        aggregateType: "DOCUMENT",
        aggregateId: "file-err",
        idempotencyKey: "idem-file-fail-1",
        payload: { fileName: "contacts.csv", errorMessage: "Missing required column" },
      });

      expect(res.result?.status).toBe("PROCESSED");
      expect(res.result?.notificationsCreated.length).toBe(1);
    });

    it("successfully ingests DEAL.NOTE_ADDED and notifies deal assignee excluding note author", async () => {
      mockPrisma.notificationEvent.findFirst.mockResolvedValue(null);
      mockPrisma.deal.findFirst.mockResolvedValue({
        id: "deal-100",
        name: "Big Deal",
        assignedToId: "sales-rep-1",
        organizationId: orgId,
      });
      mockPrisma.dealNote.findFirst.mockResolvedValue({
        id: "note-100",
        dealId: "deal-100",
      });
      mockPrisma.user.findMany.mockResolvedValue([
        { id: "sales-rep-1", email: "rep1@test.com", name: "Sales Rep 1" },
      ]);

      const res = await ingestNotificationEvent({
        eventId: "event-deal-note-1",
        organizationId: orgId,
        eventType: "DEAL.NOTE_ADDED",
        aggregateType: "DEAL",
        aggregateId: "deal-100",
        idempotencyKey: "idem-deal-note-1",
        actor: { id: "colleague-user", name: "Colleague" },
        targetRecipients: {
          excludeUserIds: ["colleague-user"],
        },
        payload: {
          dealId: "deal-100",
          dealTitle: "Big Deal",
          noteId: "note-100",
          note: "Met the client VP",
        },
      });

      expect(res.result?.status).toBe("PROCESSED");
      expect(res.result?.notificationsCreated.length).toBe(1);
    });
  });
});
