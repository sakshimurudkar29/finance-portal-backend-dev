// ────────────────────────────────────────────────────────────────────────────
// ResilienceService.ts — Retry + Circuit Breaker Layer
// ────────────────────────────────────────────────────────────────────────────
//
// This module implements three resiliency primitives that wrap any async
// operation (but is designed primarily for the HttpExecutionService):
//
//   1. Exponential Backoff with Jitter
//      Progressively longer waits between retries (1s → 2s → 4s → …)
//      with random jitter to avoid thundering-herd synchronization.
//
//   2. Rate Limit Awareness (429 / Retry-After)
//      When the upstream API returns a 429 with a Retry-After header,
//      the service respects that exact delay instead of its own formula.
//
//   3. Circuit Breaker (per connectorId)
//      After N consecutive failures against the same connector, the
//      circuit trips OPEN and rejects all requests for a cooldown period.
//      After cooldown, a single probe request is allowed (HALF_OPEN).
//      Success resets to CLOSED; failure re-trips to OPEN.
//
// What this service does NOT do:
//   • Parse HTTP responses — that's HttpExecutionService's job
//   • Manage concurrency / queuing — that's a RateLimitManager concern
//   • Persist circuit breaker state — state is in-memory per process
//
// This separation keeps the retry logic testable, composable, and
// completely independent of the HTTP transport layer.
// ────────────────────────────────────────────────────────────────────────────

import { logger } from "../../../shared/logger";
import { AppError, ErrorCode } from "../../../shared/error";
import { HttpExecutionError } from "./HttpExecutionService";

// ────────────────────────────────────────────────────────────────────────────
// 1. Policy Interfaces
// ────────────────────────────────────────────────────────────────────────────

/**
 * Configuration for the exponential backoff retry strategy.
 *
 * The delay for attempt `n` (0-indexed) is computed as:
 *   delay = min(baseDelayMs × backoffFactor^n, maxDelayMs)
 *   jittered = delay × random(1 - jitterFactor, 1)
 *
 * Exception: if the error carries a `retryAfterMs` value (from a 429
 * Retry-After header), that exact delay is used instead of the formula.
 */
export interface RetryPolicy {
  /** Maximum number of retry attempts (does NOT include the initial attempt) */
  readonly maxRetries: number;
  /** Base delay in milliseconds for the first retry */
  readonly baseDelayMs: number;
  /** Absolute ceiling for any single delay */
  readonly maxDelayMs: number;
  /** Multiplier applied per retry attempt (exponential base) */
  readonly backoffFactor: number;
  /**
   * Jitter factor in [0, 1]. Controls how much randomness is applied.
   *   0   = no jitter (deterministic delays — NOT recommended in production)
   *   1.0 = full jitter (delay is randomized between 0% and 100% of computed)
   */
  readonly jitterFactor: number;
}

/**
 * Configuration for the per-connector circuit breaker.
 */
export interface CircuitBreakerPolicy {
  /** Number of consecutive failures before the circuit trips OPEN */
  readonly failureThreshold: number;
  /** Duration in ms the circuit stays OPEN before allowing a probe (HALF_OPEN) */
  readonly cooldownMs: number;
}

// ────────────────────────────────────────────────────────────────────────────
// 2. Defaults
// ────────────────────────────────────────────────────────────────────────────

const DEFAULT_RETRY_POLICY: RetryPolicy = {
  maxRetries:    3,
  baseDelayMs:   1_000,
  maxDelayMs:    30_000,
  backoffFactor: 2,
  jitterFactor:  1.0,
};

const DEFAULT_CIRCUIT_BREAKER_POLICY: CircuitBreakerPolicy = {
  failureThreshold: 5,
  cooldownMs:       60_000,
};

// ────────────────────────────────────────────────────────────────────────────
// 3. Circuit Breaker State Machine
// ────────────────────────────────────────────────────────────────────────────

/**
 * Circuit breaker states following the standard pattern:
 *   CLOSED    → Normal operation. Requests flow through.
 *   OPEN      → Tripped. All requests are rejected immediately.
 *   HALF_OPEN → Cooldown expired. One probe request is allowed.
 */
