import crypto from "crypto";
import { prisma } from "../lib/prisma";
import { config } from "../shared/config";
import { AppError, ErrorCode } from "../shared/error";
import { IntegrationAuthType } from "../types/integration";

/**
 * Decrypted Credential payload returned strictly to the connector execution boundary.
 */
export interface DecryptedCredentials {
  integrationId: string;
  organizationId: string;
  authType: IntegrationAuthType;
  apiKey?: string;
  accessToken?: string;
  refreshToken?: string;
  tokenExpiresAt?: Date | null;
  webhookSecret?: string;
  clientId?: string;
  clientSecret?: string;
  password?: string;
  customSecrets?: Record<string, string>;
}

/**
 * Parameters for storing newly encrypted credentials.
 */
export interface StoreCredentialsParams {
  organizationId: string;
  integrationId: string;
  authType?: IntegrationAuthType;
  apiKey?: string | null;
  accessToken?: string | null;
  refreshToken?: string | null;
  tokenExpiresAt?: Date | null;
  webhookSecret?: string | null;
  clientId?: string | null;
  clientSecret?: string | null;
  password?: string | null;
  customSecrets?: Record<string, string> | null;
  tx?: any;
}

/**
 * Parameters for rotating credentials.
 */
export interface RotateCredentialsParams {
  organizationId: string;
  integrationId: string;
  authType?: IntegrationAuthType;
  newApiKey?: string | null;
  newAccessToken?: string | null;
  newRefreshToken?: string | null;
  newWebhookSecret?: string | null;
  newClientSecret?: string | null;
  newPassword?: string | null;
  newCustomSecrets?: Record<string, string> | null;
  tokenExpiresAt?: Date | null;
  clientId?: string | null;
}

/**
 * Credential Vault Service
 * Handles AES-256-GCM authenticated encryption, decryption, masking, and credential rotation.
 */
export class CredentialVaultService {
  private static readonly ALGORITHM = "aes-256-gcm";
  private static readonly IV_LENGTH = 16;
  private static readonly TAG_LENGTH = 16;
  private static readonly VERSION = "v1";

  /**
   * Derive a 32-byte encryption key from environment or config.
   */
  private static getMasterKey(): Buffer {
    const rawKey =
      process.env.VAULT_ENCRYPTION_KEY ||
      process.env.JWT_SECRET ||
      config.jwtSecret ||
      "zyoris-vault-master-encryption-key-secret-32b";
    return crypto.createHash("sha256").update(rawKey).digest();
  }

  /**
   * Encrypt a plaintext secret using AES-256-GCM.
   * Returns ciphertext in format: v1:<iv_hex>:<tag_hex>:<ciphertext_hex>
   */
  public static encrypt(plainText: string): string {
    if (!plainText) return plainText;

    const key = this.getMasterKey();
    const iv = crypto.randomBytes(this.IV_LENGTH);
    const cipher = crypto.createCipheriv(this.ALGORITHM, key, iv);

    let encrypted = cipher.update(plainText, "utf8", "hex");
    encrypted += cipher.final("hex");
    const tag = cipher.getAuthTag();

    return `${this.VERSION}:${iv.toString("hex")}:${tag.toString("hex")}:${encrypted}`;
  }

  /**
   * Decrypt a ciphertext payload using AES-256-GCM.
   * Supports legacy 'enc_' prefix fallback for graceful backward compatibility.
   */
  public static decrypt(encryptedPayload: string): string {
    if (!encryptedPayload) return encryptedPayload;

    // Handle legacy test/mock format (enc_...)
    if (encryptedPayload.startsWith("enc_") && !encryptedPayload.startsWith("v1:")) {
      return encryptedPayload.substring(4);
    }

    if (!encryptedPayload.startsWith(`${this.VERSION}:`)) {
      // If not versioned ciphertext, return as-is
      return encryptedPayload;
    }

    try {
      const parts = encryptedPayload.split(":");
      if (parts.length !== 4) {
        throw new Error("Malformed ciphertext payload structure");
      }

      const [, ivHex, tagHex, cipherHex] = parts;
      const key = this.getMasterKey();
      const iv = Buffer.from(ivHex, "hex");
      const tag = Buffer.from(tagHex, "hex");

      const decipher = crypto.createDecipheriv(this.ALGORITHM, key, iv);
      decipher.setAuthTag(tag);

      let decrypted = decipher.update(cipherHex, "hex", "utf8");
      decrypted += decipher.final("utf8");

      return decrypted;
    } catch {
      // Throw clean error without exposing ciphertext or internal details
      throw new AppError(
        ErrorCode.BAD_REQUEST,
        "Failed to decrypt credential: authentication tag mismatch or corrupted data",
        400
      );
    }
  }

