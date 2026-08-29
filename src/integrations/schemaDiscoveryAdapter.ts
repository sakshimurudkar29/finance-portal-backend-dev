import axios, { AxiosError } from "axios";
import { DecryptedCredentials } from "../services/credentialVault.service";
import {
  DiscoveredFieldDTO,
  SchemaPaginationDTO,
} from "./connector.types";
import { IntegrationProvider } from "../types/integration";
import { classifyAxiosError, ConnectionTestError } from "./connectorTestAdapter";
import { PROVIDER_SCHEMAS } from "./providerSchemas";

/** Default timeout for schema discovery requests (milliseconds) */
const SCHEMA_DISCOVERY_TIMEOUT_MS = 15_000;

/** Sensitive key fragments to identify credentials and secrets */
const SENSITIVE_KEY_PATTERNS = [
  "apikey",
  "apisecret",
  "accesstoken",
  "refreshtoken",
  "clientsecret",
  "password",
  "webhooksecret",
  "secret",
  "token",
  "authorization",
  "cookie",
  "credential",
  "privatekey",
  "passphrase",
];

/**
 * Check if a key or path refers to sensitive credentials.
 */
export function isSensitiveKey(keyOrPath: string): boolean {
  if (!keyOrPath) return false;
  const normalized = keyOrPath.toLowerCase().replace(/[^a-z0-9]/g, "");
  return SENSITIVE_KEY_PATTERNS.some((pattern) => normalized.includes(pattern));
}

/**
 * Sanitize sample values so secrets never leak into schema discovery metadata.
 */
export function sanitizeSampleValue(value: unknown, keyOrPath: string): unknown {
  if (value === null || value === undefined) return value;
  if (isSensitiveKey(keyOrPath)) return "********";

  if (typeof value === "string") {
    // Redact JWT or Bearer tokens if present in value
    if (/^[A-Za-z0-9-_=]+\.[A-Za-z0-9-_=]+\.?[A-Za-z0-9-_.+/=]*$/.test(value) && value.length > 30) {
      return "********";
    }
    if (value.startsWith("sk_live_") || value.startsWith("sk_test_") || value.startsWith("whsec_") || value.startsWith("Bearer ")) {
      return "********";
    }
    return value;
  }

  if (typeof value === "number" || typeof value === "boolean") {
    return value;
  }

  if (Array.isArray(value)) {
    return value.slice(0, 3).map((item, idx) => sanitizeSampleValue(item, `${keyOrPath}[${idx}]`));
  }

  if (typeof value === "object") {
    const sanitizedObj: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      sanitizedObj[k] = sanitizeSampleValue(v, `${keyOrPath}.${k}`);
    }
    return sanitizedObj;
  }

  return value;
}

/**
 * Detect JSON data type.
 */
export function detectDataType(value: unknown): string {
  if (value === null || value === undefined) return "null";
  if (typeof value === "boolean") return "boolean";
  if (typeof value === "number") return "number";
  if (typeof value === "string") {
    // Check if ISO date string
    if (/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})?)?$/.test(value)) {
      return "date";
    }
    return "string";
  }
  if (Array.isArray(value)) return "array";
  if (typeof value === "object") return "object";
  return "unknown";
}

/**
 * Convert property name or path to a clean human-readable label.
 */
export function humanizeLabel(pathOrKey: string): string {
  if (!pathOrKey) return "";
  // Get last segment if dot-separated
  const lastSegment = pathOrKey.split(".").pop() || pathOrKey;

  // Clean array brackets
  const cleanKey = lastSegment.replace(/\[\d*\]/g, "");

  // Common acronym replacements
  const ACRONYMS: Record<string, string> = {
    id: "ID",
    url: "URL",
    ip: "IP",
    uri: "URI",
    api: "API",
    hmac: "HMAC",
    crm: "CRM",
    sku: "SKU",
    vat: "VAT",
    uuid: "UUID",
  };

  if (ACRONYMS[cleanKey.toLowerCase()]) {
    return ACRONYMS[cleanKey.toLowerCase()];
  }

  // Handle camelCase, snake_case, PascalCase, kebab-case
  return cleanKey
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .trim()
    .split(/\s+/)
    .map((word) => {
      const lower = word.toLowerCase();
      if (ACRONYMS[lower]) return ACRONYMS[lower];
      return word.charAt(0).toUpperCase() + word.slice(1);
    })
    .join(" ");
}

