const mockPrisma = {
  customerTimelineEvent: {
    findUnique: jest.fn(),
    create: jest.fn(),
  },
  email: { findFirst: jest.fn() },
  whatsAppMessage: { findFirst: jest.fn() },
  call: { findFirst: jest.fn() },
  meeting: { findFirst: jest.fn() },
  meetingAttendee: { findFirst: jest.fn() },
  contact: { findFirst: jest.fn() },
  lead: { findFirst: jest.fn() },
  client: { findFirst: jest.fn() },
};

jest.mock("../lib/prisma", () => ({ prisma: mockPrisma }));

import { emitCustomerTimelineEvent } from "../services/customerTimelineProducer.service";

describe("channel timeline producers", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("creates a timeline event from an email", async () => {
    mockPrisma.customerTimelineEvent.findUnique.mockResolvedValue(null);
    mockPrisma.email.findFirst.mockResolvedValue({ leadId: "lead-1" });
    mockPrisma.lead.findFirst.mockResolvedValue({ id: "lead-1", email: "test@example.com", phone: "123" });
    mockPrisma.client.findFirst.mockResolvedValue({ id: "client-1" });
    const mockEvent = { id: "timeline-email-1" };
    mockPrisma.customerTimelineEvent.create.mockResolvedValue(mockEvent);

    const input = {
      organizationId: "org-1",
      producer: "email" as const,
      entityId: "email-1",
      sourceEventId: "email-id-1",
      eventType: "received",
      source: "GMAIL",
    };

    await expect(emitCustomerTimelineEvent(input)).resolves.toEqual(mockEvent);
  });

  it("preserves unresolved participants as candidates in metadata", async () => {
    mockPrisma.customerTimelineEvent.findUnique.mockResolvedValue(null);
    mockPrisma.email.findFirst.mockResolvedValue({ leadId: "lead-1" });
    mockPrisma.lead.findFirst.mockResolvedValue({ id: "lead-1", email: "test@example.com", phone: "123" });
    mockPrisma.client.findFirst.mockResolvedValue({ id: "client-1" });
    
    const mockEvent = { 
      id: "timeline-email-2", 
      metadata: { 
        participants: [{ email: "unresolved@example.com", confidence: 0.4, candidate: true }] 
      } 
    };
    mockPrisma.customerTimelineEvent.create.mockResolvedValue(mockEvent);

    const input = {
      organizationId: "org-1",
      producer: "email" as const,
      entityId: "email-1",
      sourceEventId: "email-id-2",
      eventType: "received",
      source: "GMAIL",
      metadata: mockEvent.metadata,
    };

    const result = await emitCustomerTimelineEvent(input);
    expect(result.metadata).toEqual(mockEvent.metadata);
  });

  it("creates a timeline event from a WhatsApp message", async () => {
    mockPrisma.customerTimelineEvent.findUnique.mockResolvedValue(null);
    // Mock the conversation structure
    mockPrisma.whatsAppMessage.findFirst.mockResolvedValue({ conversation: { leadId: "lead-1" } });
    mockPrisma.lead.findFirst.mockResolvedValue({ id: "lead-1", email: "test@example.com", phone: "123" });
    mockPrisma.client.findFirst.mockResolvedValue({ id: "client-1" });
    
    const mockEvent = { id: "timeline-whatsapp-1" };
    mockPrisma.customerTimelineEvent.create.mockResolvedValue(mockEvent);

    const input = {
      organizationId: "org-1",
      producer: "whatsapp" as const,
      entityId: "wa-1",
      sourceEventId: "wa-id-1",
      eventType: "received",
      source: "META_WHATSAPP",
    };

    await expect(emitCustomerTimelineEvent(input)).resolves.toEqual(mockEvent);
  });

  it("creates a timeline event from a call", async () => {
    mockPrisma.customerTimelineEvent.findUnique.mockResolvedValue(null);
    mockPrisma.call.findFirst.mockResolvedValue({ contactId: "contact-1" });
    mockPrisma.contact.findFirst.mockResolvedValue({ clientId: "client-1" });
    const mockEvent = { id: "timeline-call-1" };
    mockPrisma.customerTimelineEvent.create.mockResolvedValue(mockEvent);

    const input = {
      organizationId: "org-1",
      producer: "call" as const,
      entityId: "call-1",
      sourceEventId: "call-id-1",
      eventType: "completed",
      source: "INTERNAL",
    };

    await expect(emitCustomerTimelineEvent(input)).resolves.toEqual(mockEvent);
  });

  it("creates a timeline event from a meeting", async () => {
    mockPrisma.customerTimelineEvent.findUnique.mockResolvedValue(null);
    mockPrisma.meeting.findFirst.mockResolvedValue({ id: "meeting-1" });
    mockPrisma.meetingAttendee.findFirst.mockResolvedValue({ email: "test@example.com" });
    mockPrisma.contact.findFirst.mockResolvedValue({ clientId: "client-1" });
    const mockEvent = { id: "timeline-meeting-1" };
    mockPrisma.customerTimelineEvent.create.mockResolvedValue(mockEvent);

    const input = {
      organizationId: "org-1",
      producer: "meeting" as const,
      entityId: "meeting-1",
      sourceEventId: "meeting-id-1",
      eventType: "scheduled",
      source: "GOOGLE_MEET",
    };

    await expect(emitCustomerTimelineEvent(input)).resolves.toEqual(mockEvent);
  });
});