const CircuitState = {
  CLOSED:    "CLOSED",
  OPEN:      "OPEN",
  HALF_OPEN: "HALF_OPEN",
} as const;

type CircuitState = (typeof CircuitState)[keyof typeof CircuitState];

/**
 * Internal bookkeeping for a single connector's circuit breaker.
 */
interface CircuitBreakerState {
  state:              CircuitState;
  consecutiveFailures: number;
  lastFailureAt:      number | null;
  /** Timestamp when the circuit was tripped OPEN */
  openedAt:           number | null;
}

/**
 * Creates a fresh CLOSED circuit breaker state.
 */
function createClosedState(): CircuitBreakerState {
  return {
    state:               CircuitState.CLOSED,
    consecutiveFailures: 0,
    lastFailureAt:       null,
    openedAt:            null,
  };
}

// ────────────────────────────────────────────────────────────────────────────
// 4. ResilienceService
// ────────────────────────────────────────────────────────────────────────────

export class ResilienceService {
  /**
   * In-memory circuit breaker state, keyed by connectorId.
   * This is intentionally NOT persisted — a process restart resets all
   * circuits to CLOSED, which is the safest default.
   */
  private readonly circuits: Map<string, CircuitBreakerState> = new Map();

  // ── Public API ──────────────────────────────────────────────────────────

  /**
   * Execute an async operation with full resiliency wrapping:
   *   1. Check circuit breaker — reject immediately if OPEN
   *   2. Attempt the operation
   *   3. On failure: classify, backoff, retry (if retryable)
   *   4. Update circuit breaker state on success/failure
   *
   * @param connectorId         - Identifier for circuit breaker keying
   * @param operation           - The async work to execute (typically an HTTP call)
   * @param retryOverrides      - Optional partial overrides for retry behavior
   * @param circuitOverrides    - Optional partial overrides for circuit breaker
   * @returns The result of the operation on success
   * @throws AppError with EXTERNAL_API_ERROR if all retries exhausted
   * @throws AppError with RATE_LIMIT_EXCEEDED if circuit breaker is OPEN
   */
  async executeWithRetry<T>(
    connectorId:      string,
    operation:        () => Promise<T>,
    retryOverrides?:  Partial<RetryPolicy>,
    circuitOverrides?: Partial<CircuitBreakerPolicy>,
  ): Promise<T> {
    const retryPolicy: RetryPolicy = {
      ...DEFAULT_RETRY_POLICY,
      ...retryOverrides,
    };

    const cbPolicy: CircuitBreakerPolicy = {
      ...DEFAULT_CIRCUIT_BREAKER_POLICY,
      ...circuitOverrides,
    };

    // ── Step 1: Circuit breaker pre-check ──────────────────────────────
    this.guardCircuitBreaker(connectorId, cbPolicy);

    // ── Step 2: Retry loop ─────────────────────────────────────────────
    let lastError: unknown = null;
    const totalAttempts = retryPolicy.maxRetries + 1; // initial + retries

    for (let attempt = 0; attempt < totalAttempts; attempt++) {
      const isRetry = attempt > 0;

      try {
        if (isRetry) {
          logger.info(
            {
              connectorId,
              attempt:      attempt + 1,
              totalAttempts,
            },
            `Retry attempt ${attempt + 1}/${totalAttempts} for ${connectorId}`,
          );
        }

        const result = await operation();

        // ── Success: reset circuit breaker ──────────────────────────
        this.onSuccess(connectorId);

        if (isRetry) {
          logger.info(
            { connectorId, succeededOnAttempt: attempt + 1 },
            `Request to ${connectorId} succeeded after ${attempt + 1} attempts`,
          );
        }

        return result;

      } catch (error: unknown) {
        lastError = error;

        // ── Determine if we should retry ──────────────────────────────
        const { shouldRetry, delayMs } = this.evaluateRetry(
          error,
          attempt,
          retryPolicy,
          connectorId,
        );

        // Record failure for circuit breaker regardless of retryability
        this.onFailure(connectorId, cbPolicy);

        if (!shouldRetry) {
          // Non-retryable or out of attempts — break immediately
          logger.warn(
            {
              connectorId,
              attempt:    attempt + 1,
              retryable:  false,
              errorType:  error instanceof HttpExecutionError ? error.category : "UNKNOWN",
            },
            `Non-retryable error from ${connectorId} on attempt ${attempt + 1} — aborting`,
          );
          break;
        }

        // ── Wait before next attempt ──────────────────────────────────
        logger.warn(
          {
            connectorId,
            attempt:     attempt + 1,
            nextAttempt: attempt + 2,
            delayMs,
            errorType:   error instanceof HttpExecutionError ? error.category : "UNKNOWN",
            statusCode:  error instanceof HttpExecutionError ? error.statusCode : null,
          },
          `Retryable error from ${connectorId}. Waiting ${delayMs}ms before attempt ${attempt + 2}/${totalAttempts}`,
        );

        await this.sleep(delayMs);

        // ── Re-check circuit breaker before next attempt ────────────
        // The circuit may have tripped while we were sleeping
        try {
          this.guardCircuitBreaker(connectorId, cbPolicy);
        } catch (cbError) {
          logger.error(
            { connectorId },
            `Circuit breaker tripped for ${connectorId} during retry backoff — aborting retries`,
          );
          throw cbError;
        }
      }
    }

    // ── All attempts exhausted — wrap and throw ─────────────────────────
    const finalMessage =
      lastError instanceof HttpExecutionError
        ? `All ${totalAttempts} attempts to ${connectorId} failed. Last error: ${lastError.message}`
        : `All ${totalAttempts} attempts to ${connectorId} failed. Last error: ${lastError instanceof Error ? lastError.message : "Unknown"}`;

    logger.error(
      {
        connectorId,
        totalAttempts,
        lastErrorCategory: lastError instanceof HttpExecutionError ? lastError.category : "UNKNOWN",
        lastStatusCode:    lastError instanceof HttpExecutionError ? lastError.statusCode : null,
      },
      finalMessage,
    );

    throw new AppError(
      ErrorCode.EXTERNAL_API_ERROR,
      finalMessage,
      502,
      {
        connectorId,
        totalAttempts,
        lastError: lastError instanceof HttpExecutionError
          ? {
              category:   lastError.category,
              statusCode: lastError.statusCode,
              retryable:  lastError.retryable,
            }
          : undefined,
      },
    );
  }