/**
 * Analyze any JSON payload (object or array) and discover all fields recursively.
 */
export function discoverFieldsFromJson(
  payload: unknown,
  maxDepth = 8
): DiscoveredFieldDTO[] {
  const fieldsMap = new Map<string, {
    path: string;
    nestedPath: string;
    label: string;
    type: string;
    nullable: boolean;
    required: boolean;
    sampleValue: unknown;
    occurrences: number;
    totalRecords: number;
  }>();

  if (payload === null || payload === undefined) {
    return [];
  }

  // 1. Determine items to process
  let records: unknown[] = [];
  if (Array.isArray(payload)) {
    records = payload;
  } else if (typeof payload === "object" && payload !== null) {
    // Check if wrapped in standard collection properties (data, items, results, records)
    const obj = payload as Record<string, unknown>;
    const collectionKey = ["results", "data", "items", "records", "customers", "contacts", "leads", "charges", "payments"]
      .find((k) => Array.isArray(obj[k]));

    if (collectionKey && Array.isArray(obj[collectionKey]) && (obj[collectionKey] as unknown[]).length > 0) {
      records = obj[collectionKey] as unknown[];
      // Also discover top-level envelope fields (excluding the big collection itself)
      for (const [k, v] of Object.entries(obj)) {
        if (k !== collectionKey && typeof v !== "object") {
          fieldsMap.set(k, {
            path: k,
            nestedPath: k,
            label: humanizeLabel(k),
            type: detectDataType(v),
            nullable: v === null,
            required: v !== null,
            sampleValue: sanitizeSampleValue(v, k),
            occurrences: 1,
            totalRecords: 1,
          });
        }
      }
    } else {
      records = [payload];
    }
  } else {
    // Primitive payload
    return [
      {
        path: "value",
        nestedPath: "value",
        label: "Value",
        type: detectDataType(payload),
        nullable: false,
        required: true,
        sampleValue: sanitizeSampleValue(payload, "value"),
      },
    ];
  }

  if (records.length === 0) {
    return [];
  }

  const sampleSize = Math.min(records.length, 25);
  const sampleRecords = records.slice(0, sampleSize);

  function walk(current: unknown, currentPath: string, depth: number, recordIdx: number) {
    if (depth > maxDepth || current === undefined) return;

    if (current === null) {
      const existing = fieldsMap.get(currentPath);
      if (existing) {
        existing.nullable = true;
        existing.required = false;
        existing.occurrences += 1;
      } else {
        fieldsMap.set(currentPath, {
          path: currentPath,
          nestedPath: currentPath,
          label: humanizeLabel(currentPath),
          type: "null",
          nullable: true,
          required: false,
          sampleValue: null,
          occurrences: 1,
          totalRecords: sampleRecords.length,
        });
      }
      return;
    }

    if (Array.isArray(current)) {
      if (current.length === 0) {
        const existing = fieldsMap.get(currentPath);
        if (!existing) {
          fieldsMap.set(currentPath, {
            path: currentPath,
            nestedPath: currentPath,
            label: humanizeLabel(currentPath),
            type: "array",
            nullable: false,
            required: true,
            sampleValue: [],
            occurrences: 1,
            totalRecords: sampleRecords.length,
          });
        }
        return;
      }

      // If array of objects, walk each object item with the same property path
      if (typeof current[0] === "object" && current[0] !== null) {
        current.forEach((item) => {
          walk(item, currentPath, depth + 1, recordIdx);
        });
      } else {
        // Array of primitives
        const existing = fieldsMap.get(currentPath);
        const itemType = detectDataType(current[0]);
        if (!existing) {
          fieldsMap.set(currentPath, {
            path: currentPath,
            nestedPath: currentPath,
            label: humanizeLabel(currentPath),
            type: `array`,
            nullable: false,
            required: true,
            sampleValue: sanitizeSampleValue(current.slice(0, 3), currentPath),
            occurrences: 1,
            totalRecords: sampleRecords.length,
          });
        }
      }
      return;
    }

    if (typeof current === "object") {
      const entries = Object.entries(current as Record<string, unknown>);
      if (entries.length === 0 && currentPath) {
        if (!fieldsMap.has(currentPath)) {
          fieldsMap.set(currentPath, {
            path: currentPath,
            nestedPath: currentPath,
            label: humanizeLabel(currentPath),
            type: "object",
            nullable: false,
            required: true,
            sampleValue: {},
            occurrences: 1,
            totalRecords: sampleRecords.length,
          });
        }
        return;
      }

      for (const [key, val] of entries) {
        const nextPath = currentPath ? `${currentPath}.${key}` : key;
        walk(val, nextPath, depth + 1, recordIdx);
      }
      return;
    }

    // Leaf primitive value
    const type = detectDataType(current);
    const existing = fieldsMap.get(currentPath);
    if (existing) {
      existing.occurrences += 1;
      if (existing.type === "null" && type !== "null") {
        existing.type = type;
        existing.sampleValue = sanitizeSampleValue(current, currentPath);
      }
    } else {
      fieldsMap.set(currentPath, {
        path: currentPath,
        nestedPath: currentPath,
        label: humanizeLabel(currentPath),
        type,
        nullable: false,
        required: true,
        sampleValue: sanitizeSampleValue(current, currentPath),
        occurrences: 1,
        totalRecords: sampleRecords.length,
      });
    }
  }

  // Walk all sample records
  sampleRecords.forEach((rec, idx) => {
    walk(rec, "", 0, idx);
  });

  // Calculate final required/nullable based on occurrences across sample records
  return Array.from(fieldsMap.values()).map((f) => {
    const isRequired = f.occurrences >= sampleRecords.length && !f.nullable;
    const isNullable = f.nullable || f.occurrences < sampleRecords.length;

    return {
      path: f.path,
      nestedPath: f.nestedPath,
      label: f.label,
      type: f.type === "null" ? "string" : f.type,
      nullable: isNullable,
      required: isRequired,
      sampleValue: f.sampleValue,
    };
  });
}

