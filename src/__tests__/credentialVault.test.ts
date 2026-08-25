import crypto from "crypto";
import { CredentialVaultService } from "../services/credentialVault.service";
import { IntegrationConnectorService } from "../services/integrationConnector.service";
import { IntegrationAuthType, IntegrationProvider, IntegrationStatus } from "../types/integration";
import { AppError } from "../shared/error";

// Mock Prisma
jest.mock("../lib/prisma", () => ({
  prisma: {
    integration: {
      findMany: jest.fn(),
      findFirst: jest.fn(),
      create: jest.fn(),
      upsert: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    },
    integrationCredential: {
      create: jest.fn(),
      findFirst: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
    },
    syncRun: {
      create: jest.fn(),
      findMany: jest.fn(),
    },
    $transaction: jest.fn(),
  },
}));

import { prisma } from "../lib/prisma";

const mockPrisma = prisma as unknown as {
  integration: {
    findMany: jest.Mock;
    findFirst: jest.Mock;
    create: jest.Mock;
    upsert: jest.Mock;
    update: jest.Mock;
    delete: jest.Mock;
  };
  integrationCredential: {
    create: jest.Mock;
    findFirst: jest.Mock;
    update: jest.Mock;
    updateMany: jest.Mock;
  };
  $transaction: jest.Mock;
};

