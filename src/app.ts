import "dotenv/config";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import cron from "node-cron";
import path from "path";
import fs from "fs";
import swaggerUi from "swagger-ui-express";
import "./shared/redis";
import { contactRouter } from "./routes/contact";
import { customerGraphRouter } from "./routes/customerGraph";
import { customerRelationshipsRouter } from "./routes/customerRelationships";
import { invoiceRouter } from "./routes/finance/invoice";
import { paymentRouter } from "./routes/payment";
import { runPaymentRecoveryJob } from "./services/payment/paymentRecovery.service";
import { expenseRouter } from "./routes/finance/expense";
import { ledgerRouter as financeLedgerRouter } from "./routes/finance/ledger";
import { crmRouter } from "./routes/crm";
import { knowledgeBaseRouter } from "./routes/knowledgeBase";
import { clientPortalRouter } from "./routes/clientPortal";
import { requireAuth, requireOrganization, requireRole, } from "./middleware/auth";
import { requirePermission } from "./middleware/permission";
import { authRouter } from "./routes/auth";
import { ingestionRouter } from "./routes/ingestion";
import { analyticsRouter } from "./routes/analytics";
import { recommendationRouter } from "./routes/recommendations";
import { dashboardRouter } from "./routes/dashboard";
import { rolesRouter } from "./routes/roles";
import { auditMiddleware } from "./middleware/audit";
import { errorHandler } from "./middleware/errorHandler";
import { requestIdMiddleware } from "./middleware/requestId";
import { apiRateLimiter } from "./middleware/rateLimit";
import { chatRouter } from "./routes/chat";
import { organizationsRouter } from "./routes/organizations";
import { shiftRouter } from "./routes/hr/shift";
import { leadsRouter } from "./routes/lead";
import { uploadsRouter } from "./routes/uploads";
import { config } from "./shared/config";
import { httpLogger, logger } from "./shared/logger";
import { prisma } from "./lib/prisma";
import { openApiSpec } from "./docs/swagger";
import { employeeRouter } from "./routes/hr/employee";
import { taskRouter } from "./routes/task";
import { workspaceRouter } from "./routes/workspace";
import { emailRouter } from "./routes/email";
import { payslipRouter } from "./routes/hr/payslip";
import { reportingRouter } from "./routes/finance/reporting";
import { companyRouter } from "./routes/company";
import { myCompanyRouter } from "./routes/my-company";
import { leaveRouter } from "./routes/hr/leave";
import { dealRouter } from "./routes/deals";
import { dealHealthRouter } from "./routes/dealHealth";
import { dealWinProbabilityRouter } from "./routes/dealWinProbability";
import { dealForecastRouter } from "./routes/dealForecast";
import { managerInspectionRouter } from "./routes/managerInspection";
import { reportsRouter } from "./routes/reports";
import activityRouter from "./routes/activity";
import { hrStatsRouter } from "./routes/hr/stats";
import { attendanceRouter } from "./routes/hr/attendance";
import { whatsappRouter } from "./routes/whatsapp";
import { whatsappTemplateRouter } from "./routes/whatsappTemplate";
import { campaignTemplateRouter } from "./routes/campaignTemplate";
import { callRouter } from "./routes/call";
import { campaignRouter } from "./routes/marketing/campaign";
import { meetingRouter } from "./routes/meeting";
import { salesActivityRouter } from "./routes/salesActivity";
import { salesMeetingRouter } from "./routes/salesMeeting";
import { salesProposalRouter } from "./routes/salesProposal";
import { salesOutreachRouter } from "./routes/salesOutreach";
import { salesSequenceRouter } from "./routes/salesSequence";
import { communicationRouter } from "./routes/communication";
import messagesRouter from "./routes/messages";
import { projectRouter } from "./routes/project";
import { attachmentRouter } from "./routes/attachment";
import { exportRouter } from "./routes/export";
import { pipelineRouter } from "./routes/pipeline";
import { documentRouter } from "./routes/document";
import { automationRouter } from "./routes/automation";
import { insightsRouter } from "./routes/insights";
import { aiInfrastructureRouter } from "./routes/aiInfrastructure";
import { aiExtractionRouter } from "./routes/aiExtraction";
import { customer360AiRouter } from "./routes/ai/customer360Ai";
import aiProposalsRouter from "./routes/ai/proposals.routes";
import agentsRouter from "./routes/ai/agents.routes";
import toolsRouter from "./routes/ai/tools.routes";
import approvalsRouter from "./routes/ai/approvals.routes";
import ledgerRouter from "./routes/ai/ledger.routes";
import memoryRouter from "./routes/ai/memory.routes";
import { ollamaRouter } from "./routes/ollama";
import { notificationRouter } from "./routes/notification";
import { notificationPreferenceRouter } from "./routes/notificationPreference";
import { notificationRuleRouter } from "./routes/notificationRule";
import { reminderRouter } from "./routes/reminder";
import { noteRouter } from "./routes/note";
import { settingRouter } from "./routes/setting";
import { templateRouter } from "./routes/template";
import { rbacHealthRouter } from "./routes/rbacHealth";
import { rbacRouter } from "./routes/rbac";
import { roleRouter } from "./routes/role";
import { userRoleRouter } from "./routes/userRole";
import { frontendPermissionRouter } from "./routes/frontendPermission";
import { auditRouter } from "./routes/audit";
import { permissionMatrixRouter } from "./routes/permissionMatrix";
import userRoleAssignmentRouter from "./routes/userRoleAssignment";
import roleHierarchyRouter from "./routes/roleHierarchy";
import rbacMetricsRouter from "./routes/rbacMetrics";
import assignmentRuleRouter from "./routes/assignmentRule";
import { webhookRouter } from "./routes/webhook";
import { webhooksRouter } from "./routes/webhooks";
import { leadIntelligenceRouter } from "./routes/leadIntelligence";
import { integrationRouter } from "./routes/integration.routes";
import customerEventsRouter from "./routes/customerEvents";
import timelineRouter from "./routes/timeline/timeline.routes";
import { processLeadSignalEvents } from "./services/intelligenceWorker.service";
import "./services/webhook/webhookModuleRegistry";
import { integrationsRouter } from "./routes/integrations";
import { integrationLogsRouter } from "./routes/integrationLogs";
import { schemaMappingRouter } from "./routes/schemaMapping";
import { transformationRouter } from "./routes/transformation";
import { syncExecutionRouter } from "./routes/syncExecution";
import { customerRouter } from "./routes/customer";
import { salesExecutionRouter } from "./routes/salesExecution";

