import crypto from "crypto";

import {
  WebhookDispatchRequest,
  WebhookDispatchResponse,
  WebhookHandler,
  WebhookSource,
  WEBHOOK_SOURCES,
} from "../../types/webhook";

import { AppError } from "../../shared/error";
import { logger } from "../../shared/logger";
import { config } from "../../shared/config";
import { webhookRegistry } from "./webhookRegistry.service";

// ---------------------------------------------------------------------------
// Idempotency Cache — in-memory, TTL-based eviction
// ---------------------------------------------------------------------------

interface IdempotencyEntry {
  processedAt: Date;
  response: WebhookDispatchResponse;
}

/** Default TTL for idempotency entries: 24 hours. */
const IDEMPOTENCY_TTL_MS =
  Number(process.env.WEBHOOK_IDEMPOTENCY_TTL_MS) || 24 * 60 * 60 * 1000;

/** Maximum entries before forced eviction sweep. */
const IDEMPOTENCY_MAX_ENTRIES =
  Number(process.env.WEBHOOK_IDEMPOTENCY_MAX_ENTRIES) || 10_000;

// ---------------------------------------------------------------------------
// Dispatcher Service
// ---------------------------------------------------------------------------

class WebhookDispatcherService {
  private readonly idempotencyCache = new Map<string, IdempotencyEntry>();

  // -----------------------------------------------------------------------
  // HMAC-SHA256 Signature Verification
  // -----------------------------------------------------------------------

  /**
   * Verifies an HMAC-SHA256 signature against the raw payload body.
   * Uses timing-safe comparison to prevent timing attacks.
   *
   * @returns `true` when the signature is valid.
   */
  verifySignature(rawBody: string | Buffer, signature: string): boolean {
    const secret = config.webhookSecret;

    if (!secret || secret === "dev-webhook-secret") {
      // In development mode allow unsigned payloads so local testing is
      // frictionless, but warn loudly.
      if (process.env.NODE_ENV === "development") {
        logger.warn(
          "Webhook signature verification skipped — WEBHOOK_SECRET is not configured (dev mode)."
        );
        return true;
      }
    }

    if (!signature) {
      return false;
    }

    const payload =
      typeof rawBody === "string" ? rawBody : rawBody.toString("utf-8");

    const expected = crypto
      .createHmac("sha256", secret)
      .update(payload)
      .digest("hex");

    // Normalise both to lowercase hex before comparison.
    const sigBuf = Buffer.from(signature.toLowerCase(), "utf-8");
    const expBuf = Buffer.from(expected.toLowerCase(), "utf-8");

    if (sigBuf.length !== expBuf.length) {
      return false;
    }

    return crypto.timingSafeEqual(sigBuf, expBuf);
  }

  // -----------------------------------------------------------------------
  // Provider Resolution
  // -----------------------------------------------------------------------

  /**
   * Resolves the `:provider` route param to a known `WebhookSource`.
   * Performs case-insensitive matching.
   *
   * @throws `AppError.badRequest` if the provider is not recognised.
   */
  resolveProvider(provider: string): WebhookSource {
    const normalised = provider.toUpperCase() as WebhookSource;
    if (!(WEBHOOK_SOURCES as readonly string[]).includes(normalised)) {
      throw AppError.badRequest(
        `Unknown webhook provider "${provider}". Supported: ${WEBHOOK_SOURCES.join(", ")}.`
      );
    }
    return normalised;
  }

  // -----------------------------------------------------------------------
  // Idempotency
  // -----------------------------------------------------------------------

  /**
   * Builds a deterministic idempotency key from the dispatch request.
   * The key is: `<source>:<requestId>`.
   */
  private idempotencyKey(source: WebhookSource, requestId: string): string {
    return `${source}:${requestId}`;
  }