describe("Credential Vault Service & Security Layer", () => {
  const orgA = "org_alpha_1111";
  const orgB = "org_beta_2222";
  const integrationId = "int_stripe_vault_1";

  const rawApiKey = "sk_live_51Mz9876543210ABCDEF1234567890";
  const rawBearerToken = "Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0";
  const rawPassword = "P@ssw0rd_Super_Secret_2026!";
  const rawWebhookSecret = "whsec_abcdef1234567890abcdef123456";

  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe("1. Cryptographic Encryption & Decryption (AES-256-GCM)", () => {
    it("should encrypt plaintext secret using AES-256-GCM into versioned payload", () => {
      const encrypted = CredentialVaultService.encrypt(rawApiKey);

      expect(encrypted).toBeDefined();
      expect(encrypted).not.toEqual(rawApiKey);
      expect(encrypted.startsWith("v1:")).toBe(true);

      const parts = encrypted.split(":");
      expect(parts.length).toBe(4); // v1, ivHex, tagHex, cipherHex
      expect(encrypted).not.toContain(rawApiKey);
    });

    it("should decrypt ciphertext back to original plaintext correctly", () => {
      const encrypted = CredentialVaultService.encrypt(rawApiKey);
      const decrypted = CredentialVaultService.decrypt(encrypted);

      expect(decrypted).toEqual(rawApiKey);
    });

    it("should encrypt and decrypt bearer tokens, passwords, and custom auth values", () => {
      const encBearer = CredentialVaultService.encrypt(rawBearerToken);
      expect(CredentialVaultService.decrypt(encBearer)).toEqual(rawBearerToken);

      const encPassword = CredentialVaultService.encrypt(rawPassword);
      expect(CredentialVaultService.decrypt(encPassword)).toEqual(rawPassword);

      const customSecrets = { clientSecret: "cs_123", apiKey: rawApiKey };
      const encCustom = CredentialVaultService.encryptObject(customSecrets);
      expect(encCustom.apiKey).not.toEqual(rawApiKey);

      const decCustom = CredentialVaultService.decryptObject(encCustom);
      expect(decCustom).toEqual(customSecrets);
    });

    it("should fail gracefully on tampered ciphertext or invalid auth tag without leaking secrets", () => {
      const encrypted = CredentialVaultService.encrypt(rawApiKey);
      const parts = encrypted.split(":");
      // Tamper ciphertext
      parts[3] = parts[3].slice(0, -4) + "beef";
      const tampered = parts.join(":");

      expect(() => CredentialVaultService.decrypt(tampered)).toThrow();
      try {
        CredentialVaultService.decrypt(tampered);
      } catch (err: any) {
        expect(err.message).not.toContain(rawApiKey);
        expect(err.message).toContain("Failed to decrypt");
      }
    });
  });

  describe("2. Masking Utilities & Secret Redaction", () => {
    it("should mask credentials correctly for safe preview", () => {
      const maskedKey = CredentialVaultService.mask(rawApiKey);
      expect(maskedKey.startsWith("sk_l")).toBe(true);
      expect(maskedKey).toContain("****");
      expect(maskedKey).not.toEqual(rawApiKey);
      expect(maskedKey.length).toBeGreaterThanOrEqual(12);

      const shortMasked = CredentialVaultService.mask("short");
      expect(shortMasked).toBe("********");
    });

    it("should recursively mask sensitive keys from objects", () => {
      const sensitiveObject = {
        name: "Test Stripe",
        apiKey: rawApiKey,
        config: {
          webhookSecret: rawWebhookSecret,
          unrelated: "safe_value",
        },
      };

      const masked = CredentialVaultService.maskObject(sensitiveObject);
      expect(masked.apiKey).not.toEqual(rawApiKey);
      expect(masked.config.webhookSecret).not.toEqual(rawWebhookSecret);
      expect(masked.config.unrelated).toBe("safe_value");
      expect(JSON.stringify(masked)).not.toContain(rawApiKey);
      expect(JSON.stringify(masked)).not.toContain(rawWebhookSecret);
    });

    it("should redact sensitive patterns from log and error strings", () => {
      const logMessage = `Request failed with authorization ${rawBearerToken} and key ${rawApiKey}`;
      const redacted = CredentialVaultService.redactString(logMessage);

      expect(redacted).not.toContain(rawApiKey);
      expect(redacted).not.toContain(rawBearerToken);
      expect(redacted).toContain("[REDACTED]");
    });
  });

  describe("3. Tenant-Safe Storage & Plaintext Protection at Rest", () => {
    it("should encrypt secrets before database persistence and never write plaintext to DB", async () => {
      mockPrisma.integrationCredential.create.mockResolvedValue({ id: "cred_vault_1" });

      await CredentialVaultService.storeCredentials({
        organizationId: orgA,
        integrationId,
        authType: IntegrationAuthType.API_KEY,
        apiKey: rawApiKey,
        webhookSecret: rawWebhookSecret,
      });

      expect(mockPrisma.integrationCredential.create).toHaveBeenCalledTimes(1);
      const callArg = mockPrisma.integrationCredential.create.mock.calls[0][0].data;

      // Verify organization scoping
      expect(callArg.organizationId).toBe(orgA);
      expect(callArg.integrationId).toBe(integrationId);

      // Verify fields are encrypted and NOT plaintext
      expect(callArg.encryptedApiKey).toBeDefined();
      expect(callArg.encryptedApiKey).not.toEqual(rawApiKey);
      expect(callArg.encryptedApiKey.startsWith("v1:")).toBe(true);

      expect(callArg.webhookSecret).toBeDefined();
      expect(callArg.webhookSecret).not.toEqual(rawWebhookSecret);
      expect(callArg.webhookSecret.startsWith("v1:")).toBe(true);
    });
  });

  describe("4. Connector Execution Boundary (Decryption ONLY at execution)", () => {
    it("should decrypt credentials strictly when retrieveDecryptedCredentials is called at execution boundary", async () => {
      const encryptedKey = CredentialVaultService.encrypt(rawApiKey);
      const encryptedWebhook = CredentialVaultService.encrypt(rawWebhookSecret);

      mockPrisma.integrationCredential.findFirst.mockResolvedValue({
        id: "cred_1",
        organizationId: orgA,
        integrationId,
        authType: "API_KEY",
        encryptedApiKey: encryptedKey,
        webhookSecret: encryptedWebhook,
        isActive: true,
        metadata: null,
      });
      mockPrisma.integrationCredential.update.mockResolvedValue({});

      const decrypted = await CredentialVaultService.retrieveDecryptedCredentials(orgA, integrationId);

      expect(decrypted.apiKey).toBe(rawApiKey);
      expect(decrypted.webhookSecret).toBe(rawWebhookSecret);
      expect(mockPrisma.integrationCredential.findFirst).toHaveBeenCalledWith({
        where: {
          integrationId,
          organizationId: orgA,
          isActive: true,
        },
        orderBy: { createdAt: "desc" },
      });
      expect(mockPrisma.integrationCredential.update).toHaveBeenCalledWith({
        where: { id: "cred_1" },
        data: { lastUsedAt: expect.any(Date) },
      });
    });

    it("should execute connector using decrypted credentials without returning secrets in response", async () => {
      const encryptedKey = CredentialVaultService.encrypt(rawApiKey);

      mockPrisma.integration.findFirst.mockResolvedValue({
        id: integrationId,
        organizationId: orgA,
        provider: "STRIPE",
        status: "ACTIVE",
        enabled: true,
      });

      mockPrisma.integrationCredential.findFirst.mockResolvedValue({
        id: "cred_1",
        organizationId: orgA,
        integrationId,
        authType: "API_KEY",
        encryptedApiKey: encryptedKey,
        isActive: true,
      });
      mockPrisma.integrationCredential.update.mockResolvedValue({});

      const response = await IntegrationConnectorService.executeConnector(
        orgA,
        integrationId,
        { action: "fetch_charges" },
        "ADMIN"
      );

      expect(response.success).toBe(true);
      expect(response.integrationId).toBe(integrationId);
      expect(response.provider).toBe("STRIPE");

      // Verify response body DOES NOT contain plaintext secret
      const jsonResponse = JSON.stringify(response);
      expect(jsonResponse).not.toContain(rawApiKey);
      expect(jsonResponse).not.toContain(encryptedKey);
    });
  });

  describe("5. Credential Rotation & Atomic Replacement", () => {
    it("should rotate credentials atomically and deactivate previous credentials", async () => {
      const newApiKey = "sk_live_NEW_KEY_999999999999999999";

      mockPrisma.integration.findFirst.mockResolvedValue({
        id: integrationId,
        organizationId: orgA,
        provider: "STRIPE",
        status: "ACTIVE",
        enabled: true,
      });

      mockPrisma.$transaction.mockImplementation(async (callback: any) => {
        const tx = {
          integrationCredential: {
            updateMany: jest.fn().mockResolvedValue({ count: 1 }),
            create: jest.fn().mockResolvedValue({ id: "cred_new_1" }),
          },
          integration: {
            update: jest.fn().mockResolvedValue({ id: integrationId }),
          },
        };
        return callback(tx);
      });

      const result = await CredentialVaultService.rotateCredentials({
        organizationId: orgA,
        integrationId,
        authType: IntegrationAuthType.API_KEY,
        newApiKey,
      });

      expect(result.success).toBe(true);
      expect(result.integrationId).toBe(integrationId);
      expect(JSON.stringify(result)).not.toContain(newApiKey);
    });

    it("should ensure failed rotation does not corrupt existing credentials", async () => {
      mockPrisma.integration.findFirst.mockResolvedValue({
        id: integrationId,
        organizationId: orgA,
        status: "ACTIVE",
      });

      mockPrisma.$transaction.mockRejectedValue(new Error("DB transaction failure"));

      await expect(
        CredentialVaultService.rotateCredentials({
          organizationId: orgA,
          integrationId,
          newApiKey: "sk_live_failed_attempt",
        })
      ).rejects.toThrow("DB transaction failure");
    });
  });

  describe("6. Cross-Tenant Credential Isolation", () => {
    it("Tenant A cannot retrieve or decrypt Tenant B credentials", async () => {
      mockPrisma.integrationCredential.findFirst.mockResolvedValue(null);

      await expect(
        CredentialVaultService.retrieveDecryptedCredentials(orgA, "int_tenant_b_secret")
      ).rejects.toThrow(AppError);
    });

    it("Tenant A cannot rotate Tenant B credentials", async () => {
      mockPrisma.integration.findFirst.mockResolvedValue(null);

      await expect(
        CredentialVaultService.rotateCredentials({
          organizationId: orgA,
          integrationId: "int_tenant_b_secret",
          newApiKey: "sk_live_hacker_key",
        })
      ).rejects.toThrow(AppError);
    });

    it("Tenant A cannot execute Tenant B connector action", async () => {
      mockPrisma.integration.findFirst.mockResolvedValue(null);

      await expect(
        IntegrationConnectorService.executeConnector(
          orgA,
          "int_tenant_b_secret",
          { action: "sync" },
          "ADMIN"
        )
      ).rejects.toThrow(AppError);
    });
  });
});

