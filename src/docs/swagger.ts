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
      ErrorResponse: {
        type: "object",
        properties: {
          error: { type: "string" },
        },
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
    },
  },
  tags: [
    { name: "Health", description: "Service health endpoints" },
    { name: "Auth", description: "Authentication and session management" },
    { name: "Organizations", description: "Organization management" },
    { name: "Roles", description: "Role listing and pagination" },
    { name: "Ingestion", description: "Data ingestion and upload" },
    { name: "Analytics", description: "Analytics and forecasting" },
    { name: "Recommendations", description: "Strategic recommendations" },
    { name: "Dashboard", description: "Role-specific dashboard APIs" },
    { name: "Leads", description: "Lead management and workflow" },
    { name: "Chat", description: "Chat sessions and messaging" },
{ name: "Contact", description: "Contact management" },
    { name: "HR", description: "Human Resource management",},
    { name: "Reminders", description: "Smart reminder and notification management" },
    { name: "Lead Follow-ups", description: "Lead follow-up timeline and tracking" },
    { name: "Email", description: "Email sending, thread management, and AI assistance" },
  ],
};

export const openApiSpec = swaggerJSDoc({
  swaggerDefinition,
  apis: ["src/app.ts", "src/routes/*.ts", "src/routes/**/*.ts"],
});
