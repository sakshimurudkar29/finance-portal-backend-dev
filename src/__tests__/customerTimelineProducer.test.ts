const mockPrisma = {
  customerTimelineEvent: {
    findUnique: jest.fn(),
    create: jest.fn(),
    findUniqueOrThrow: jest.fn(),
  },
  invoice: {
    findFirst: jest.fn(),
  },
  client: {
    findFirst: jest.fn(),
  },
  activity: {
    findFirst: jest.fn(),
  },
  contact: {
    findFirst: jest.fn(),
  },
  lead: {
    findFirst: jest.fn(),
  },
  deal: {
    findFirst: jest.fn(),
  },
  task: {
    findFirst: jest.fn(),
  },
  project: {
    findFirst: jest.fn(),
  },
  payment: {
    findFirst: jest.fn(),
  },
};

jest.mock("../lib/prisma", () => ({ prisma: mockPrisma }));

import { emitCustomerTimelineEvent } from "../services/customerTimelineProducer.service";
import { resolveCustomerId } from "../services/customerTimelineIdentity.service";

describe("customer timeline producers", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("resolves an invoice through its canonical client", async () => {
    mockPrisma.invoice.findFirst.mockResolvedValue({ clientId: "client-1", dealId: null });

    await expect(resolveCustomerId("invoice", "invoice-1", "org-1")).resolves.toBe("client-1");
  });

  it("does not create a duplicate when a producer retries the same event", async () => {
    const existingEvent = { id: "timeline-1", idempotencyKey: "activity:activity-1:created" };
    mockPrisma.customerTimelineEvent.findUnique
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(existingEvent);
    mockPrisma.customerTimelineEvent.create.mockResolvedValue(existingEvent);
    mockPrisma.activity.findFirst.mockResolvedValue({ entityType: "CONTACT", entityId: "contact-1" });
    mockPrisma.contact.findFirst.mockResolvedValue({ clientId: "client-1" });

    const input = {
      organizationId: "org-1",
      producer: "activity" as const,
      entityId: "activity-1",
      sourceEventId: "activity-1",
      eventType: "created",
      source: "INTERNAL",
    };

    await expect(emitCustomerTimelineEvent(input)).resolves.toEqual(existingEvent);
    await expect(emitCustomerTimelineEvent(input)).resolves.toEqual(existingEvent);
    expect(mockPrisma.customerTimelineEvent.create).toHaveBeenCalledTimes(1);
    expect(mockPrisma.customerTimelineEvent.findUnique).toHaveBeenNthCalledWith(1, {
      where: {
        organizationId_idempotencyKey: {
          organizationId: "org-1",
          idempotencyKey: "activity:activity-1:created",
        },
      },
    });
    expect(mockPrisma.customerTimelineEvent.findUnique).toHaveBeenNthCalledWith(2, {
      where: {
        organizationId_idempotencyKey: {
          organizationId: "org-1",
          idempotencyKey: "activity:activity-1:created",
        },
      },
    });
  });
});
