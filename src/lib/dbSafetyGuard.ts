import { URL } from "url";

export class UnsafeDatabaseError extends Error {
  constructor(message: string) {
    super(`[DATABASE SAFETY VIOLATION] ${message}`);
    this.name = "UnsafeDatabaseError";
  }
}

export interface DatabaseSafetyCheckResult {
  isSafe: boolean;
  reason: string;
  host?: string;
  port?: string;
  database?: string;
}

const BANNED_REMOTE_HOST_PATTERNS = [
  "neon.tech",
  "neon.database",
  "amazonaws.com",
  "rds.amazonaws.com",
  "azure.com",
  "windows.net",
  "cloud.google.com",
  "supabase.co",
  "supabase.in",
  "elephantsql.com",
  "cockroachlabs.cloud",
  "render.com",
  "railway.app",
  "fly.dev",
  "heroku.com",
];

const ALLOWED_ISOLATED_HOSTS = new Set([
  "localhost",
  "127.0.0.1",
  "::1",
]);

/**
 * Validates whether a database connection URL is completely isolated (localhost/127.0.0.1)
 * and strictly not connected to any remote, cloud, or shared database provider.
 */
export function checkDatabaseSafety(databaseUrl?: string): DatabaseSafetyCheckResult {
  const urlToTest = databaseUrl || process.env.DATABASE_URL;

  if (!urlToTest) {
    return {
      isSafe: false,
      reason: "No DATABASE_URL provided or configured in environment.",
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(urlToTest);
  } catch {
    return {
      isSafe: false,
      reason: "Malformed database URL connection string.",
    };
  }

  const host = parsed.hostname.toLowerCase();
  const port = parsed.port;
  const database = parsed.pathname.replace(/^\//, "");

  // Check 1: Explicit remote cloud / shared host patterns
  for (const pattern of BANNED_REMOTE_HOST_PATTERNS) {
    if (host.includes(pattern)) {
      return {
        isSafe: false,
        reason: `Target database host '${host}' matches banned remote provider pattern '${pattern}'. Refusing connection to protect shared/production data.`,
        host,
        port,
        database,
      };
    }
  }

  // Check 2: Must be an allowed isolated local host
  if (!ALLOWED_ISOLATED_HOSTS.has(host)) {
    return {
      isSafe: false,
      reason: `Target database host '${host}' is not a permitted isolated local host (permitted: localhost, 127.0.0.1).`,
      host,
      port,
      database,
    };
  }

  return {
    isSafe: true,
    reason: `Database host '${host}' is verified as an isolated local development/test instance.`,
    host,
    port,
    database,
  };
}

/**
 * Asserts that the target database is an isolated local instance.
 * Throws UnsafeDatabaseError if the check fails.
 */
export function assertIsolatedDatabase(databaseUrl?: string): void {
  const result = checkDatabaseSafety(databaseUrl);
  if (!result.isSafe) {
    throw new UnsafeDatabaseError(result.reason);
  }
}
