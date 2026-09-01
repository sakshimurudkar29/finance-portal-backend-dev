import { AppError, ErrorCode } from "../shared/error";

/**
 * Supported transformation types allowlist.
 * Explicitly closed to eliminate any arbitrary code execution vulnerability.
 */
export const SUPPORTED_TRANSFORMATION_TYPES = [
  "none",
  "trim",
  "uppercase",
  "lowercase",
  "date_format",
  "phone_normalize",
  "split",
  "combine",
  "default",
] as const;

export type SupportedTransformationType = (typeof SUPPORTED_TRANSFORMATION_TYPES)[number];

export interface NoneConfig {
  type: "none";
}

export interface TrimConfig {
  type: "trim";
}

export interface UppercaseConfig {
  type: "uppercase";
}

export interface LowercaseConfig {
  type: "lowercase";
}

export interface DateFormatConfig {
  type: "date_format";
  inputFormat?: string;
  outputFormat: string;
  timezone?: string;
}

export interface PhoneNormalizeConfig {
  type: "phone_normalize";
  defaultCountry?: string;
  format?: "E164" | "NATIONAL" | "DIGITS";
}

export interface SplitConfig {
  type: "split";
  delimiter: string;
  index?: number;
}

export interface CombineConfig {
  type: "combine";
  separator: string;
}

export interface DefaultConfig {
  type: "default";
  value?: any;
  defaultValue?: any;
}

export type TransformationConfig =
  | NoneConfig
  | TrimConfig
  | UppercaseConfig
  | LowercaseConfig
  | DateFormatConfig
  | PhoneNormalizeConfig
  | SplitConfig
  | CombineConfig
  | DefaultConfig;

export interface TransformationPreviewDTO {
  transformation: TransformationConfig;
  before: unknown;
  after: unknown;
}

/**
 * Format a Date object into a deterministic format in UTC.
 */
function formatDateUTC(date: Date, formatStr: string): string {
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const day = String(date.getUTCDate()).padStart(2, "0");
  const hours = String(date.getUTCHours()).padStart(2, "0");
  const minutes = String(date.getUTCMinutes()).padStart(2, "0");
  const seconds = String(date.getUTCSeconds()).padStart(2, "0");
  const millis = String(date.getUTCMilliseconds()).padStart(3, "0");

  let out = formatStr;
  out = out.replace(/yyyy/g, String(year));
  out = out.replace(/MM/g, month);
  out = out.replace(/dd/g, day);
  out = out.replace(/HH/g, hours);
  out = out.replace(/mm/g, minutes);
  out = out.replace(/ss/g, seconds);
  out = out.replace(/SSS/g, millis);
  return out;
}

/**
 * Parse date string deterministically into a Date object.
 */
function parseDateDeterministic(val: unknown, inputFormat?: string): Date {
  if (val instanceof Date) {
    if (isNaN(val.getTime())) {
      throw new AppError(ErrorCode.TRANSFORMATION_FAILED, "Invalid Date object provided", 400);
    }
    return val;
  }

  if (typeof val === "number") {
    const d = new Date(val);
    if (isNaN(d.getTime())) {
      throw new AppError(ErrorCode.TRANSFORMATION_FAILED, "Invalid numeric timestamp provided", 400);
    }
    return d;
  }

  if (typeof val !== "string" || val.trim().length === 0) {
    throw new AppError(ErrorCode.TRANSFORMATION_FAILED, "Date input must be a non-empty string or timestamp", 400);
  }

  const str = val.trim();

  // If input format is explicitly specified as dd/MM/yyyy or MM/dd/yyyy
  if (inputFormat === "dd/MM/yyyy" || inputFormat === "dd-MM-yyyy") {
    const parts = str.split(/[/-]/);
    if (parts.length === 3) {
      const d = parseInt(parts[0], 10);
      const m = parseInt(parts[1], 10) - 1;
      const y = parseInt(parts[2], 10);
      const dt = new Date(Date.UTC(y, m, d));
      if (!isNaN(dt.getTime()) && dt.getUTCDate() === d) return dt;
    }
  } else if (inputFormat === "MM/dd/yyyy" || inputFormat === "MM-dd-yyyy") {
    const parts = str.split(/[/-]/);
    if (parts.length === 3) {
      const m = parseInt(parts[0], 10) - 1;
      const d = parseInt(parts[1], 10);
      const y = parseInt(parts[2], 10);
      const dt = new Date(Date.UTC(y, m, d));
      if (!isNaN(dt.getTime()) && dt.getUTCDate() === d) return dt;
    }
  } else if (inputFormat === "yyyy-MM-dd" || inputFormat === "yyyy/MM/dd") {
    const parts = str.split(/[-/]/);
    if (parts.length === 3) {
      const y = parseInt(parts[0], 10);
      const m = parseInt(parts[1], 10) - 1;
      const d = parseInt(parts[2], 10);
      const dt = new Date(Date.UTC(y, m, d));
      if (!isNaN(dt.getTime()) && dt.getUTCDate() === d) return dt;
    }
  }

  // Standard ISO parsing fallback
  const parsed = new Date(str);
  if (isNaN(parsed.getTime())) {
    throw new AppError(ErrorCode.TRANSFORMATION_FAILED, `Unable to parse date '${str}'`, 400);
  }
  return parsed;
}

/**
 * Normalize phone number deterministically.
 */
