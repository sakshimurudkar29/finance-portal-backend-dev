export type AppEnv = "development" | "production" | "test";

const NODE_ENV = (process.env.NODE_ENV as AppEnv | undefined) ?? "development";

function parseFrontendUrls(): string[] {
  const fromList  = process.env.FRONTEND_URLS;
  const fromSingle = process.env.FRONTEND_URL;
  const raw =
    (fromList && fromList.trim().length > 0 ? fromList : undefined) ??
    (fromSingle && fromSingle.trim().length > 0 ? fromSingle : undefined) ??
    (NODE_ENV === "production" ? "" : "http://localhost:3000");
  return raw
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

const FRONTEND_URLS = parseFrontendUrls();
const FRONTEND_URL  = FRONTEND_URLS[0] ?? "";

export const config = {
  env:            NODE_ENV,
  port:           Number(process.env.PORT ?? 4000),
  databaseUrl:    process.env.DATABASE_URL ?? "",
  jwtSecret:      process.env.JWT_SECRET ?? "dev-secret",
  webhookSecret:  process.env.WEBHOOK_SECRET ?? "dev-webhook-secret",
  frontendUrl:    FRONTEND_URL,
  frontendUrls:   FRONTEND_URLS,
  aws: {
    region:          process.env.AWS_REGION          ?? "ap-south-1",
    accessKeyId:     process.env.AWS_ACCESS_KEY_ID   ?? "",
    secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY ?? "",
    s3Bucket:        process.env.AWS_S3_BUCKET       ?? "zyoris",
  },
  integrations: {
    ninetyNineAcres: {
      webhookSecret: process.env.NINETYNINEACRES_WEBHOOK_SECRET ?? "",
      enabled:       process.env.NINETYNINEACRES_ENABLED === "true",
      defaultOrgId:  process.env.NINETYNINEACRES_DEFAULT_ORG_ID ?? "",
    },
    hubspot: {
      enabled:      process.env.HUBSPOT_ENABLED === "true",
      defaultOrgId: process.env.HUBSPOT_DEFAULT_ORG_ID ?? "",
    },
  },
  openai: {
    apiKey:  process.env.OPENAI_API_KEY ?? "",
    model:   process.env.OPENAI_MODEL   ?? "gpt-4o-mini",
    timeout: Number(process.env.OPENAI_TIMEOUT_MS ?? 30000),
  },
  groq: {
    apiKey:  process.env.GROQ_API_KEY ?? "",
    model:   process.env.GROQ_MODEL   ?? "llama-3.3-70b-versatile",
    timeout: Number(process.env.GROQ_TIMEOUT_MS ?? 30000),
  },
};