const app = express();
const selfOrigins = new Set([
  `http://localhost:${config.port}`,
  `http://127.0.0.1:${config.port}`,
  `https://localhost:${config.port}`,
  `https://127.0.0.1:${config.port}`,
  process.env.PUBLIC_API_URL ?? "https://zyoris.onrender.com"
]);

app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        ...helmet.contentSecurityPolicy.getDefaultDirectives(),
        "img-src": ["'self'", "data:", "https:"],
      },
    },
  })
);
/*app.use("/docs", (_req, res, next) => {
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; connect-src 'self'"
  );
  next();
});
app.use(
  cors({
    origin: (origin, cb) => {
      if (!origin) return cb(null, true);
      if (selfOrigins.has(origin)) return cb(null, true);

      const allowList = config.frontendUrls ?? [];
      if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) {
        return cb(null, true);
      }

      if (allowList.length === 0) return cb(null, true);
      if (allowList.includes(origin)) return cb(null, true);

      return cb(new Error(`CORS blocked for origin: ${origin}`), false);
    },
    credentials: false,
  })
);*/

// FIX: Swagger "Failed to fetch" issue
// Reason: CSP was blocking API calls (connect-src 'self' only)
// Fix: Allowed backend URLs (Render + localhost) in connect-src
// If its an make any difference, we can also add the frontend URLs to connect-src to allow Swagger UI to call the API from the docs page
app.use("/docs", (_req, res, next) => {
  res.setHeader(
    "Content-Security-Policy",
    `
    default-src 'self';
    script-src 'self' 'unsafe-inline';
    style-src 'self' 'unsafe-inline';
    img-src 'self' data: https:;
    connect-src 'self' https://zyoris.onrender.com http://localhost:4000
    `.replace(/\n/g, " ")
  );
  next();
});


const allowedOrigins = Array.from(
  new Set([
    "http://localhost:3000",
    "http://localhost:4000",
    "http://127.0.0.1:3000",
    "http://127.0.0.1:4000",
    "https://localhost:3000",
    "https://localhost:4000",
    "https://127.0.0.1:3000",
    "https://127.0.0.1:4000",
    process.env.PUBLIC_API_URL,
    process.env.PUBLIC_FRONTEND_URL,
    process.env.FRONTEND_URL,
    "https://zyoris.onrender.com",
    ...config.frontendUrls,
  ].filter((value): value is string => Boolean(value)))
);

