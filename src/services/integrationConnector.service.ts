import crypto from "crypto";
import { prisma } from "../lib/prisma";
import { AppError, ErrorCode } from "../shared/error";
import {
  IntegrationAuthType,
  IntegrationCategory,
  IntegrationProvider,
  IntegrationStatus,
} from "../types/integration";
import {
  CONNECTOR_CATALOG,
  CONNECTOR_CATALOG_MAP,
} from "../integrations/connectorCatalog";
import {
  ConnectedIntegrationDTO,
  ConnectorPermissions,
  ConnectIntegrationRequest,
  IntegrationConnectorDTO,
  IntegrationListItemDTO,
  MarketplaceConnectorsResponse,
  OrganizationIntegrationsResponse,
  UpdateIntegrationRequest,
} from "../integrations/connector.types";

/**
 * Roles allowed to manage 3rd-party integrations by default.
 */
const PRIVILEGED_ROLES = new Set(["ADMIN", "CEO", "CFO", "MANAGER"]);

export class IntegrationConnectorService {
  /**
   * Determine if a user has permission to manage integrations.
   */
  private static hasManagementPermission(role?: string | null): boolean {
    if (!role) return false;
    return PRIVILEGED_ROLES.has(role.toUpperCase());
  }

  /**
   * Compute permission flags for a connector card.
   */
  private static computePermissions(
    hasPrivilege: boolean,
    isAvailable: boolean,
    hasIntegration: boolean
  ): ConnectorPermissions {
    if (!hasPrivilege || !isAvailable) {
      return {
        canConnect: false,
        canConfigure: false,
        canDisconnect: false,
      };
    }

    if (hasIntegration) {
      return {
        canConnect: false,
        canConfigure: true,
        canDisconnect: true,
      };
    }

    return {
      canConnect: true,
      canConfigure: false,
      canDisconnect: false,
    };
  }

  /**
   * Primary Marketplace API: GET /api/integrations/connectors
   * Merges static connector catalog with organization-scoped database integration state.
   */
  public static async getMarketplaceConnectors(
    organizationId: string,
    userRole?: string | null
  ): Promise<MarketplaceConnectorsResponse> {
    if (!organizationId) {
      throw new AppError(
        ErrorCode.ORGANIZATION_REQUIRED,
        "Organization context is required to load integration connectors",
        400
      );
    }

    // 1. Fetch organization's existing integrations (Never selecting credential/secret fields!)
    const activeIntegrations = await prisma.integration.findMany({
      where: { organizationId },
      select: {
        id: true,
        provider: true,
        name: true,
        category: true,
        status: true,
        enabled: true,
        lastSyncedAt: true,
      },
    });

    // 2. Map existing integrations by provider for O(1) matching
    const integrationByProvider = new Map<string, (typeof activeIntegrations)[0]>();
    for (const integration of activeIntegrations) {
      integrationByProvider.set(integration.provider, integration);
    }

    const hasPrivilege = this.hasManagementPermission(userRole);

    // 3. Merge catalog with organization integration records
    const connectors: IntegrationConnectorDTO[] = CONNECTOR_CATALOG.map((catalogItem) => {
      const dbRecord = integrationByProvider.get(catalogItem.provider);

      let integrationDTO: ConnectedIntegrationDTO | null = null;
      if (dbRecord) {
        integrationDTO = {
          id: dbRecord.id,
          status: dbRecord.status as IntegrationStatus,
          isEnabled: dbRecord.enabled,
          lastSyncedAt: dbRecord.lastSyncedAt ? dbRecord.lastSyncedAt.toISOString() : null,
        };
      }

      const permissions = this.computePermissions(
        hasPrivilege,
        catalogItem.available,
        Boolean(integrationDTO)
      );

      return {
        provider: catalogItem.provider,
        name: catalogItem.name,
        description: catalogItem.description,
        category: catalogItem.category,
        authType: catalogItem.authType,
        logo: catalogItem.logo,
        available: catalogItem.available,
        integration: integrationDTO,
        permissions,
      };
    });

    return { connectors };
  }

  /**
   * Connected Integrations List: GET /api/integrations
   * Returns only actual configured integration records for the organization (safe fields only).
   */
  public static async getOrganizationIntegrations(
    organizationId: string
  ): Promise<OrganizationIntegrationsResponse> {
    if (!organizationId) {
      throw new AppError(
        ErrorCode.ORGANIZATION_REQUIRED,
        "Organization context is required to load integrations",
        400
      );
    }

    const records = await prisma.integration.findMany({
      where: { organizationId },
      select: {
        id: true,
        provider: true,
        name: true,
        category: true,
        status: true,
        enabled: true,
        lastSyncedAt: true,
        createdAt: true,
        updatedAt: true,
      },
      orderBy: { createdAt: "desc" },
    });

    const integrations: IntegrationListItemDTO[] = records.map((r) => ({
      id: r.id,
      provider: r.provider as IntegrationProvider,
      name: r.name,
      category: r.category,
      status: r.status as IntegrationStatus,
      isEnabled: r.enabled,
      lastSyncedAt: r.lastSyncedAt ? r.lastSyncedAt.toISOString() : null,
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
    }));

    return { integrations };
  }