  // ── Circuit Breaker: Read State ─────────────────────────────────────────

  /**
   * Get the current circuit breaker state for a connector.
   * Useful for health-check endpoints and diagnostics dashboards.
   */
  getCircuitState(connectorId: string): CircuitState {
    const cb = this.circuits.get(connectorId);
    if (!cb) return CircuitState.CLOSED;

    // Check if an OPEN circuit's cooldown has expired
    if (cb.state === CircuitState.OPEN && cb.openedAt !== null) {
      const policy = DEFAULT_CIRCUIT_BREAKER_POLICY;
      const elapsed = Date.now() - cb.openedAt;
      if (elapsed >= policy.cooldownMs) {
        return CircuitState.HALF_OPEN;
      }
    }

    return cb.state;
  }

  /**
   * Manually reset a circuit breaker to CLOSED state.
   * Useful for admin override after fixing an upstream issue.
   */
  resetCircuit(connectorId: string): void {
    this.circuits.set(connectorId, createClosedState());
    logger.info(
      { connectorId },
      `Circuit breaker for ${connectorId} manually reset to CLOSED`,
    );
  }

  /**
   * Get a snapshot of all circuit breaker states.
   * Useful for diagnostics and monitoring endpoints.
   */
  getAllCircuitStates(): ReadonlyMap<string, { state: CircuitState; consecutiveFailures: number }> {
    const snapshot = new Map<string, { state: CircuitState; consecutiveFailures: number }>();
    for (const [id, cb] of this.circuits) {
      snapshot.set(id, {
        state:               this.getCircuitState(id),
        consecutiveFailures: cb.consecutiveFailures,
      });
    }
    return snapshot;
  }