/**
 * Extract pagination metadata safely from provider response payload.
 */
export function extractPaginationMetadata(payload: unknown): SchemaPaginationDTO | null {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return null;
  }

  const obj = payload as Record<string, any>;

  // Check HubSpot paging structure: { paging: { next: { after: "...", link: "..." } } }
  if (obj.paging?.next?.after) {
    return {
      hasNext: true,
      nextCursor: String(obj.paging.next.after),
      pageSize: typeof obj.limit === "number" ? obj.limit : null,
      total: typeof obj.total === "number" ? obj.total : null,
    };
  }

  // Check Stripe / generic has_more structure
  if (typeof obj.has_more === "boolean") {
    let cursor: string | null = null;
    if (Array.isArray(obj.data) && obj.data.length > 0) {
      const last = obj.data[obj.data.length - 1];
      if (last && typeof last.id === "string") {
        cursor = last.id;
      }
    }
    return {
      hasNext: obj.has_more,
      nextCursor: cursor,
      total: typeof obj.total_count === "number" ? obj.total_count : null,
    };
  }

  // Check cursor / nextPageToken / next_page / hasNext
  const hasNext = Boolean(obj.hasNext || obj.has_next || obj.hasMore || obj.has_more);
  const nextCursor = obj.nextCursor || obj.next_cursor || obj.nextPageToken || obj.next_page_token || obj.nextPage || null;
  const total = typeof obj.total === "number" ? obj.total : (typeof obj.totalCount === "number" ? obj.totalCount : null);
  const pageSize = typeof obj.limit === "number" ? obj.limit : (typeof obj.pageSize === "number" ? obj.pageSize : (typeof obj.per_page === "number" ? obj.per_page : null));

  if (hasNext || nextCursor !== null || total !== null || pageSize !== null) {
    return {
      hasNext: Boolean(hasNext || nextCursor),
      nextCursor: nextCursor ? String(nextCursor) : null,
      pageSize: pageSize ?? null,
      total: total ?? null,
    };
  }

  return null;
}