function normalizePhone(val: unknown, config: PhoneNormalizeConfig): string {
  if (val === null || val === undefined) return "";
  const raw = String(val).trim();
  if (!raw) return "";

  const hasPlus = raw.startsWith("+");
  const digits = raw.replace(/\D/g, "");

  if (digits.length < 7 || digits.length > 15) {
    throw new AppError(
      ErrorCode.TRANSFORMATION_FAILED,
      `Phone number '${raw}' contains invalid digit count (${digits.length}). Must be 7-15 digits.`,
      400
    );
  }

  const format = config.format || "E164";

  if (format === "DIGITS") {
    return digits;
  }

  let countryCode = config.defaultCountry?.replace(/\D/g, "") || "1";
  if (config.defaultCountry === "IN") countryCode = "91";
  if (config.defaultCountry === "US" || config.defaultCountry === "CA") countryCode = "1";
  if (config.defaultCountry === "GB" || config.defaultCountry === "UK") countryCode = "44";

  let fullDigits = digits;
  if (!hasPlus && digits.length === 10) {
    fullDigits = `${countryCode}${digits}`;
  }

  if (format === "NATIONAL") {
    const natDigits = digits.length === 11 && (digits.startsWith("1") || digits.startsWith("+1")) ? digits.slice(digits.length - 10) : digits;
    if (natDigits.length === 10) {
      return `(${natDigits.slice(0, 3)}) ${natDigits.slice(3, 6)}-${natDigits.slice(6)}`;
    }
    return natDigits;
  }

  return `+${fullDigits}`;
}

/**
 * Pure Transformation Registry Map.
 */
const TRANSFORMATION_REGISTRY: Record<
  SupportedTransformationType,
  (config: any, input: unknown) => unknown
> = {
  none: (_config, input) => input,

  trim: (_config, input) => {
    if (input === null || input === undefined) return input;
    if (typeof input === "string") return input.trim();
    return String(input).trim();
  },

  uppercase: (_config, input) => {
    if (input === null || input === undefined) return input;
    if (typeof input === "string") return input.toUpperCase();
    return String(input).toUpperCase();
  },

  lowercase: (_config, input) => {
    if (input === null || input === undefined) return input;
    if (typeof input === "string") return input.toLowerCase();
    return String(input).toLowerCase();
  },

  date_format: (config: DateFormatConfig, input: unknown) => {
    if (input === null || input === undefined) return input;
    if (!config.outputFormat) {
      throw new AppError(ErrorCode.VALIDATION_ERROR, "outputFormat is required for date_format transformation", 400);
    }
    const dt = parseDateDeterministic(input, config.inputFormat);
    return formatDateUTC(dt, config.outputFormat);
  },

  phone_normalize: (config: PhoneNormalizeConfig, input: unknown) => {
    return normalizePhone(input, config);
  },

  split: (config: SplitConfig, input: unknown) => {
    if (input === null || input === undefined) return input;
    if (config.delimiter === undefined || config.delimiter === null) {
      throw new AppError(ErrorCode.VALIDATION_ERROR, "delimiter is required for split transformation", 400);
    }
    const str = String(input);
    const parts = str.split(config.delimiter);
    if (typeof config.index === "number") {
      return parts[config.index] !== undefined ? parts[config.index] : null;
    }
    return parts;
  },

  combine: (config: CombineConfig, input: unknown) => {
    if (input === null || input === undefined) return "";
    if (config.separator === undefined || config.separator === null) {
      throw new AppError(ErrorCode.VALIDATION_ERROR, "separator is required for combine transformation", 400);
    }
    if (Array.isArray(input)) {
      return input
        .filter((item) => item !== null && item !== undefined && item !== "")
        .map((item) => String(item))
        .join(config.separator);
    }
    return String(input);
  },

  default: (config: DefaultConfig, input: unknown) => {
    const fallbackValue = config.value !== undefined ? config.value : config.defaultValue;
    if (input === null || input === undefined || input === "") {
      return fallbackValue;
    }
    return input;
  },
};

/**
 * Transformation Engine Class
 */
export class TransformationEngine {
  /**
   * Execute a configured transformation deterministically on an input value.
   */
  public static execute(config: TransformationConfig, input: unknown): unknown {
    if (!config || typeof config !== "object" || !config.type) {
      throw new AppError(ErrorCode.VALIDATION_ERROR, "Invalid transformation configuration object", 400);
    }

    const type = config.type as SupportedTransformationType;
    const transformFn = TRANSFORMATION_REGISTRY[type];

    if (!transformFn) {
      throw new AppError(
        ErrorCode.UNSUPPORTED_TRANSFORMATION,
        `Transformation type '${config.type}' is not supported. Supported types: ${SUPPORTED_TRANSFORMATION_TYPES.join(", ")}`,
        400
      );
    }

    try {
      return transformFn(config, input);
    } catch (err: any) {
      if (err instanceof AppError) throw err;
      throw new AppError(
        ErrorCode.TRANSFORMATION_FAILED,
        `Transformation '${config.type}' execution failed: ${err.message}`,
        400
      );
    }
  }

  /**
   * Preview a transformation returning before/after values safely.
   */
  public static preview(config: TransformationConfig, input: unknown): TransformationPreviewDTO {
    const after = this.execute(config, input);
    return {
      transformation: config,
      before: input,
      after,
    };
  }
}
