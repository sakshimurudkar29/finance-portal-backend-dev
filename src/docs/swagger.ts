import swaggerJSDoc from "swagger-jsdoc";
import { config } from "../shared/config";

const swaggerDefinition = {
  openapi: "3.0.3",
  info: {
    title: "Zyoris Backend API",
    version: "1.0.0",
    description: "API documentation for Zyoris backend routes",
  },
  servers: [
    {
      url: process.env.PUBLIC_API_URL ?? "https://zyoris.onrender.com",
      description: "Production server",
    },
    {
      url: `http://localhost:${config.port}`,
      description: "Local development server",
    },
  ],
  components: {
    securitySchemes: {
      bearerAuth: {
        type: "http",
        scheme: "bearer",
        bearerFormat: "JWT",
      },
    },
    schemas: {
      SuccessResponse: {
        type: "object",
        properties: {
          success: { type: "boolean", example: true },
          message: { type: "string", example: "Operation completed successfully" },
          data: { type: "object" },
        },
      },
      ErrorResponse: {
        type: "object",
        properties: {
          success: { type: "boolean", example: false },
          error: { type: "string", example: "VALIDATION_ERROR" },
          message: { type: "string", example: "Request validation failed. Please check the fields below." },
          requestId: { type: "string", example: "req_cmabc123" },
          details: {
            type: "array",
            items: {
              $ref: "#/components/schemas/ValidationError",
            },
          },
        },
      },
      ValidationError: {
        type: "object",
        properties: {
          field: { type: "string", example: "baseUrl" },
          message: { type: "string", example: "Invalid URL. Must be a valid HTTP or HTTPS URL." },
          code: { type: "string", example: "custom" },
        },
      },
      Integration: {
        type: "object",
        properties: {
          id: { type: "string", example: "int_cm123" },
          provider: {
            type: "string",
            enum: [
              "HUBSPOT",
              "SALESFORCE",
              "ZOHO",
              "SHOPIFY",
              "STRIPE",
              "RAZORPAY",
              "GOOGLE_WORKSPACE",
              "META_WHATSAPP",
              "SLACK",
              "CUSTOM_WEBHOOK",
              "CUSTOM_API",
            ],
            example: "HUBSPOT",
          },
          name: { type: "string", example: "HubSpot CRM Integration" },
          category: { type: "string", example: "CRM" },
          status: {
            type: "string",
            enum: ["ACTIVE", "INACTIVE", "PENDING_AUTH", "ERROR", "PAUSED", "DISCONNECTED"],
            example: "ACTIVE",
          },
          isEnabled: { type: "boolean", example: true },
          lastSyncedAt: { type: "string", format: "date-time", nullable: true },
          createdAt: { type: "string", format: "date-time" },
          updatedAt: { type: "string", format: "date-time" },
        },
      },
      IntegrationConnector: {
        type: "object",
        properties: {
          provider: { type: "string", example: "STRIPE" },
          name: { type: "string", example: "Stripe" },
          description: { type: "string", example: "Accept online payments" },
          category: { type: "string", example: "FINANCE" },
          authType: { type: "string", enum: ["OAUTH2", "API_KEY", "BEARER_TOKEN", "BASIC_AUTH", "WEBHOOK_SECRET", "CUSTOM"], example: "API_KEY" },
          logo: { type: "string", example: "/integrations/stripe.svg" },
          available: { type: "boolean", example: true },
          permissions: {
            type: "object",
            properties: {
              canConnect: { type: "boolean" },
              canConfigure: { type: "boolean" },
              canDisconnect: { type: "boolean" },
            },
          },
        },
      },
      DiscoveredField: {
        type: "object",
        properties: {
          path: { type: "string", example: "customer.email" },
          label: { type: "string", example: "Email" },
          type: { type: "string", example: "string" },
          nullable: { type: "boolean", example: false },
          required: { type: "boolean", example: true },
          sampleValue: { nullable: true, example: "customer@example.com" },
          nestedPath: { type: "string", example: "customer.email" },
        },
      },
      LeadSignalRequest: {
        type: "object",
        required: ["leadId", "source", "eventType", "occurredAt", "payload"],
        properties: {
          leadId: { type: "string", example: "lead_123" },
          source: { type: "string", enum: ["LEAD", "ACTIVITY", "EMAIL", "MEETING", "WEBHOOK", "TIMELINE"] },
          eventType: { type: "string", enum: ["LEAD.CREATED", "LEAD.UPDATED", "LEAD.STATUS_CHANGED", "LEAD.ASSIGNED", "ACTIVITY.CREATED", "EMAIL.SENT", "EMAIL.RECEIVED", "EMAIL.OPENED", "EMAIL.CLICKED", "EMAIL.BOUNCED", "MEETING.SCHEDULED", "MEETING.UPDATED", "MEETING.COMPLETED", "MEETING.CANCELLED", "WEBHOOK.RECEIVED", "WEBHOOK.PROCESSED", "WEBHOOK.FAILED", "TIMELINE.ENTRY_CREATED"] },
          occurredAt: { type: "string", format: "date-time" },
          idempotencyKey: { type: "string", description: "Use the Idempotency-Key header where possible." },
          payload: { type: "object", additionalProperties: true, description: "Source-native JSON payload." },
        },
      },
      LeadSignalResponse: {
        type: "object",
        required: ["success", "data"],
        properties: { success: { type: "boolean", example: true }, data: { type: "object", properties: { id: { type: "string" }, idempotencyKey: { type: "string" }, source: { type: "string" }, eventType: { type: "string" }, occurredAt: { type: "string", format: "date-time" } } } },
      },
      LeadSignalEvent: {
        type: "object",
        description: "Durable outbox event emitted after an activity is persisted. Workers consume `lead.signal.created` asynchronously.",
        required: ["eventType", "idempotencyKey", "status", "attempts"],
        properties: {
          eventType: { type: "string", example: "lead.signal.created" },
          idempotencyKey: { type: "string", description: "SHA-256 hash of orgId, leadId, eventType, occurredAt, and sourceId." },
          status: { type: "string", enum: ["PENDING", "PROCESSING", "PROCESSED", "DEAD_LETTER"] },
          attempts: { type: "integer", minimum: 0, maximum: 3 },
        },
      },
      FitScore: {
        type: "object",
        properties: {
          score: { type: "number", minimum: 0, maximum: 100 },
          factors: { type: "array", items: { type: "object", properties: { factor: { type: "string", enum: ["industry", "size", "location", "title", "budget"] }, contribution: { type: "number" }, maxContribution: { type: "number" }, explanation: { type: "string" } } } },
        },
      },
      EngagementScore: {
        type: "object",
        description: "Σ activityWeight × e^(−λ × daysSince), with λ selected from the organization's cadence configuration.",
        properties: { score: { type: "number", minimum: 0 }, lambda: { type: "number", minimum: 0 }, contributions: { type: "array", items: { type: "object" } } },
      },
      IntentScore: {
        type: "object",
        description: "Blends page views, pricing checks, and demo requests with qualified AI intent evidence.",
        properties: { score: { type: "number", minimum: 0, maximum: 100 }, deterministicScore: { type: "number" }, aiContribution: { type: "number" }, acceptedAiEvidence: { type: "array", items: { type: "object" } }, reasons: { type: "array", items: { type: "string" } } },
      },
      MomentumScore: {
        type: "object",
        description: "Latest 7-day velocity against prior 7 days; Rising > +0.15, Falling < -0.15, otherwise Stable.",
        properties: { trend: { type: "string", enum: ["Rising", "Falling", "Stable"] }, velocity: { type: "number" }, change: { type: "number" }, recentSignals: { type: "integer" }, priorSignals: { type: "integer" } },
      },
      RiskScore: {
        type: "object",
        description: "Inactivity, negative sentiment, missed follow-ups, and qualifying AI risk evidence.",
        properties: { score: { type: "number", minimum: 0, maximum: 100 }, level: { type: "string", enum: ["LOW", "MEDIUM", "HIGH", "CRITICAL"] }, reasons: { type: "array", items: { type: "string" } }, deterministicScore: { type: "number" }, aiContribution: { type: "number" } },
      },
      LeadIntelligenceResponse: {
        type: "object",
        required: ["leadId", "organizationId", "score", "dimensions", "nextBestActions"],
        properties: {
          leadId: { type: "string" }, organizationId: { type: "string" },
          score: { type: "object", required: ["total", "configVersion", "generatedAt"], properties: { total: { type: "number" }, max: { type: "number", nullable: true }, configVersion: { type: "integer", minimum: 1 }, generatedAt: { type: "string", format: "date-time" } } },
          dimensions: { type: "array", items: { type: "object", required: ["key", "label", "score", "evidence"], properties: { key: { type: "string" }, label: { type: "string" }, score: { type: "number" }, maxScore: { type: "number", nullable: true }, evidence: { type: "array", items: { type: "object", properties: { factorKey: { type: "string" }, contribution: { type: "number" }, evidence: { type: "object", additionalProperties: true } } } } } } },
          nextBestActions: { type: "array", items: { type: "object", required: ["action", "rationale", "priority"], properties: { action: { type: "string" }, rationale: { type: "string" }, priority: { type: "integer" }, metadata: { type: "object", additionalProperties: true } } } },
        },
      },
      OrgScoringConfig: {
        type: "object",
        required: ["id", "organizationId", "version", "isActive", "sourceWeights", "statusWeights", "dimensions"],
        properties: { id: { type: "string" }, organizationId: { type: "string" }, version: { type: "integer", minimum: 1 }, isActive: { type: "boolean" }, sourceWeights: { type: "object", additionalProperties: { type: "integer" } }, statusWeights: { type: "object", additionalProperties: { type: "integer" } }, icpCriteria: { type: "object" }, engagementWeights: { type: "object", additionalProperties: { type: "number" } }, cadenceLambdas: { type: "object", additionalProperties: { type: "number", minimum: 0 } }, cadenceThresholds: { type: "object", additionalProperties: { type: "number", minimum: 1 } }, riskRules: { type: "object" }, aiConfidenceThreshold: { type: "number", minimum: 0, maximum: 1 }, dimensions: { type: "array", items: { type: "object", properties: { key: { type: "string" }, label: { type: "string" }, description: { type: "string", nullable: true }, weight: { type: "number" } } } } },
      },
      PaginationMeta: {
        type: "object",
        properties: {
          page: { type: "integer", minimum: 1 },
          limit: { type: "integer", minimum: 1 },
          total: { type: "integer", minimum: 0 },
          totalPages: { type: "integer", minimum: 0 },
          hasNext: { type: "boolean" },
          hasPrev: { type: "boolean" },
        },
      },
      Note: {
        type: "object",
        required: ["id", "title", "content", "isPinned", "createdAt", "updatedAt"],
        properties: {
          id: { type: "string", example: "cmabc123" },
          title: { type: "string", example: "Call follow-up" },
          content: { type: "string", example: "Send the proposal before Friday." },
          color: { type: "string", nullable: true, example: "yellow" },
          isPinned: { type: "boolean", example: false },
          createdAt: { type: "string", format: "date-time" },
          updatedAt: { type: "string", format: "date-time" },
        },
      },
      UserSetting: {
        type: "object",
        required: ["key", "value", "createdAt", "updatedAt"],
        properties: {
          key: { type: "string", example: "calendar.defaultView" },
          value: { nullable: true, example: "month", description: "Any valid JSON value." },
          createdAt: { type: "string", format: "date-time" },
          updatedAt: { type: "string", format: "date-time" },
        },
      },
      EmailTemplate: {
        type: "object",
        required: ["id", "organizationId", "name", "subject", "body", "createdAt", "updatedAt"],
        properties: {
          id: { type: "string", example: "tmpl123" },
          organizationId: { type: "string", example: "org123" },
          name: { type: "string", example: "Welcome email" },
          subject: { type: "string", example: "Welcome to Zyoris" },
          body: { type: "string", example: "Hello {{name}}, welcome to Zyoris." },
          createdAt: { type: "string", format: "date-time" },
          updatedAt: { type: "string", format: "date-time" },
        },
      },
      MyCompanyCreateRequest: {
        type: "object",
        required: ["isGstRegistered", "companyName", "businessType", "address", "contact", "tax", "bank"],
        properties: {
          isGstRegistered: { type: "boolean", example: true },
          companyName: { type: "string", example: "Acme Pvt Ltd" },
          legalName: { type: "string", nullable: true, example: "Acme Technologies Private Limited" },
          businessType: { type: "string", example: "Private Limited Company" },
          incorporationDate: { type: "string", format: "date", nullable: true },
          address: { $ref: "#/components/schemas/MyCompanyAddress" },
          contact: { $ref: "#/components/schemas/MyCompanyContact" },
          tax: { $ref: "#/components/schemas/MyCompanyTax" },
          bank: { $ref: "#/components/schemas/MyCompanyBank" },
        },
      },
      MyCompanyUpdateRequest: {
        type: "object",
        description: "All properties are optional. Nested objects may contain only fields to change.",
        properties: {
          isGstRegistered: { type: "boolean" }, companyName: { type: "string" }, legalName: { type: "string", nullable: true },
          businessType: { type: "string", nullable: true }, incorporationDate: { type: "string", format: "date", nullable: true },
          address: { $ref: "#/components/schemas/MyCompanyAddress" }, contact: { $ref: "#/components/schemas/MyCompanyContact" },
          tax: { $ref: "#/components/schemas/MyCompanyTax" }, bank: { $ref: "#/components/schemas/MyCompanyBank" },
        },
      },
      MyCompanyAddress: {
        type: "object",
        properties: { line1: { type: "string" }, line2: { type: "string", nullable: true }, city: { type: "string" }, state: { type: "string" }, pincode: { type: "string" }, country: { type: "string" } },
      },
      MyCompanyContact: { type: "object", properties: { phone: { type: "string" }, email: { type: "string", format: "email" }, website: { type: "string", format: "uri", nullable: true } } },
      MyCompanyTax: { type: "object", properties: { gstNumber: { type: "string", nullable: true }, panNumber: { type: "string", nullable: true }, cinNumber: { type: "string", nullable: true } } },
      MyCompanyBank: { type: "object", properties: { bankName: { type: "string" }, accountHolderName: { type: "string" }, accountNumber: { type: "string" }, ifscCode: { type: "string" } } },
      MyCompanyProfile: {
        allOf: [
          { $ref: "#/components/schemas/MyCompanyCreateRequest" },
          { type: "object", required: ["id", "createdAt", "updatedAt"], properties: { id: { type: "string" }, createdAt: { type: "string", format: "date-time" }, updatedAt: { type: "string", format: "date-time" } } },
        ],
      },
    },
  },
  tags: [
    { name: "Health", description: "Service health endpoints" },
    { name: "Auth", description: "Authentication and session management" },
    { name: "Organizations", description: "Organization management" },
    { name: "My Company", description: "Current workspace business profile" },
    { name: "Roles", description: "Role listing and pagination" },
    { name: "Ingestion", description: "Data ingestion and upload" },
    { name: "Analytics", description: "Analytics and forecasting" },
    { name: "Recommendations", description: "Strategic recommendations" },
    { name: "Dashboard", description: "Role-specific dashboard APIs" },
    { name: "Leads", description: "Lead management and workflow" },
    { name: "Lead Intelligence", description: "Canonical CRM signals, score snapshots, and next-best actions" },
    { name: "Chat", description: "Chat sessions and messaging" },
{ name: "Contact", description: "Contact management" },
    { name: "HR", description: "Human Resource management",},
    { name: "Reminders", description: "Smart reminder and notification management" },
    { name: "Lead Follow-ups", description: "Lead follow-up timeline and tracking" },
    { name: "Email", description: "Email sending, thread management, and AI assistance" },
    { name: "Tasks", description: "Task and calendar task management" },
    { name: "Notes", description: "Personal notes management" },
    { name: "Settings", description: "Per-user application preferences" },
    { name: "Templates", description: "Email template management" },
    { name: "AI Extraction", description: "Ad-hoc and lead-scoped AI risk/timeline extraction (B-12 Risk Engine)" },
  ],
};

export const openApiSpec = swaggerJSDoc({
  swaggerDefinition,
  apis: ["src/app.ts", "src/routes/*.ts", "src/routes/**/*.ts"],
});