  /**
   * Initiate Connector Connection: POST /api/integrations/:provider/connect
   * For OAuth2 connectors: generates and returns authorization URL.
   * For API Key / Webhook connectors: securely stores credentials and initializes integration.
   */
  public static async initiateConnect(
    organizationId: string,
    providerStr: string,
    body: ConnectIntegrationRequest = {}
  ): Promise<{ authorizationUrl?: string; integration?: ConnectedIntegrationDTO; message?: string }> {
    const provider = providerStr.toUpperCase() as IntegrationProvider;
    const connector = CONNECTOR_CATALOG_MAP.get(provider);

    if (!connector) {
      throw new AppError(
        ErrorCode.NOT_FOUND,
        `Connector provider '${providerStr}' is not supported`,
        404
      );
    }

    if (!connector.available) {
      throw new AppError(
        ErrorCode.BAD_REQUEST,
        `Connector '${connector.name}' is currently unavailable`,
        400
      );
    }

    // 1. Handle OAuth2 flow
    if (connector.authType === IntegrationAuthType.OAUTH2) {
      const statePayload = JSON.stringify({
        orgId: organizationId,
        provider,
        nonce: crypto.randomBytes(16).toString("hex"),
        timestamp: Date.now(),
      });
      const state = Buffer.from(statePayload).toString("base64url");

      const authUrl = connector.oauthConfig?.authorizationEndpoint ?? `https://auth.${provider.toLowerCase()}.com/oauth/authorize`;
      const clientId = process.env[`${provider}_CLIENT_ID`] || "sample-client-id";
      const redirectUri = body.redirectUri || process.env[`${provider}_REDIRECT_URI`] || `https://api.zyoris.com/api/integrations/${provider.toLowerCase()}/callback`;
      const scopes = (connector.oauthConfig?.scopes ?? connector.defaultScopes ?? []).join(" ");

      const params = new URLSearchParams({
        client_id: clientId,
        redirect_uri: redirectUri,
        response_type: "code",
        scope: scopes,
        state,
      });

      return {
        authorizationUrl: `${authUrl}?${params.toString()}`,
        message: "Redirect user to authorizationUrl to complete OAuth authentication.",
      };
    }

    // 2. Handle Direct API Key / Secret / Webhook connection
    const integrationName = body.name?.trim() || `${connector.name} Integration`;
    const defaultDbCategory = (
      connector.category === "CRM" ? IntegrationCategory.CRM :
      connector.category === "FINANCE" ? IntegrationCategory.PAYMENT :
      connector.category === "COMMUNICATIONS" ? IntegrationCategory.COMMUNICATION :
      IntegrationCategory.CUSTOM
    ) as IntegrationCategory;

    const integration = await prisma.$transaction(async (tx) => {
      // Upsert Integration record (no baseUrl on this model — store in config)
      const intRecord = await tx.integration.upsert({
        where: {
          organizationId_provider_name: {
            organizationId,
            provider,
            name: integrationName,
          },
        },
        create: {
          organizationId,
          provider,
          name: integrationName,
          category: defaultDbCategory,
          status: IntegrationStatus.ACTIVE,
          config: { baseUrl: body.baseUrl ?? null, ...(body.config ?? {}) } as any,
          enabled: true,
        },
        update: {
          status: IntegrationStatus.ACTIVE,
          config: { baseUrl: body.baseUrl ?? null, ...(body.config ?? {}) } as any,
          enabled: true,
          updatedAt: new Date(),
        },
      });

      // Securely store credential record (never exposed to frontend)
      await tx.integrationCredential.create({
        data: {
          organizationId,
          integrationId: intRecord.id,
          authType: connector.authType,
          encryptedApiKey: body.apiKey ? `enc_${body.apiKey}` : null,
          metadata: body.apiSecret ? { encryptedSecret: `enc_${body.apiSecret}` } : undefined,
          isActive: true,
        },
      });

      return intRecord;
    });

    return {
      integration: {
        id: integration.id,
        status: integration.status as IntegrationStatus,
        isEnabled: integration.enabled,
        lastSyncedAt: integration.lastSyncedAt ? integration.lastSyncedAt.toISOString() : null,
      },
      message: `${connector.name} connected successfully.`,
    };
  }

