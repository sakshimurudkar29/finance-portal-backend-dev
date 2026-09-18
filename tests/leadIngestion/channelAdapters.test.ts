import {
  channelAdapterRegistry,
  FormsAdapter,
  WebsiteAdapter,
  ChatAdapter,
  CallsAdapter,
  WhatsAppAdapter,
  ReferralsAdapter,
  ImportsAdapter,
} from "../../src/services/lead/adapters";
import { normalizedLeadContractSchema } from "../../src/validators/leadIngestion.validator";
import {
  FormLeadPayloadExample,
  WebsiteLeadPayloadExample,
  ChatLeadPayloadExample,
  CallLeadPayloadExample,
  WhatsAppLeadPayloadExample,
  ReferralLeadPayloadExample,
  ImportLeadPayloadExample,
} from "../../src/contracts/examples/leadIngestionExamples";

describe("Lead Ingestion - Channel Adapters Suite", () => {
  const orgId = "org_test_tenant_100";

  describe("Channel Adapter Registry", () => {
    it("should resolve adapters for all 7 supported channels", () => {
      expect(channelAdapterRegistry.getAdapter("FORMS")).toBeInstanceOf(FormsAdapter);
      expect(channelAdapterRegistry.getAdapter("WEBSITE")).toBeInstanceOf(WebsiteAdapter);
      expect(channelAdapterRegistry.getAdapter("CHAT")).toBeInstanceOf(ChatAdapter);
      expect(channelAdapterRegistry.getAdapter("CALLS")).toBeInstanceOf(CallsAdapter);
      expect(channelAdapterRegistry.getAdapter("WHATSAPP")).toBeInstanceOf(WhatsAppAdapter);
      expect(channelAdapterRegistry.getAdapter("REFERRALS")).toBeInstanceOf(ReferralsAdapter);
      expect(channelAdapterRegistry.getAdapter("IMPORTS")).toBeInstanceOf(ImportsAdapter);
    });

    it("should resolve adapters using source aliases case-insensitively", () => {
      expect(channelAdapterRegistry.getAdapter("facebook_leads")).toBeInstanceOf(FormsAdapter);
      expect(channelAdapterRegistry.getAdapter("google_leads")).toBeInstanceOf(FormsAdapter);
      expect(channelAdapterRegistry.getAdapter("live_chat")).toBeInstanceOf(ChatAdapter);
      expect(channelAdapterRegistry.getAdapter("twilio")).toBeInstanceOf(CallsAdapter);
      expect(channelAdapterRegistry.getAdapter("whatsapp_cloud")).toBeInstanceOf(WhatsAppAdapter);
      expect(channelAdapterRegistry.getAdapter("csv")).toBeInstanceOf(ImportsAdapter);
    });

    it("should throw a 400 badRequest error for unknown channels", () => {
      expect(() => channelAdapterRegistry.getAdapter("UNKNOWN_SOURCE")).toThrow(
        /Unsupported lead ingestion channel/
      );
    });
  });

  describe("1. Forms Adapter", () => {
    const adapter = new FormsAdapter();

    it("should normalize Form payload into canonical contract conforming to schema", async () => {
      const contract = await adapter.normalize(FormLeadPayloadExample, {
        organizationId: orgId,
        eventId: "evt_form_001",
      });

      expect(contract.channel).toBe("FORMS");
      expect(contract.name).toBe("Alexander Hamilton");
      expect(contract.firstName).toBe("Alexander");
      expect(contract.lastName).toBe("Hamilton");
      expect(contract.normalizedEmail).toBe("alexander.hamilton@treasury-corp.com");
      expect(contract.normalizedPhone).toBe("+12125550199");
      expect(contract.company).toBe("Treasury Corp");
      expect(contract.budget).toBe(45000);
      expect(contract.consent?.consentGiven).toBe(true);
      expect(contract.tags).toContain("Form-Inbound");
      expect(contract.identityKeys.dedupeKey).toBeDefined();

      // Ensure strict schema conformity
      expect(() => normalizedLeadContractSchema.parse(contract)).not.toThrow();
    });
  });

  describe("2. Website Adapter", () => {
    const adapter = new WebsiteAdapter();

    it("should normalize Website visitor payload into canonical contract", async () => {
      const contract = await adapter.normalize(WebsiteLeadPayloadExample, {
        organizationId: orgId,
        eventId: "evt_web_002",
      });

      expect(contract.channel).toBe("WEBSITE");
      expect(contract.name).toBe("Sarah Connor");
      expect(contract.normalizedEmail).toBe("s.connor@cyberdyne-defense.com");
      expect(contract.normalizedPhone).toBe("+13105550144");
      expect(contract.company).toBe("Cyberdyne Systems");
      expect(contract.budget).toBe(75000);
      expect(contract.sourceMetadata.pageUrl).toBe("https://zyoris.com/pricing/enterprise");
      expect(contract.sourceMetadata.visitorId).toBe("vis_9918237192");
      expect(contract.tags).toContain("Website-Inbound");

      expect(() => normalizedLeadContractSchema.parse(contract)).not.toThrow();
    });
  });

  describe("3. Chat Adapter", () => {
    const adapter = new ChatAdapter();

    it("should normalize Chat session payload into canonical contract", async () => {
      const contract = await adapter.normalize(ChatLeadPayloadExample, {
        organizationId: orgId,
        eventId: "evt_chat_003",
      });

      expect(contract.channel).toBe("CHAT");
      expect(contract.name).toBe("Elena Rostova");
      expect(contract.normalizedEmail).toBe("elena.rostova@stellartech.io");
      expect(contract.normalizedPhone).toBe("+442079460912");
      expect(contract.company).toBe("Stellar Technologies Ltd");
      expect(contract.budget).toBe(24000);
      expect(contract.note).toContain("Qualified as Sales-Ready");
      expect(contract.tags).toContain("Chat-Inbound");

      expect(() => normalizedLeadContractSchema.parse(contract)).not.toThrow();
    });
  });

  describe("4. Calls Adapter", () => {
    const adapter = new CallsAdapter();

    it("should normalize Telephony Call payload into canonical contract", async () => {
      const contract = await adapter.normalize(CallLeadPayloadExample, {
        organizationId: orgId,
        eventId: "evt_call_004",
      });

      expect(contract.channel).toBe("CALLS");
      expect(contract.name).toBe("Marcus Vance");
      expect(contract.normalizedPhone).toBe("+14155550188");
      expect(contract.company).toBe("Pacific Ventures");
      expect(contract.budget).toBe(35000);
      expect(contract.note).toContain("Outcome: CONNECTED");
      expect(contract.sourceMetadata.recordingUrl).toBe(
        "https://recordings.zyoris.com/v1/CA_9872149817294812.mp3"
      );
      expect(contract.tags).toContain("Inbound-Call");

      expect(() => normalizedLeadContractSchema.parse(contract)).not.toThrow();
    });
  });

  describe("5. WhatsApp Adapter", () => {
    const adapter = new WhatsAppAdapter();

    it("should normalize WhatsApp message and AI extraction into canonical contract", async () => {
      const contract = await adapter.normalize(WhatsAppLeadPayloadExample, {
        organizationId: orgId,
        eventId: "evt_wa_005",
      });

      expect(contract.channel).toBe("WHATSAPP");
      expect(contract.name).toBe("Priya Sharma");
      expect(contract.normalizedPhone).toBe("+15550199999");
      expect(contract.city).toBe("Mumbai");
      expect(contract.budget).toBe(15000);
      expect(contract.product).toBe("Zyoris Real Estate CRM");
      expect(contract.sourceMetadata.metaPhoneNumberId).toBe("10982390812903");
      expect(contract.sourceMetadata.aiConfidence).toBe(0.92);
      expect(contract.tags).toContain("WhatsApp-Inbound");

      expect(() => normalizedLeadContractSchema.parse(contract)).not.toThrow();
    });
  });

  describe("6. Referrals Adapter", () => {
    const adapter = new ReferralsAdapter();

    it("should normalize Referral payload into canonical contract", async () => {
      const contract = await adapter.normalize(ReferralLeadPayloadExample, {
        organizationId: orgId,
        eventId: "evt_ref_006",
      });

      expect(contract.channel).toBe("REFERRALS");
      expect(contract.name).toBe("Claire Beauchamp");
      expect(contract.normalizedEmail).toBe("claire@highland-logistics.org");
      expect(contract.normalizedPhone).toBe("+441314960833");
      expect(contract.company).toBe("Highland Logistics");
      expect(contract.budget).toBe(60000);
      expect(contract.note).toContain("Referred by: David Miller");
      expect(contract.sourceMetadata.referralCode).toBe("REF-VIP-9002");
      expect(contract.tags).toContain("Referral");

      expect(() => normalizedLeadContractSchema.parse(contract)).not.toThrow();
    });
  });

  describe("7. Imports Adapter", () => {
    const adapter = new ImportsAdapter();

    it("should normalize CSV Import row payload into canonical contract", async () => {
      const contract = await adapter.normalize(ImportLeadPayloadExample, {
        organizationId: orgId,
        eventId: "evt_imp_007",
      });

      expect(contract.channel).toBe("IMPORTS");
      expect(contract.name).toBe("Jonathan Archer");
      expect(contract.firstName).toBe("Jonathan");
      expect(contract.lastName).toBe("Archer");
      expect(contract.normalizedEmail).toBe("j.archer@starfleet-aerospace.com");
      expect(contract.normalizedPhone).toBe("+16505550177");
      expect(contract.company).toBe("Starfleet Aerospace");
      expect(contract.budget).toBe(120000);
      expect(contract.sourceMetadata.importBatchId).toBe("batch_imp_2026_09_001");
      expect(contract.sourceMetadata.rowIndex).toBe(14);
      expect(contract.tags).toContain("CSV-Import");

      expect(() => normalizedLeadContractSchema.parse(contract)).not.toThrow();
    });
  });
});