  /**
   * Encrypt all string values in an object.
   */
  public static encryptObject<T extends Record<string, string>>(data: T): Record<string, string> {
    const result: Record<string, string> = {};
    for (const [key, value] of Object.entries(data)) {
      if (typeof value === "string") {
        result[key] = this.encrypt(value);
      }
    }
    return result;
  }

  /**
   * Decrypt all string values in an object.
   */
  public static decryptObject<T extends Record<string, string>>(data: T): Record<string, string> {
    const result: Record<string, string> = {};
    for (const [key, value] of Object.entries(data)) {
      if (typeof value === "string") {
        result[key] = this.decrypt(value);
      }
    }
    return result;
  }

  /**
   * Mask a secret for safe exposure in logs or preview APIs.
   * Example: sk_test_123456789 -> sk_t***********
   */
  public static mask(secret?: string | null, visibleChars = 4): string {
    if (!secret || typeof secret !== "string") return "********";
    const trimmed = secret.trim();
    if (trimmed.length <= 6) return "********";

    const prefix = trimmed.substring(0, Math.min(visibleChars, trimmed.length - 2));
    const maskedLength = Math.max(8, trimmed.length - prefix.length);
    return `${prefix}${"*".repeat(maskedLength)}`;
  }

  /**
   * Redact common sensitive keys from any arbitrary object.
   */
  public static maskObject<T>(obj: T): T {
    if (!obj || typeof obj !== "object") return obj;

    const SENSITIVE_KEYS = new Set([
      "apikey",
      "apisecret",
      "webhooksecret",
      "accesstoken",
      "refreshtoken",
      "clientsecret",
      "password",
      "secret",
      "token",
      "authorization",
      "encryptedapikey",
      "encryptedaccesstoken",
      "encryptedrefreshtoken",
      "auth",
      "key",
    ]);

    if (Array.isArray(obj)) {
      return obj.map((item) => this.maskObject(item)) as unknown as T;
    }

    const cleaned: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
      const lower = k.toLowerCase();
      if (SENSITIVE_KEYS.has(lower)) {
        cleaned[k] = typeof v === "string" ? this.mask(v) : "********";
      } else if (v && typeof v === "object") {
        cleaned[k] = this.maskObject(v);
      } else {
        cleaned[k] = v;
      }
    }
    return cleaned as T;
  }

  /**
   * Redact sensitive tokens and credentials from any string (e.g. for logs or errors).
   */
  public static redactString(str: string): string {
    if (!str || typeof str !== "string") return str;

    return str
      .replace(/(Bearer\s+)[A-Za-z0-9._-]+/gi, "$1[REDACTED]")
      .replace(/(sk_live_|sk_test_|ghp_|EAAG)[A-Za-z0-9_-]+/gi, "$1[REDACTED]")
      .replace(/v1:[0-9a-f]{32}:[0-9a-f]{32}:[0-9a-f]+/gi, "[ENCRYPTED_VAULT_CIPHERTEXT]");
  }

  /**
   * Store encrypted credentials in the database scoped to organization.
   */
  public static async storeCredentials(params: StoreCredentialsParams): Promise<{ id: string }> {
    const {
      organizationId,
      integrationId,
      authType = IntegrationAuthType.API_KEY,
      apiKey,
      accessToken,
      refreshToken,
      tokenExpiresAt,
      webhookSecret,
      clientId,
      clientSecret,
      password,
      customSecrets,
      tx,
    } = params;

    const db = tx || prisma;

    // Encrypt every secret field before writing to database
    const encryptedApiKey = apiKey ? this.encrypt(apiKey) : null;
    const encryptedAccessToken = accessToken ? this.encrypt(accessToken) : null;
    const encryptedRefreshToken = refreshToken ? this.encrypt(refreshToken) : null;
    const encryptedWebhookSecret = webhookSecret ? this.encrypt(webhookSecret) : null;
    const encryptedClientSecret = clientSecret ? this.encrypt(clientSecret) : null;

    let metadataPayload: Record<string, unknown> | undefined = undefined;
    if (password || customSecrets) {
      metadataPayload = {
        encryptedPassword: password ? this.encrypt(password) : undefined,
        encryptedCustomSecrets: customSecrets ? this.encryptObject(customSecrets) : undefined,
        keyVersion: 1,
      };
    }

    const created = await db.integrationCredential.create({
      data: {
        organizationId,
        integrationId,
        authType,
        encryptedApiKey,
        encryptedAccessToken,
        encryptedRefreshToken,
        tokenExpiresAt: tokenExpiresAt ?? null,
        webhookSecret: encryptedWebhookSecret,
        clientId: clientId ?? null,
        clientSecret: encryptedClientSecret,
        metadata: metadataPayload ? (metadataPayload as any) : undefined,
        isActive: true,
      },
    });

    return { id: created.id };
  }

  /**
   * Decrypt and retrieve active credentials strictly at the connector execution boundary.
   * Decryption NEVER occurs during listing, getting, or response serialization.
   */
  public static async retrieveDecryptedCredentials(
    organizationId: string,
    integrationId: string
  ): Promise<DecryptedCredentials> {
    if (!organizationId || !integrationId) {
      throw new AppError(ErrorCode.BAD_REQUEST, "Organization context and integrationId are required", 400);
    }

    // Tenant-scoped lookup for active credential
    const credential = await prisma.integrationCredential.findFirst({
      where: {
        integrationId,
        organizationId,
        isActive: true,
      },
      orderBy: { createdAt: "desc" },
    });

    if (!credential) {
      throw new AppError(
        ErrorCode.NOT_FOUND,
        "No active credentials found for this integration in the vault",
        404
      );
    }

    // Update lastUsedAt tracking
    await prisma.integrationCredential.update({
      where: { id: credential.id },
      data: { lastUsedAt: new Date() },
    });

    const meta = (credential.metadata as Record<string, unknown>) || {};
    const encryptedPassword = meta.encryptedPassword as string | undefined;
    const encryptedCustom = meta.encryptedCustomSecrets as Record<string, string> | undefined;

    return {
      integrationId,
      organizationId,
      authType: credential.authType as IntegrationAuthType,
      apiKey: credential.encryptedApiKey ? this.decrypt(credential.encryptedApiKey) : undefined,
      accessToken: credential.encryptedAccessToken ? this.decrypt(credential.encryptedAccessToken) : undefined,
      refreshToken: credential.encryptedRefreshToken ? this.decrypt(credential.encryptedRefreshToken) : undefined,
      tokenExpiresAt: credential.tokenExpiresAt,
      webhookSecret: credential.webhookSecret ? this.decrypt(credential.webhookSecret) : undefined,
      clientId: credential.clientId ?? undefined,
      clientSecret: credential.clientSecret ? this.decrypt(credential.clientSecret) : undefined,
      password: encryptedPassword ? this.decrypt(encryptedPassword) : undefined,
      customSecrets: encryptedCustom ? this.decryptObject(encryptedCustom) : undefined,
    };
  }

  /**
   * Rotate credentials atomically for an integration.
   * Deactivates older credentials and encrypts/persists the new credential version.
   */
  public static async rotateCredentials(params: RotateCredentialsParams): Promise<{
    success: boolean;
    integrationId: string;
    message: string;
    rotatedAt: string;
  }> {
    const {
      organizationId,
      integrationId,
      authType = IntegrationAuthType.API_KEY,
      newApiKey,
      newAccessToken,
      newRefreshToken,
      newWebhookSecret,
      newClientSecret,
      newPassword,
      newCustomSecrets,
      tokenExpiresAt,
      clientId,
    } = params;

    if (!organizationId || !integrationId) {
      throw new AppError(ErrorCode.BAD_REQUEST, "Organization context and integrationId are required", 400);
    }

    // Verify integration ownership
    const integration = await prisma.integration.findFirst({
      where: { id: integrationId, organizationId },
    });

    if (!integration) {
      throw new AppError(ErrorCode.NOT_FOUND, "Integration not found for this organization", 404);
    }

    // Atomically deactivate old credentials and store new encrypted credentials
    await prisma.$transaction(async (tx) => {
      // 1. Deactivate old credentials
      await tx.integrationCredential.updateMany({
        where: { integrationId, organizationId, isActive: true },
        data: { isActive: false },
      });

      // 2. Encrypt and store new credential
      await this.storeCredentials({
        organizationId,
        integrationId,
        authType,
        apiKey: newApiKey,
        accessToken: newAccessToken,
        refreshToken: newRefreshToken,
        webhookSecret: newWebhookSecret,
        clientSecret: newClientSecret,
        password: newPassword,
        customSecrets: newCustomSecrets,
        tokenExpiresAt,
        clientId,
        tx,
      });

      // 3. Reset error states and ensure integration is active
      await tx.integration.update({
        where: { id: integrationId },
        data: {
          status: "ACTIVE",
          enabled: true,
          errorCount: 0,
          errorMessage: null,
          updatedAt: new Date(),
        },
      });
    });

    return {
      success: true,
      integrationId,
      message: "Credentials rotated and encrypted successfully in vault",
      rotatedAt: new Date().toISOString(),
    };
  }
}