const normalizedAllowedOrigins = new Set(
  allowedOrigins.map((origin) => origin.replace(/\/$/, ""))
);

app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin) return callback(null, true); // allow Postman

      const normalizedOrigin = origin.replace(/\/$/, "");
      if (normalizedAllowedOrigins.has(normalizedOrigin)) {
        return callback(null, true);
      }

      logger.warn({ origin }, "CORS blocked");
      return callback(new Error(`CORS blocked: ${origin}`));
    },
    credentials: true,
  })
);

app.use(requestIdMiddleware);

// D6: Provider-based webhook ingress — mounted before express.json() so the
// router receives the raw body for HMAC-SHA256 signature verification.
// Route pattern: POST /webhooks/ingress/:provider
app.use("/webhooks/ingress", webhooksRouter);

app.use(
  "/payments/webhook",
  express.raw({
    type: "application/json",
  })
);

app.use(express.json());
app.use(httpLogger);
app.use(auditMiddleware);
app.use(apiRateLimiter);

/**
 * @openapi
 * /docs.json:
 *   get:
 *     tags: [Health]
 *     summary: OpenAPI JSON specification
 *     responses:
 *       200:
 *         description: OpenAPI document
 */
app.get("/docs.json", (_req, res) => {
  res.json(openApiSpec);
});

app.use("/docs", swaggerUi.serve, swaggerUi.setup(openApiSpec));

/**
 * @openapi
 * /health:
 *   get:
 *     tags: [Health]
 *     summary: Health check
 *     responses:
 *       200:
 *         description: Service and database are reachable
 *       503:
 *         description: Database unreachable
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 */
app.get("/health", async (_req, res, next) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.json({
      status: "ok",
      service: "zyoris-backend",
      db: "reachable",
      env: config.env,
    });
  } catch (err) {
    return next(Object.assign(new Error("Database unreachable"), { statusCode: 503 }));
  }
});

/**
 * @openapi
 * /health/live:
 *   get:
 *     tags: [Health]
 *     summary: Liveness probe
 *     responses:
 *       200:
 *         description: Application process is running and responsive
 */
app.get("/health/live", (_req, res) => {
  res.status(200).json({
    status: "ok",
    service: "zyoris-backend",
    uptime: process.uptime(),
    timestamp: new Date().toISOString(),
  });
});

/**
 * @openapi
 * /health/ready:
 *   get:
 *     tags: [Health]
 *     summary: Readiness probe
 *     responses:
 *       200:
 *         description: Application and database are ready to accept traffic
 *       503:
 *         description: Database is not ready
 */