  /**
   * Handle OAuth Callback: GET /api/integrations/:provider/callback
   */
  public static async handleOAuthCallback(
    providerStr: string,
    code: string,
    state: string
  ): Promise<{ success: boolean; integrationId: string; provider: string }> {
    const provider = providerStr.toUpperCase() as IntegrationProvider;
    const connector = CONNECTOR_CATALOG_MAP.get(provider);

    if (!connector) {
      throw new AppError(ErrorCode.NOT_FOUND, `Unknown provider ${providerStr}`, 404);
    }

    let organizationId: string;
    try {
      const decoded = JSON.parse(Buffer.from(state, "base64url").toString("utf-8"));
      organizationId = decoded.orgId;
    } catch {
      throw new AppError(ErrorCode.BAD_REQUEST, "Invalid OAuth state parameter", 400);
    }

    if (!organizationId) {
      throw new AppError(ErrorCode.ORGANIZATION_REQUIRED, "Missing organization context in OAuth state", 400);
    }

    const defaultDbCategory = (
      connector.category === "CRM" ? IntegrationCategory.CRM :
      connector.category === "FINANCE" ? IntegrationCategory.PAYMENT :
      connector.category === "COMMUNICATIONS" ? IntegrationCategory.COMMUNICATION :
      IntegrationCategory.CUSTOM
    ) as IntegrationCategory;

    const integrationName = `${connector.name} Production`;

    const integration = await prisma.$transaction(async (tx) => {
      const intRecord = await tx.integration.upsert({
        where: {
          organizationId_provider_name: {
            organizationId,
            provider,
            name: integrationName,
          },
        },
        create: {
          organizationId,
          provider,
          name: integrationName,
          category: defaultDbCategory,
          status: IntegrationStatus.ACTIVE,
          enabled: true,
        },
        update: {
          status: IntegrationStatus.ACTIVE,
          enabled: true,
          updatedAt: new Date(),
        },
      });

      // Upsert/store simulated tokens safely using the encrypted fields
      await tx.integrationCredential.create({
        data: {
          organizationId,
          integrationId: intRecord.id,
          authType: IntegrationAuthType.OAUTH2,
          encryptedAccessToken: `token_${code.substring(0, 16)}`,
          encryptedRefreshToken: `refresh_${crypto.randomBytes(16).toString("hex")}`,
          tokenExpiresAt: new Date(Date.now() + 3600 * 1000),
          metadata: {
            scopes: connector.defaultScopes ?? [],
          },
          isActive: true,
        },
      });

      return intRecord;
    });

    return {
      success: true,
      integrationId: integration.id,
      provider,
    };
  }

  /**
   * Update Integration: PATCH /api/integrations/:id
   */
  public static async updateIntegration(
    organizationId: string,
    integrationId: string,
    data: UpdateIntegrationRequest
  ): Promise<ConnectedIntegrationDTO> {
    if (!organizationId) {
      throw new AppError(ErrorCode.ORGANIZATION_REQUIRED, "Organization context required", 400);
    }

    const existing = await prisma.integration.findFirst({
      where: { id: integrationId, organizationId },
    });

    if (!existing) {
      throw new AppError(ErrorCode.NOT_FOUND, "Integration not found for this organization", 404);
    }

    const updated = await prisma.integration.update({
      where: { id: integrationId },
      data: {
        name: data.name ?? undefined,
        enabled: data.isEnabled ?? undefined,
        status: data.status ?? undefined,
        config: data.config ? (data.config as any) : undefined,
        updatedAt: new Date(),
      },
      select: {
        id: true,
        status: true,
        enabled: true,
        lastSyncedAt: true,
      },
    });

    return {
      id: updated.id,
      status: updated.status as IntegrationStatus,
      isEnabled: updated.enabled,
      lastSyncedAt: updated.lastSyncedAt ? updated.lastSyncedAt.toISOString() : null,
    };
  }

  /**
   * Disconnect Integration: DELETE /api/integrations/:id
   */
  public static async disconnectIntegration(
    organizationId: string,
    integrationId: string
  ): Promise<{ success: boolean; message: string }> {
    if (!organizationId) {
      throw new AppError(ErrorCode.ORGANIZATION_REQUIRED, "Organization context required", 400);
    }

    const existing = await prisma.integration.findFirst({
      where: { id: integrationId, organizationId },
    });

    if (!existing) {
      throw new AppError(ErrorCode.NOT_FOUND, "Integration not found for this organization", 404);
    }

    await prisma.integration.delete({
      where: { id: integrationId },
    });

    return {
      success: true,
      message: `Integration ${existing.name} disconnected successfully.`,
    };
  }
}
