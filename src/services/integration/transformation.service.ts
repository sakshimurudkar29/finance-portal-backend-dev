// ────────────────────────────────────────────────────────────────────────────
// transformation.service.ts — Transformation Runtime Engine (D9)
// ────────────────────────────────────────────────────────────────────────────
//
// Provides a secure, sandboxed runtime that applies an ordered pipeline of
// transformation rules to arbitrary JSON values. Each rule is executed in
// isolation; if a single rule throws, the error is captured and the pipeline
// continues with the value produced by the previous successful step.
//
// Supported rule types:
//   UPPERCASE        – Convert string to upper case
//   LOWERCASE        – Convert string to lower case
//   TRIM             – Remove leading / trailing whitespace
//   PARSE_DATE       – Parse value into ISO-8601 date string
//   DEFAULT_VALUE    – Substitute a default when value is null / undefined / ""
//   REGEX_REPLACE    – Apply a regex-based find-and-replace
//
// Re-exports `standardizeDate` from the legacy transformationService so
// existing call-sites are unaffected.
// ────────────────────────────────────────────────────────────────────────────

import { standardizeDate } from "../transformationService";
import { logger } from "../../shared/logger";

// ── Public Types ────────────────────────────────────────────────────────────

/**
 * Enumeration of all supported transformation rule operations.
 */
export const TransformRuleType = {
  UPPERCASE: "UPPERCASE",
  LOWERCASE: "LOWERCASE",
  TRIM: "TRIM",
  PARSE_DATE: "PARSE_DATE",
  DEFAULT_VALUE: "DEFAULT_VALUE",
  REGEX_REPLACE: "REGEX_REPLACE",
} as const;

export type TransformRuleType =
  (typeof TransformRuleType)[keyof typeof TransformRuleType];

/**
 * A single transformation rule to be applied by the runtime engine.
 */
export interface TransformRule {
  /** The operation to perform. */
  type: TransformRuleType;
  /** Configuration parameters — semantics depend on `type`. */
  params?: Record<string, unknown>;
}

/**
 * Result produced by the transformation runtime for each rule.
 */
export interface TransformStepResult {
  /** Index of the rule in the pipeline. */
  ruleIndex: number;
  /** The rule type that was applied. */
  ruleType: TransformRuleType;
  /** The value after this rule was applied (or the previous value on error). */
  output: unknown;
  /** `true` when the rule was applied without errors. */
  success: boolean;
  /** Human-readable error message when `success` is `false`. */
  error?: string;
}

/**
 * Complete response returned by `applyTransformations`.
 */
export interface TransformResult {
  /** The original value before any rules were applied. */
  originalValue: unknown;
  /** The final value after the full pipeline has run. */
  transformedValue: unknown;
  /** Ordered trace of each rule application. */
  steps: TransformStepResult[];
  /** Total number of rules that completed without error. */
  appliedRulesCount: number;
}

// ── Rule Execution Helpers ──────────────────────────────────────────────────

/** Maximum compiled regex pattern length to prevent ReDoS. */
const MAX_REGEX_LENGTH = 512;

function applyUppercase(value: unknown): unknown {
  if (typeof value === "string") return value.toUpperCase();
  return value;
}

function applyLowercase(value: unknown): unknown {
  if (typeof value === "string") return value.toLowerCase();
  return value;
}

function applyTrim(value: unknown): unknown {
  if (typeof value === "string") return value.trim();
  return value;
}

function applyParseDate(value: unknown): unknown {
  if (value === null || value === undefined || value === "") return value;
  try {
    const parsed = standardizeDate(value as string | Date);
    if (isNaN(parsed.getTime())) {
      throw new Error("Invalid date value");
    }
    return parsed.toISOString();
  } catch {
    throw new Error(
      `Cannot parse "${String(value)}" as a date`,
    );
  }
}

function applyDefaultValue(
  value: unknown,
  params: Record<string, unknown> | undefined,
): unknown {
  const defaultVal = params?.defaultValue;
  if (defaultVal === undefined) {
    throw new Error("DEFAULT_VALUE rule requires a 'defaultValue' param");
  }
  if (value === null || value === undefined || value === "") {
    return defaultVal;
  }
  return value;
}

function applyRegexReplace(
  value: unknown,
  params: Record<string, unknown> | undefined,
): unknown {
  if (typeof value !== "string") return value;

  const pattern = params?.pattern;
  const replacement = params?.replacement;

  if (typeof pattern !== "string" || pattern.length === 0) {
    throw new Error("REGEX_REPLACE rule requires a non-empty 'pattern' param");
  }
  if (typeof replacement !== "string") {
    throw new Error("REGEX_REPLACE rule requires a 'replacement' param");
  }
  if (pattern.length > MAX_REGEX_LENGTH) {
    throw new Error(
      `Regex pattern exceeds maximum allowed length of ${MAX_REGEX_LENGTH} characters`,
    );
  }

  const flags = typeof params?.flags === "string" ? params.flags : "g";

  // Compile inside a try-catch to surface invalid regex gracefully
  let regex: RegExp;
  try {
    regex = new RegExp(pattern, flags);
  } catch (err) {
    throw new Error(
      `Invalid regex pattern: ${(err as Error).message}`,
    );
  }

  return value.replace(regex, replacement);
}

// ── Core Runtime Engine ─────────────────────────────────────────────────────

/**
 * Apply an ordered array of transformation rules to a sample value.
 *
 * Each rule is executed sequentially. If a rule throws, the error is
 * captured in the step trace, and the pipeline continues with the last
 * successfully produced value.
 *
 * @param sampleValue  The value to transform (typically a string).
 * @param rules        Ordered array of transformation rules to apply.
 * @returns            A `TransformResult` with trace information.
 */
export function applyTransformations(
  sampleValue: unknown,
  rules: TransformRule[],
): TransformResult {
  let current = sampleValue;
  const steps: TransformStepResult[] = [];
  let appliedCount = 0;

  for (let i = 0; i < rules.length; i++) {
    const rule = rules[i];
    try {
      const output = executeRule(current, rule);
      steps.push({
        ruleIndex: i,
        ruleType: rule.type,
        output,
        success: true,
      });
      current = output;
      appliedCount++;
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Unknown rule error";

      logger.warn(
        { ruleIndex: i, ruleType: rule.type, error: message },
        "Transformation rule failed",
      );

      steps.push({
        ruleIndex: i,
        ruleType: rule.type,
        output: current, // retain last good value
        success: false,
        error: message,
      });
    }
  }

  return {
    originalValue: sampleValue,
    transformedValue: current,
    steps,
    appliedRulesCount: appliedCount,
  };
}

/**
 * Dispatch a single rule to its handler.
 */
function executeRule(value: unknown, rule: TransformRule): unknown {
  switch (rule.type) {
    case TransformRuleType.UPPERCASE:
      return applyUppercase(value);
    case TransformRuleType.LOWERCASE:
      return applyLowercase(value);
    case TransformRuleType.TRIM:
      return applyTrim(value);
    case TransformRuleType.PARSE_DATE:
      return applyParseDate(value);
    case TransformRuleType.DEFAULT_VALUE:
      return applyDefaultValue(value, rule.params);
    case TransformRuleType.REGEX_REPLACE:
      return applyRegexReplace(value, rule.params);
    default:
      throw new Error(`Unsupported transformation rule type: ${rule.type}`);
  }
}

// Re-export legacy utility so callers can migrate gradually
export { standardizeDate };