  /**
   * Returns a cached response if this event was already processed, or
   * `null` if this is the first time we are seeing it.
   */
  private checkIdempotency(
    source: WebhookSource,
    requestId: string
  ): WebhookDispatchResponse | null {
    const key = this.idempotencyKey(source, requestId);
    const entry = this.idempotencyCache.get(key);

    if (!entry) {
      return null;
    }

    // Honour TTL — stale entries are evicted lazily.
    const age = Date.now() - entry.processedAt.getTime();
    if (age > IDEMPOTENCY_TTL_MS) {
      this.idempotencyCache.delete(key);
      return null;
    }

    logger.info(
      { source, requestId },
      "Duplicate webhook detected — returning cached response."
    );

    return {
      ...entry.response,
      message: `Duplicate webhook ${requestId} — previously processed.`,
    };
  }

  /**
   * Stores a successful dispatch result in the idempotency cache.
   */
  private recordIdempotency(
    source: WebhookSource,
    requestId: string,
    response: WebhookDispatchResponse
  ): void {
    // Periodic eviction when capacity is reached.
    if (this.idempotencyCache.size >= IDEMPOTENCY_MAX_ENTRIES) {
      this.evictStaleEntries();
    }

    const key = this.idempotencyKey(source, requestId);
    this.idempotencyCache.set(key, {
      processedAt: new Date(),
      response,
    });
  }

  /**
   * Evicts entries older than `IDEMPOTENCY_TTL_MS`.
   */
  private evictStaleEntries(): void {
    const now = Date.now();
    let evicted = 0;
    for (const [key, entry] of this.idempotencyCache) {
      if (now - entry.processedAt.getTime() > IDEMPOTENCY_TTL_MS) {
        this.idempotencyCache.delete(key);
        evicted++;
      }
    }
    if (evicted > 0) {
      logger.debug({ evicted }, "Evicted stale idempotency entries.");
    }
  }

  // -----------------------------------------------------------------------
  // Core Dispatch
  // -----------------------------------------------------------------------

  /**
   * Primary ingress pipeline:
   *
   * 1. Check idempotency — return cached result for duplicate events.
   * 2. Resolve handler from the registry for the given source.
   * 3. Validate that the handler supports the requested event type.
   * 4. Delegate to the handler's `process()` method.
   * 5. Cache the result for future idempotency checks.
   */
  async dispatch<T>(
    input: WebhookDispatchRequest<T>
  ): Promise<WebhookDispatchResponse> {
    // 1. Idempotency guard
    const cached = this.checkIdempotency(input.source, input.requestId);
    if (cached) {
      return cached;
    }

    // 2. Resolve handler
    const handler = this.resolveHandler(input.source, input.event);

    // 3. Process
    logger.info(
      {
        source: input.source,
        event: input.event,
        requestId: input.requestId,
      },
      "Dispatching webhook event to handler."
    );

    const response = await handler.process(input);

    // 4. Cache for idempotency
    if (response.success) {
      this.recordIdempotency(input.source, input.requestId, response);
    }

    return response;
  }

  // -----------------------------------------------------------------------
  // Handler Resolution
  // -----------------------------------------------------------------------

  private resolveHandler(
    source: WebhookSource,
    event: string
  ): WebhookHandler {
    const handler = webhookRegistry.resolve(source);

    if (!handler) {
      throw AppError.notFound(
        `Webhook handler not found for source "${source}".`
      );
    }

    if (!handler.supports(event as any)) {
      throw AppError.badRequest(
        `Webhook event "${event}" is not supported for source "${source}".`
      );
    }

    return handler;
  }

  // -----------------------------------------------------------------------
  // Registry Delegation
  // -----------------------------------------------------------------------

  register(handler: WebhookHandler) {
    webhookRegistry.register(handler);
    logger.info(
      { source: handler.source },
      "Webhook handler registered."
    );
    return this;
  }

  unregister(source: WebhookSource) {
    webhookRegistry.unregister(source);
    return this;
  }

  handlers() {
    return webhookRegistry.handlers();
  }

  has(source: WebhookSource) {
    return webhookRegistry.has(source);
  }

  clear() {
    webhookRegistry.clear();
    this.idempotencyCache.clear();
    return this;
  }

  size() {
    return webhookRegistry.size();
  }

  /** Exposed for testing — returns the current idempotency cache size. */
  idempotencyCacheSize(): number {
    return this.idempotencyCache.size;
  }
}

export const webhookDispatcher = new WebhookDispatcherService();