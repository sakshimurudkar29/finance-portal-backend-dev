import {
  ActivityChannel,
  ActivityParticipant,
  NormalizedActivityContract,
} from "../../../contracts/capturedActivity.contract";
import { normalizeEmail, normalizePhone } from "../../../utils/identityNormalization";

export interface ActivityIngestionContext {
  organizationId: string;
  source?: string;
  externalId?: string;
  customerId?: string;
  contactId?: string;
  companyId?: string;
  dealId?: string;
  leadId?: string;
  occurredAt?: Date;
  receivedAt?: Date;
}

export interface ActivityChannelAdapter<TInput = unknown> {
  readonly channel: ActivityChannel;
  supports(sourceOrChannel: string, payload?: unknown): boolean;
  validate(payload: unknown): TInput;
  normalize(
    input: TInput,
    context: ActivityIngestionContext
  ): Promise<NormalizedActivityContract> | NormalizedActivityContract;
}

export function safeDate(val: unknown, fallback: Date = new Date()): Date {
  if (!val) return fallback;
  if (val instanceof Date) return isNaN(val.getTime()) ? fallback : val;
  const parsed = new Date(String(val));
  return isNaN(parsed.getTime()) ? fallback : parsed;
}

export function cleanString(val: unknown): string | null {
  if (val === null || val === undefined) return null;
  const s = String(val).trim();
  return s.length > 0 ? s : null;
}

export function toArray(val: unknown): string[] {
  if (!val) return [];
  if (Array.isArray(val)) {
    return val
      .map((item) => String(item).trim())
      .filter((s) => s.length > 0);
  }
  if (typeof val === "string") {
    return val
      .split(",")
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
  }
  return [];
}