  // ── Private: Retry Evaluation ───────────────────────────────────────────

  /**
   * Determine whether an error warrants a retry and compute the backoff delay.
   *
   * Decision matrix:
   *   • Non-retryable error (auth, client) → never retry
   *   • Last attempt exhausted             → no more retries
   *   • Rate limited (429) with Retry-After → use server-specified delay
   *   • Retryable error                    → exponential backoff with jitter
   */
  private evaluateRetry(
    error: unknown,
    attempt: number,
    policy: RetryPolicy,
    connectorId: string,
  ): { shouldRetry: boolean; delayMs: number } {
    // Only HttpExecutionErrors carry retryability metadata
    if (!(error instanceof HttpExecutionError)) {
      return { shouldRetry: false, delayMs: 0 };
    }

    // Non-retryable errors: auth failures, client errors, unknown
    if (!error.retryable) {
      return { shouldRetry: false, delayMs: 0 };
    }

    // Check if we have retries remaining
    if (attempt >= policy.maxRetries) {
      return { shouldRetry: false, delayMs: 0 };
    }

    // ── Compute delay ─────────────────────────────────────────────────
    let delayMs: number;

    // Rate limited with explicit Retry-After — respect the server's delay
    if (error.retryAfterMs !== null && error.retryAfterMs > 0) {
      delayMs = error.retryAfterMs;

      logger.info(
        {
          connectorId,
          retryAfterMs: delayMs,
        },
        `Respecting Retry-After header from ${connectorId}: waiting ${delayMs}ms`,
      );
    } else {
      // Standard exponential backoff: baseDelay × factor^attempt
      const exponentialDelay = policy.baseDelayMs * Math.pow(policy.backoffFactor, attempt);
      const cappedDelay = Math.min(exponentialDelay, policy.maxDelayMs);

      // Apply jitter: delay × random(1 - jitterFactor, 1)
      const jitterMin = 1 - policy.jitterFactor;
      const jitterMultiplier = jitterMin + Math.random() * policy.jitterFactor;
      delayMs = Math.round(cappedDelay * jitterMultiplier);
    }

    return { shouldRetry: true, delayMs };
  }

  // ── Private: Circuit Breaker Logic ──────────────────────────────────────

  /**
   * Guard clause that throws immediately if the circuit is OPEN.
   * Transitions OPEN → HALF_OPEN if the cooldown has elapsed.
   */
  private guardCircuitBreaker(
    connectorId: string,
    policy: CircuitBreakerPolicy,
  ): void {
    const cb = this.circuits.get(connectorId);
    if (!cb) return; // No state = CLOSED (default)

    switch (cb.state) {
      case CircuitState.CLOSED:
        // All clear — proceed
        return;

      case CircuitState.HALF_OPEN:
        // Allow exactly one probe request through
        logger.info(
          { connectorId },
          `Circuit breaker for ${connectorId} is HALF_OPEN — allowing probe request`,
        );
        return;

      case CircuitState.OPEN: {
        // Check if cooldown has elapsed
        if (cb.openedAt !== null) {
          const elapsed = Date.now() - cb.openedAt;

          if (elapsed >= policy.cooldownMs) {
            // Transition to HALF_OPEN — allow one probe
            cb.state = CircuitState.HALF_OPEN;

            logger.info(
              {
                connectorId,
                cooldownMs:  policy.cooldownMs,
                elapsedMs:   elapsed,
              },
              `Circuit breaker for ${connectorId} cooldown expired — transitioning to HALF_OPEN`,
            );
            return;
          }

          // Still in cooldown — reject
          const remainingMs = policy.cooldownMs - elapsed;

          logger.warn(
            {
              connectorId,
              state:            CircuitState.OPEN,
              remainingCooldownMs: remainingMs,
              consecutiveFailures: cb.consecutiveFailures,
            },
            `Circuit breaker for ${connectorId} is OPEN — rejecting request (${remainingMs}ms remaining in cooldown)`,
          );
        }

        throw new AppError(
          ErrorCode.RATE_LIMIT_EXCEEDED,
          `Circuit breaker OPEN for connector "${connectorId}". ` +
          `${cb.consecutiveFailures} consecutive failures detected. ` +
          `Requests are blocked to prevent IP banning. ` +
          `The circuit will automatically probe after the cooldown period.`,
          503,
          {
            connectorId,
            circuitState:        CircuitState.OPEN,
            consecutiveFailures: cb.consecutiveFailures,
            cooldownMs:          policy.cooldownMs,
            openedAt:            cb.openedAt,
          },
        );
      }

      default: {
        // Exhaustiveness guard
        const _exhaustive: never = cb.state;
        throw new Error(`Unhandled circuit state: ${_exhaustive}`);
      }
    }
  }