/**
 * Extract record count from sample payload.
 */
export function extractRecordCount(payload: unknown): number | null {
  if (payload === null || payload === undefined) return null;

  if (Array.isArray(payload)) {
    return payload.length;
  }

  if (typeof payload === "object") {
    const obj = payload as Record<string, unknown>;

    // Check explicit total / count fields
    if (typeof obj.total === "number") return obj.total;
    if (typeof obj.totalCount === "number") return obj.totalCount;
    if (typeof obj.count === "number") return obj.count;

    // Check nested collection arrays
    const listKey = ["results", "data", "items", "records", "customers", "contacts", "leads", "charges", "payments"]
      .find((k) => Array.isArray(obj[k]));

    if (listKey && Array.isArray(obj[listKey])) {
      return (obj[listKey] as unknown[]).length;
    }

    // Plain single object
    return 1;
  }

  return null;
}

/**
 * Live connector sample data retrieval.
 * Executes safe read-only operations to obtain a real sample JSON payload from provider.
 */
export async function fetchSamplePayload(
  provider: string,
  credentials: DecryptedCredentials,
  config: Record<string, unknown> = {}
): Promise<{ payload: unknown; error?: ConnectionTestError }> {
  try {
    switch (provider.toUpperCase()) {
      case "STRIPE": {
        const apiKey = credentials.apiKey;
        if (!apiKey) return { payload: null, error: { category: "CONFIGURATION", code: "MISSING_CREDENTIALS", message: "Stripe API key is missing", retryable: false } };
        const res = await axios.get("https://api.stripe.com/v1/customers?limit=2", {
          headers: { Authorization: `Bearer ${apiKey}` },
          timeout: SCHEMA_DISCOVERY_TIMEOUT_MS,
        });
        return { payload: res.data };
      }

      case "RAZORPAY": {
        const keyId = credentials.apiKey;
        const keySecret = credentials.customSecrets?.apiSecret ?? credentials.clientSecret;
        if (!keyId || !keySecret) return { payload: null, error: { category: "CONFIGURATION", code: "MISSING_CREDENTIALS", message: "Razorpay credentials missing", retryable: false } };
        const res = await axios.get("https://api.razorpay.com/v1/payments?count=2", {
          auth: { username: keyId, password: keySecret },
          timeout: SCHEMA_DISCOVERY_TIMEOUT_MS,
        });
        return { payload: res.data };
      }

      case "HUBSPOT": {
        const token = credentials.accessToken;
        if (!token) return { payload: null, error: { category: "CONFIGURATION", code: "MISSING_CREDENTIALS", message: "HubSpot access token missing", retryable: false } };
        const res = await axios.get("https://api.hubapi.com/crm/v3/objects/contacts?limit=2", {
          headers: { Authorization: `Bearer ${token}` },
          timeout: SCHEMA_DISCOVERY_TIMEOUT_MS,
        });
        return { payload: res.data };
      }

      case "SALESFORCE": {
        const token = credentials.accessToken;
        const instanceUrl = (config.instanceUrl as string) || "https://login.salesforce.com";
        if (!token) return { payload: null, error: { category: "CONFIGURATION", code: "MISSING_CREDENTIALS", message: "Salesforce access token missing", retryable: false } };
        const res = await axios.get(`${instanceUrl}/services/data/v58.0/sobjects/Contact/describe`, {
          headers: { Authorization: `Bearer ${token}` },
          timeout: SCHEMA_DISCOVERY_TIMEOUT_MS,
        });
        return { payload: res.data };
      }

      case "ZOHO": {
        const token = credentials.accessToken;
        if (!token) return { payload: null, error: { category: "CONFIGURATION", code: "MISSING_CREDENTIALS", message: "Zoho access token missing", retryable: false } };
        const res = await axios.get("https://www.zohoapis.com/crm/v2/leads?per_page=2", {
          headers: { Authorization: `Zoho-oauthtoken ${token}` },
          timeout: SCHEMA_DISCOVERY_TIMEOUT_MS,
        });
        return { payload: res.data };
      }

      case "SLACK": {
        const token = credentials.accessToken;
        if (!token) return { payload: null, error: { category: "CONFIGURATION", code: "MISSING_CREDENTIALS", message: "Slack access token missing", retryable: false } };
        const res = await axios.get("https://slack.com/api/conversations.list?limit=2", {
          headers: { Authorization: `Bearer ${token}` },
          timeout: SCHEMA_DISCOVERY_TIMEOUT_MS,
        });
        return { payload: res.data };
      }

      case "GOOGLE_WORKSPACE": {
        const token = credentials.accessToken;
        if (!token) return { payload: null, error: { category: "CONFIGURATION", code: "MISSING_CREDENTIALS", message: "Google access token missing", retryable: false } };
        const res = await axios.get("https://www.googleapis.com/oauth2/v1/userinfo", {
          headers: { Authorization: `Bearer ${token}` },
          timeout: SCHEMA_DISCOVERY_TIMEOUT_MS,
        });
        return { payload: res.data };
      }

      case "META_WHATSAPP": {
        const token = credentials.apiKey ?? credentials.accessToken;
        const phoneNumberId = config.phoneNumberId as string | undefined;
        if (!token || !phoneNumberId) return { payload: null, error: { category: "CONFIGURATION", code: "MISSING_CREDENTIALS", message: "WhatsApp credentials or phone number missing", retryable: false } };
        const res = await axios.get(`https://graph.facebook.com/v18.0/${phoneNumberId}`, {
          headers: { Authorization: `Bearer ${token}` },
          timeout: SCHEMA_DISCOVERY_TIMEOUT_MS,
        });
        return { payload: res.data };
      }

      case "CUSTOM_API": {
        const apiKey = credentials.apiKey;
        const baseUrl = config.baseUrl as string | undefined;
        const authHeader = (config.authHeaderName as string) || "Authorization";
        if (!baseUrl) return { payload: null, error: { category: "CONFIGURATION", code: "INVALID_CONFIGURATION", message: "Base URL is required", retryable: false } };
        const res = await axios.get(baseUrl.replace(/\/+$/, ""), {
          headers: apiKey ? { [authHeader]: `Bearer ${apiKey}` } : {},
          timeout: SCHEMA_DISCOVERY_TIMEOUT_MS,
        });
        return { payload: res.data };
      }

      case "CUSTOM_WEBHOOK": {
        // Return a representative sample webhook payload
        const sampleWebhookPayload = {
          event: "lead.created",
          timestamp: new Date().toISOString(),
          data: {
            id: "lead_123",
            name: "Sample Lead",
            email: "lead@example.com",
            phone: "+1234567890",
            status: "NEW",
          },
        };
        return { payload: sampleWebhookPayload };
      }

      default: {
        return {
          payload: null,
          error: {
            category: "CONFIGURATION",
            code: "UNSUPPORTED_PROVIDER",
            message: `Schema discovery is not supported for provider '${provider}'`,
            retryable: false,
          },
        };
      }
    }
  } catch (err: unknown) {
    return {
      payload: null,
      error: classifyAxiosError(err),
    };
  }
}

/**
 * Synthesize field descriptors from static PROVIDER_SCHEMAS for catalog connectors
 * when used as a baseline or complementary schema source.
 */
export function synthesizeFieldsFromStaticSchema(provider: string): DiscoveredFieldDTO[] {
  const entities = PROVIDER_SCHEMAS[provider as IntegrationProvider];
  if (!entities || entities.length === 0) return [];

  const fields: DiscoveredFieldDTO[] = [];
  for (const entity of entities) {
    for (const f of entity.fields) {
      fields.push({
        path: f.name,
        nestedPath: f.name,
        label: f.label,
        type: f.dataType,
        nullable: !f.isRequired,
        required: f.isRequired,
        sampleValue: f.dataType === "number" ? 100 : (f.dataType === "boolean" ? true : `sample_${f.name}`),
        description: f.description,
      });
    }
  }
  return fields;
}