app.get("/health/ready", async (_req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.status(200).json({
      status: "ok",
      service: "zyoris-backend",
      db: "ready",
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    res.status(503).json({
      status: "unhealthy",
      service: "zyoris-backend",
      db: "unreachable",
      timestamp: new Date().toISOString(),
    });
  }
});

app.use("/auth", authRouter);
app.use("/organizations", requireAuth, organizationsRouter);
app.use("/ingestion", requireAuth, requireOrganization, requireRole(["ADMIN", "DEVELOPER"]), ingestionRouter);
app.use("/analytics", requireAuth, requireOrganization, analyticsRouter);
app.use("/recommendations", requireAuth, requireOrganization, recommendationRouter);
app.use(
  "/dashboard",
  requireAuth,
  requireOrganization,
  requirePermission("dashboard.view"),
  dashboardRouter
);
app.use(
  "/api/dashboard",
  requireAuth,
  requireOrganization,
  requirePermission("dashboard.view"),
  dashboardRouter
);
app.use(
  "/api/v1/dashboard",
  requireAuth,
  requireOrganization,
  requirePermission("dashboard.view"),
  dashboardRouter
);
app.use("/roles", rolesRouter);
app.use("/leads", requireAuth, requireOrganization, leadsRouter);
app.use("/api/leads", requireAuth, requireOrganization, leadsRouter);
app.use("/lead-intelligence", requireAuth, requireOrganization, leadIntelligenceRouter);
app.use("/api/lead-intelligence", requireAuth, requireOrganization, leadIntelligenceRouter);
app.use("/assignment-rules", requireAuth, requireOrganization, assignmentRuleRouter);
app.use("/reports", requireAuth, requireOrganization, reportsRouter);
app.use("/hr/shifts", shiftRouter);
app.use("/chat", requireAuth, requireOrganization, chatRouter);
app.use("/uploads", requireAuth, requireOrganization, uploadsRouter);
app.use("/internal/ai/customer360", requireAuth, requireOrganization, customer360AiRouter);
app.use("/internal/ai/crm-update-proposals", requireAuth, requireOrganization, aiProposalsRouter);
const adminRoleMiddleware = requireRole(["ADMIN", "DEVELOPER"]);

app.use("/api/agents", requireAuth, requireOrganization, agentsRouter);
app.use("/api/tools", requireAuth, requireOrganization, adminRoleMiddleware, toolsRouter);
app.use("/api/approvals", requireAuth, requireOrganization, adminRoleMiddleware, approvalsRouter);
app.use("/api/agent-ledger", requireAuth, requireOrganization, adminRoleMiddleware, ledgerRouter);
app.use("/api/agent-memory", requireAuth, requireOrganization, adminRoleMiddleware, memoryRouter);

// app.use("/internal/customer-resolution", requireAuth, requireOrganization, customerResolutionRouter);
app.use("/api/customers", requireAuth, requireOrganization, customerGraphRouter);
app.use("/api/customers", requireAuth, requireOrganization, customerRelationshipsRouter);
app.use("/api/customers", requireAuth, requireOrganization, customerGraphRouter);
app.use("/api/customers", requireAuth, requireOrganization, customerRouter);
app.use("/api/contact", requireAuth, requireOrganization, contactRouter);
app.use("/api/company", requireAuth, requireOrganization, companyRouter);
app.use("/api/my-company", requireAuth, requireOrganization, myCompanyRouter);
app.use("/api/deals", requireAuth, requireOrganization, dealHealthRouter);
app.use("/deals", requireAuth, requireOrganization, dealHealthRouter);
app.use("/api/deals", requireAuth, requireOrganization, dealWinProbabilityRouter);
app.use("/deals", requireAuth, requireOrganization, dealWinProbabilityRouter);
app.use("/api/deals", requireAuth, requireOrganization, dealForecastRouter);
app.use("/deals", requireAuth, requireOrganization, dealForecastRouter);
app.use("/api/deals", requireAuth, requireOrganization, managerInspectionRouter);
app.use("/deals", requireAuth, requireOrganization, managerInspectionRouter);
app.use("/api/deals", requireAuth, requireOrganization, dealRouter);
app.use("/api/sales/activities", requireAuth, requireOrganization, activityRouter);
app.use("/api/activities", requireAuth, requireOrganization, activityRouter);
app.use("/deals", requireAuth, requireOrganization, dealRouter);
app.use("/activities", requireAuth, requireOrganization, activityRouter);
app.use("/crm", requireAuth, requireOrganization, crmRouter);
app.use("/api/crm", requireAuth, requireOrganization, crmRouter);
app.use("/rbac", rbacHealthRouter);
app.use("/rbac", requireAuth, requireOrganization, rbacRouter );
app.use("/roles", requireAuth, requireOrganization, roleRouter);
app.use("/user-roles", requireAuth, requireOrganization, userRoleRouter);
app.use("/frontend", requireAuth, requireOrganization, frontendPermissionRouter);
app.use("/audit", requireAuth, requireOrganization, auditRouter);
app.use("/permission-matrix", requireAuth, requireOrganization, permissionMatrixRouter);
app.use("/user-role-assignment", requireAuth, requireOrganization, userRoleAssignmentRouter);
app.use("/role-overview", requireAuth, requireOrganization, roleHierarchyRouter);
app.use("/rbac-metrics", requireAuth, requireOrganization, rbacMetricsRouter);
app.use("/webhooks", webhookRouter);
app.use("/automation", requireAuth, requireOrganization, automationRouter);
app.use("/insights", requireAuth, requireOrganization, insightsRouter);
app.use("/ai/infrastructure", requireAuth, requireOrganization, aiInfrastructureRouter);
app.use("/ai", requireAuth, requireOrganization, aiExtractionRouter);
app.use("/internal/ai/customer360", requireAuth, requireOrganization, customer360AiRouter);
app.use("/ollama", requireAuth, ollamaRouter);
app.use("/payments", paymentRouter);




app.use(
  "/hr/employees",
  requireAuth,
  requireOrganization,
  employeeRouter
);

app.use(
  "/hr/leaves",
  requireAuth,
  requireOrganization,
  leaveRouter
);

app.use(
  "/hr/stats",
  requireAuth,
  requireOrganization,
  requireRole(["ADMIN", "CEO"]),
  hrStatsRouter
);


app.use(
  "/finance/invoices",
  requireAuth,
  requireOrganization,
  invoiceRouter
);

app.use(
  "/finance/expenses",
  requireAuth,
  requireOrganization,
  expenseRouter
);

app.use(
  "/marketing/campaigns",
  requireAuth,
  campaignRouter
);

app.use(
  "/projects",
  requireAuth,
  requireOrganization,
  projectRouter
);

app.use(
  "/pipelines",
  requireAuth,
  requireOrganization,
  pipelineRouter
);
app.use(
  "/api/pipelines",
  requireAuth,
  requireOrganization,
  pipelineRouter
);

app.use(
  "/attachments",
  requireAuth,
  requireOrganization,
  attachmentRouter
);
app.use(
  "/workspace/attachments",
  requireAuth,
  requireOrganization,
  attachmentRouter
);

app.use(
  "/exports",
  requireAuth,
  requireOrganization,
  exportRouter
);
app.use(
  "/workspace/exports",
  requireAuth,
  requireOrganization,
  exportRouter
);

app.use(
  "/documents",
  requireAuth,
  requireOrganization,
  documentRouter
);

app.use("/finance/reports", requireAuth, requireOrganization, reportingRouter);
app.use(
  "/finance/ledger",
  requireAuth,
  requireOrganization,
  financeLedgerRouter
);

app.use('/tasks', requireAuth, requireOrganization, taskRouter)
app.use('/api/v1/tasks', requireAuth, requireOrganization, taskRouter)
app.use('/api/tasks', requireAuth, requireOrganization, taskRouter)
app.use('/workspace', requireAuth, requireOrganization, workspaceRouter)
app.use('/notes', requireAuth, requireOrganization, noteRouter)
app.use('/settings', requireAuth, requireOrganization, settingRouter)
app.use('/templates', requireAuth, requireOrganization, templateRouter)
app.use('/reminders', requireAuth, requireOrganization, reminderRouter)
// requireAuth is applied per-route inside emailRouter (not globally here) so
// that GET /email/oauth/callback — hit directly by Google's browser redirect,
// with no Authorization header — can stay public.
app.use('/email', emailRouter)
app.use('/hr/attendance', requireAuth, attendanceRouter)
app.use("/hr/payslips", requireAuth, requireOrganization, payslipRouter)
app.use("/whatsapp", whatsappRouter);
// app.use("/api/whatsapp", whatsappRouter);
app.use("/whatsapp/templates", requireAuth, requireOrganization, whatsappTemplateRouter);
// app.use("/api/whatsapp/templates", requireAuth, requireOrganization, whatsappTemplateRouter);
app.use("/campaigns/templates", requireAuth, requireOrganization, campaignTemplateRouter);

app.use("/api/meetings", requireAuth, requireOrganization, meetingRouter);
app.use("/api/sales", salesExecutionRouter);
app.use("/sales", salesExecutionRouter);
app.use("/api/sales/activities", requireAuth, requireOrganization, salesActivityRouter);
app.use("/api/sales/meetings", requireAuth, requireOrganization, salesMeetingRouter);
app.use("/api/sales/proposals", requireAuth, requireOrganization, salesProposalRouter);
app.use("/api/sales/outreach", requireAuth, requireOrganization, salesOutreachRouter);
app.use("/api/sales/sequences", requireAuth, requireOrganization, salesSequenceRouter);
app.use("/api/communications", requireAuth, requireOrganization, communicationRouter);
app.use("/messages", requireAuth, messagesRouter);
app.use("/knowledge-base", requireAuth, requireOrganization, knowledgeBaseRouter);
app.use("/portal", clientPortalRouter);
app.use("/api/notifications", requireAuth, notificationRouter);
app.use("/api/notification-preferences", requireAuth, notificationPreferenceRouter);
app.use("/api/notification-rules", requireAuth, notificationRuleRouter);
app.use("/api/calls", requireAuth, requireOrganization, callRouter);
app.use("/integrations", requireAuth, requireOrganization, integrationsRouter);
app.use("/integrations", requireAuth, requireOrganization, integrationLogsRouter);
app.use("/integrations", requireAuth, requireOrganization, schemaMappingRouter);
app.use("/integrations", requireAuth, requireOrganization, transformationRouter);
app.use("/integrations", requireAuth, requireOrganization, syncExecutionRouter);
app.use("/api/v1/integrations", integrationRouter);
app.use("/api/integrations", integrationRouter);
app.use("/integrations", integrationRouter);
app.use("/integrations", requireAuth, requireOrganization, integrationsRouter);
app.use("/integrations", requireAuth, requireOrganization, integrationLogsRouter);
app.use("/internal/customer-events", requireAuth, requireOrganization, customerEventsRouter);
app.use("/", timelineRouter);

// Unified Workspace MVP
app.use("/workspace", requireAuth, requireOrganization, workspaceRouter);

// Expose CRM AI summary, next-action, and communication-intelligence routes at /api and /
app.use("/api", crmRouter);
app.use("/", crmRouter);

app.use(errorHandler);

import { createServer } from "http";
import { initSocket } from "./lib/socket";
import { registerDomainEventBridge } from "./services/notification/domainEventBridge.service";
import { ensureSchemaReconciled } from "./lib/schemaReconciler";

const httpServer = createServer(app);
initSocket(httpServer);
registerDomainEventBridge();

const port = config.port;

if (process.env.NODE_ENV !== "test") {
  ensureSchemaReconciled()
    .catch((err) => logger.warn({ err }, "Schema reconciliation check failed"))
    .finally(() => {
      httpServer.listen(port, () => {
        logger.info({ port, env: config.env }, "Zyoris backend listening");
      });
    });
}

if (process.env.NODE_ENV !== "test") {
  cron.schedule(`*/${Math.max(1, config.payments.reconciliationIntervalMinutes)} * * * *`, () => {
    runPaymentRecoveryJob()
      .catch((err) => logger.error({ err }, "Payment reconciliation failed"));
  });
}

if (process.env.NODE_ENV !== "test") {
  cron.schedule("0 * * * *", () => {
    import("./services/ingestionService")
      .then(({ simulateIngestionRun }) => simulateIngestionRun())
      .then((result) => logger.info({ result }, "Ingestion job completed"))
      .catch((err) => logger.error({ err }, "Ingestion job failed"));
  });
}

// Smart Reminder & Follow-up Engine - runs every minute to check due reminders
if (process.env.NODE_ENV !== "test") {
  cron.schedule("* * * * *", () => {
    import("./services/reminderEngine.service")
      .then(({ runReminderEngine }) => runReminderEngine())
      .catch((err) => logger.error({ err }, "Reminder engine job failed"));
  });
}

// Durable lead-intelligence outbox consumer. Individual events are claimed
// atomically, retried with backoff, and moved to the DLQ after three attempts.
if (process.env.NODE_ENV !== "test") {
  cron.schedule("* * * * *", () => {
    processLeadSignalEvents()
      .then((count) => count > 0 && logger.info({ count }, "Lead intelligence events processed"))
      .catch((err) => logger.error({ err }, "Lead intelligence worker failed"));
  });
}

// Scheduled email sender - runs every minute to send due ScheduledEmail records
if (process.env.NODE_ENV !== "test") {
  cron.schedule("* * * * *", () => {
    import("./services/scheduledEmailProcessor.service")
      .then(({ processDueScheduledEmails }) => processDueScheduledEmails())
      .catch((err) => logger.error({ err }, "Scheduled email processor job failed"));
  });
}

// Notification delivery worker - runs every minute to process and retry pending deliveries
if (process.env.NODE_ENV !== "test") {
  cron.schedule("* * * * *", () => {
    import("./services/notification/deliveryWorker.service")
      .then(({ processNotificationDeliveries }) => processNotificationDeliveries())
      .catch((err) => logger.error({ err }, "Notification delivery worker job failed"));
  });
}

// Notification cleanup - runs weekly (Sunday 3am), permanently removes
// notifications archived more than 90 days ago
if (process.env.NODE_ENV !== "test") {
  cron.schedule("0 3 * * 0", () => {
    import("./lib/prisma")
      .then(({ prisma }) => {
        const cutoff = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000);
        return prisma.notification.deleteMany({
          where: { archivedAt: { not: null, lte: cutoff } },
        });
      })
      .then((result) => logger.info({ count: result.count }, "Notification cleanup job completed"))
      .catch((err) => logger.error({ err }, "Notification cleanup job failed"));
  });
}

export { app };
export default app;
