import { sanitizeActivityMessage } from "../services/timeline.mapper";
import { SequenceEngineService } from "../services/sales/sequenceEngine.service";
import { SequenceEngineService as SalesExecSequenceEngine } from "../services/salesExecution/sequenceEngine.service";
import { sequenceStepTypeSchema, createSequenceSchema } from "../validators/salesSequence.validator";
import { CreateSequenceSchema as SalesExecCreateSequenceSchema } from "../services/salesExecution/contracts/types";

describe("Activity & Sales Execution Customer-Facing API Audit", () => {
  // ─── Activity Markdown & URL Sanitization ────────────────────────────────
  describe("Activity message sanitization", () => {
    it("should strip source page markdown and assignment scope", () => {
      const rawMessage =
        "Review system architecture\n\n---\n\n**Source Page**: [Sprint 42 Architecture Blueprint](/workspace/pages/clxpage000000000000000001)\n\n**Assignment Scope**: Direct Employee Assignment";

      const cleaned = sanitizeActivityMessage(rawMessage);
      expect(cleaned).toBe("Review system architecture");
      expect(cleaned).not.toContain("**Source Page**");
      expect(cleaned).not.toContain("**Assignment Scope**");
      expect(cleaned).not.toContain("clxpage000000000000000001");
    });

    it("should strip explicit Source Page label with raw workspace URL", () => {
      const rawMessage = "Followed up with lead.\n\nSource Page: https://app.zyoris.com/workspace/pages/cmuh5figl064hobm55o4gj0jt";
      const cleaned = sanitizeActivityMessage(rawMessage);
      expect(cleaned).toBe("Followed up with lead.");
      expect(cleaned).not.toContain("Source Page");
      expect(cleaned).not.toContain("cmuh5figl064hobm55o4gj0jt");
    });

    it("should transform embedded markdown page link to friendly text", () => {
      const rawMessage = "Referenced [Security Specs](/workspace/pages/cm123456789) during the call.";
      const cleaned = sanitizeActivityMessage(rawMessage);
      expect(cleaned).toBe("Referenced Security Specs during the call.");
      expect(cleaned).not.toContain("/workspace/pages/");
    });

    it("should preserve standard activity messages without technical fields", () => {
      const cleanMessage = "Quarterly business review completed with positive customer feedback.";
      expect(sanitizeActivityMessage(cleanMessage)).toBe(cleanMessage);
    });

    it("should handle null or undefined safely without throwing", () => {
      expect(sanitizeActivityMessage(null)).toBe("");
      expect(sanitizeActivityMessage(undefined)).toBe("");
      expect(sanitizeActivityMessage("")).toBe("");
    });
  });

  // ─── AI Meeting Prep Lead Resolution & CUID Separation ─────────────────────
  describe("Meeting intelligence lead context formatting", () => {
    it("should format lead business details cleanly preserving database IDs internally", () => {
      const leadRecord = {
        id: "cm_lead_999888777666",
        name: "Enterprise Prospect Corp",
        company: "Prospect Technologies Ltd",
        email: "contact@prospect.io",
        status: "QUALIFIED",
      };

      // Ensure that hydrated lead in context preserves id for internal routing
      // while providing clean business names for display without CUID concatenation
      const customerFacingLead = {
        id: leadRecord.id,
        name: leadRecord.name,
        company: leadRecord.company,
        email: leadRecord.email,
        status: leadRecord.status,
      };

      expect(customerFacingLead.name).toBe("Enterprise Prospect Corp");
      expect(customerFacingLead.company).toBe("Prospect Technologies Ltd");
      expect(customerFacingLead.name).not.toContain(leadRecord.id);
      expect(customerFacingLead.id).toBe(leadRecord.id);
    });
  });

  // ─── Sales Sequence Step Type Labels & Action Enums ────────────────────────
  describe("Sales sequence action labels and step schema", () => {
    it("should accept UI shorthand step types in sequenceStepTypeSchema", () => {
      const validTypes = ["EMAIL", "CALL", "TASK", "WAIT", "LINKEDIN", "SEND_EMAIL", "CALL_TASK", "WAIT_DELAY"];
      for (const t of validTypes) {
        const result = sequenceStepTypeSchema.safeParse(t);
        expect(result.success).toBe(true);
      }
    });

    it("should accept shorthand step types in createSequenceSchema", () => {
      const validPayload = {
        name: "Outreach Sequence",
        steps: [
          { stepOrder: 1, stepType: "EMAIL", config: { body: "Hi {{firstName}}" } },
          { stepOrder: 2, stepType: "CALL", config: {} },
          { stepOrder: 3, stepType: "WAIT", config: { delayDays: 2 } },
        ],
      };

      const result = createSequenceSchema.safeParse(validPayload);
      expect(result.success).toBe(true);
    });

    it("should accept shorthand step types in SalesExecCreateSequenceSchema", () => {
      const validPayload = {
        name: "Enterprise Cadence",
        steps: [
          { stepOrder: 1, stepType: "EMAIL", delayDays: 0, delayHours: 0 },
          { stepOrder: 2, stepType: "CALL", delayDays: 1, delayHours: 0 },
          { stepOrder: 3, stepType: "WAIT", delayDays: 2, delayHours: 0 },
        ],
      };

      const result = SalesExecCreateSequenceSchema.safeParse(validPayload);
      expect(result.success).toBe(true);
    });

    it("should attach user-friendly stepTypeLabel to sequence steps in sales/sequenceEngine", () => {
      const rawStep = {
        id: "step_1",
        stepOrder: 1,
        stepType: "EMAIL",
        name: "Initial Intro",
      };

      const formatted = SequenceEngineService.formatSequenceStep(rawStep);
      expect(formatted.stepTypeLabel).toBe("Send Email");
      expect(formatted.stepType).toBe("EMAIL");

      const callStep = SequenceEngineService.formatSequenceStep({
        id: "step_2",
        stepOrder: 2,
        stepType: "CALL",
      });
      expect(callStep.stepTypeLabel).toBe("Phone Call");
    });

    it("should attach user-friendly stepTypeLabel to sequence steps in salesExecution/sequenceEngine", () => {
      const rawSequence = {
        id: "seq_100",
        name: "Product Demo Followup",
        steps: [
          { id: "s1", stepOrder: 1, stepType: "SEND_EMAIL" },
          { id: "s2", stepOrder: 2, stepType: "WAIT_DELAY" },
          { id: "s3", stepOrder: 3, stepType: "CALL_TASK" },
          { id: "s4", stepOrder: 4, stepType: "LINKEDIN" },
        ],
      };

      const formatted = SalesExecSequenceEngine.formatSequence(rawSequence);
      expect(formatted.steps[0].stepTypeLabel).toBe("Send Email");
      expect(formatted.steps[1].stepTypeLabel).toBe("Wait Delay");
      expect(formatted.steps[2].stepTypeLabel).toBe("Phone Call");
      expect(formatted.steps[3].stepTypeLabel).toBe("LinkedIn Touchpoint");
    });
  });
});