  /**
   * Record a successful operation — reset the circuit to CLOSED.
   */
  private onSuccess(connectorId: string): void {
    const cb = this.circuits.get(connectorId);
    if (!cb) return; // Already implicitly CLOSED

    const previousState = cb.state;

    if (previousState !== CircuitState.CLOSED || cb.consecutiveFailures > 0) {
      // Reset to clean CLOSED state
      this.circuits.set(connectorId, createClosedState());

      logger.info(
        {
          connectorId,
          previousState,
          previousConsecutiveFailures: cb.consecutiveFailures,
        },
        `Circuit breaker for ${connectorId} reset to CLOSED after successful request` +
        (previousState === CircuitState.HALF_OPEN ? " (probe succeeded)" : ""),
      );
    }
  }

  /**
   * Record a failed operation — increment failure count and potentially
   * trip the circuit to OPEN.
   */
  private onFailure(
    connectorId: string,
    policy: CircuitBreakerPolicy,
  ): void {
    let cb = this.circuits.get(connectorId);

    if (!cb) {
      cb = createClosedState();
      this.circuits.set(connectorId, cb);
    }

    cb.consecutiveFailures += 1;
    cb.lastFailureAt = Date.now();

    // ── HALF_OPEN probe failed → re-trip to OPEN ──────────────────────
    if (cb.state === CircuitState.HALF_OPEN) {
      cb.state = CircuitState.OPEN;
      cb.openedAt = Date.now();

      logger.error(
        {
          connectorId,
          consecutiveFailures: cb.consecutiveFailures,
          cooldownMs:          policy.cooldownMs,
        },
        `Circuit breaker for ${connectorId} probe FAILED — re-tripping to OPEN (cooldown: ${policy.cooldownMs}ms)`,
      );
      return;
    }

    // ── CLOSED: check if threshold is breached ────────────────────────
    if (
      cb.state === CircuitState.CLOSED &&
      cb.consecutiveFailures >= policy.failureThreshold
    ) {
      cb.state = CircuitState.OPEN;
      cb.openedAt = Date.now();

      logger.error(
        {
          connectorId,
          consecutiveFailures: cb.consecutiveFailures,
          failureThreshold:    policy.failureThreshold,
          cooldownMs:          policy.cooldownMs,
        },
        `Circuit breaker for ${connectorId} TRIPPED to OPEN after ${cb.consecutiveFailures} consecutive failures ` +
        `(threshold: ${policy.failureThreshold}). All requests blocked for ${policy.cooldownMs}ms.`,
      );
      return;
    }

    // Still CLOSED but accumulating failures
    logger.debug(
      {
        connectorId,
        consecutiveFailures: cb.consecutiveFailures,
        failureThreshold:    policy.failureThreshold,
        state:               cb.state,
      },
      `Failure ${cb.consecutiveFailures}/${policy.failureThreshold} for ${connectorId}`,
    );
  }

  // ── Private: Utility ────────────────────────────────────────────────────

  /**
   * Promise-based sleep. Extracted for testability (can be mocked in tests
   * to avoid real delays in unit test suites).
   */
  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}

// ────────────────────────────────────────────────────────────────────────────
// 5. Singleton Export
// ────────────────────────────────────────────────────────────────────────────

/**
 * Pre-instantiated singleton for convenience.
 * The class is also exported directly for DI / testing scenarios.
 */
export const resilienceService = new ResilienceService();
