// Temporarily disabled: Recent WhatsApp Integration & Meta Embedded Signup / Coexistence Service
// import crypto from "crypto";
// import axios, { AxiosRequestConfig, Method } from "axios";
// import FormData from "form-data";
// import { Prisma } from "@prisma/client";
// import { prisma } from "../../lib/prisma";
// import { getIO } from "../../lib/socket";
// import { AppError, ErrorCode } from "../../shared/error";
// import { logger } from "../../shared/logger";
// import { CredentialVaultService } from "../credentialVault.service";
// import {
//   IntegrationAuthType,
//   IntegrationCategory,
//   IntegrationProvider,
//   IntegrationStatus,
// } from "../../types/integration";
// import { activityCaptureService } from "../activityCapture/activityCapture.service";
// import { whatsappLeadExtractionService } from "../ai/whatsappLeadExtraction.service";
// import { CommunicationNotificationAdapter } from "../notification/adapters/communicationNotification.adapter";
//
// export type SupportedWhatsAppMediaType =
//   | "IMAGE"
//   | "DOCUMENT"
//   | "AUDIO"
//   | "VIDEO"
//   | "STICKER";
//
// const META_MEDIA_TYPE_TO_GRAPH: Record<SupportedWhatsAppMediaType, string> = {
//   IMAGE: "image",
//   DOCUMENT: "document",
//   AUDIO: "audio",
//   VIDEO: "video",
//   STICKER: "sticker",
// };
//
// const GRAPH_MEDIA_TYPE_TO_ENUM: Record<string, SupportedWhatsAppMediaType> = {
//   image: "IMAGE",
//   document: "DOCUMENT",
//   audio: "AUDIO",
//   video: "VIDEO",
//   sticker: "STICKER",
// };
//
// const META_WHATSAPP_INTEGRATION_NAME = "Meta WhatsApp Business";
//
// export interface MetaWhatsAppRuntimeConfig {
//   phoneNumberId?: string;
//   accessToken?: string;
//   verifyToken?: string;
//   businessAccountId?: string;
//   appId?: string;
//   appSecret?: string;
//   embeddedSignupConfigId?: string;
//   embeddedSignupRedirectUri?: string;
//   apiVersion: string;
//   baseUrl: string;
//   maxRetries: number;
//   retryBaseDelayMs: number;
// }
//
// export function getMetaWhatsAppConfig(): MetaWhatsAppRuntimeConfig {
//   return {
//     phoneNumberId: process.env.WHATSAPP_PHONE_NUMBER_ID?.trim() || undefined,
//     accessToken: process.env.WHATSAPP_ACCESS_TOKEN?.trim() || undefined,
//     verifyToken: process.env.WHATSAPP_VERIFY_TOKEN?.trim() || undefined,
//     businessAccountId:
//       process.env.WHATSAPP_BUSINESS_ACCOUNT_ID?.trim() ||
//       process.env.WHATSAPP_WABA_ID?.trim() ||
//       undefined,
//     appId:
//       process.env.META_APP_ID?.trim() ||
//       process.env.WHATSAPP_APP_ID?.trim() ||
//       undefined,
//     appSecret:
//       process.env.META_APP_SECRET?.trim() ||
//       process.env.WHATSAPP_APP_SECRET?.trim() ||
//       undefined,
//     embeddedSignupConfigId:
//       process.env.META_EMBEDDED_SIGNUP_CONFIG_ID?.trim() ||
//       process.env.WHATSAPP_EMBEDDED_SIGNUP_CONFIG_ID?.trim() ||
//       undefined,
//     embeddedSignupRedirectUri:
//       process.env.META_EMBEDDED_SIGNUP_REDIRECT_URI?.trim() || undefined,
//     apiVersion: process.env.WHATSAPP_GRAPH_API_VERSION?.trim() || "v23.0",
//     baseUrl: (
//       process.env.WHATSAPP_GRAPH_BASE_URL?.trim() || "https://graph.facebook.com"
//     ).replace(/\/+$/, ""),
//     maxRetries: Math.max(
//       0,
//       Math.min(5, Number(process.env.WHATSAPP_GRAPH_MAX_RETRIES ?? 2))
//     ),
//     retryBaseDelayMs: Math.max(
//       50,
//       Math.min(5000, Number(process.env.WHATSAPP_GRAPH_RETRY_DELAY_MS ?? 250))
//     ),
//   };
// }
//
// export function normalizeWhatsAppPhone(rawPhone?: string | null): string {
//   if (!rawPhone || typeof rawPhone !== "string") return "";
//   return rawPhone.replace(/@s\.whatsapp\.net$/i, "").replace(/[^\d]/g, "");
// }
//
// export function buildPhoneLookupCandidates(rawPhone?: string | null): string[] {
//   const candidates = new Set<string>();
//   if (!rawPhone || typeof rawPhone !== "string") return [];
//   const trimmed = rawPhone.trim();
//   if (trimmed) candidates.add(trimmed);
//
//   const digits = normalizeWhatsAppPhone(trimmed);
//   if (digits) {
//     candidates.add(digits);
//     candidates.add(`+${digits}`);
//     if (digits.length > 10) {
//       const last10 = digits.slice(-10);
//       candidates.add(last10);
//       candidates.add(`+91${last10}`);
//       candidates.add(`91${last10}`);
//     }
//   }
//   return Array.from(candidates);
// }
//
// export function extractExternalMessageId(metaId?: string | null): string | null {
//   if (!metaId || typeof metaId !== "string") return null;
//   const trimmed = metaId.trim();
//   return trimmed || null;
// }
//
// export function resolveWhatsAppMessageSource(message: {
//   metaId?: string | null;
// }): "META_CLOUD_API" {
//   void message;
//   return "META_CLOUD_API";
// }
//
// export function resolveWhatsAppConversationSource(conversation: {
//   metaPhoneNumberId?: string | null;
//   messages?: Array<{ metaId?: string | null }>;
// }): "META_CLOUD_API" {
//   void conversation;
//   return "META_CLOUD_API";
// }
//
// export interface MetaGraphErrorDetails {
//   status?: number;
//   code?: number;
//   errorSubcode?: number;
//   type?: string;
//   message: string;
//   fbtraceId?: string;
//   isTransient: boolean;
// }
//
// export function normalizeMetaGraphError(err: unknown): MetaGraphErrorDetails {
//   const anyErr = err as any;
//   const status: number | undefined = anyErr?.response?.status;
//   const metaErr = anyErr?.response?.data?.error;
//   const code: number | undefined =
//     typeof metaErr?.code === "number" ? metaErr.code : undefined;
//   const errorSubcode: number | undefined =
//     typeof metaErr?.error_subcode === "number" ? metaErr.error_subcode : undefined;
//   const type: string | undefined =
//     typeof metaErr?.type === "string" ? metaErr.type : undefined;
//   const fbtraceId: string | undefined =
//     typeof metaErr?.fbtrace_id === "string" ? metaErr.fbtrace_id : undefined;
//
//   const rawMessage: string =
//     metaErr?.error_user_msg ||
//     metaErr?.message ||
//     anyErr?.message ||
//     "Unknown Meta Graph API error";
//
//   const sanitizedMessage = CredentialVaultService.redactString(
//     rawMessage.replace(/Bearer\s+[A-Za-z0-9._\-]+/gi, "Bearer [REDACTED]")
//   );
//
//   const networkCode = anyErr?.code;
//   const isTransient =
//     status === 429 ||
//     (typeof status === "number" && status >= 500 && status < 600) ||
//     code === 1 ||
//     code === 2 ||
//     code === 4 ||
//     code === 17 ||
//     code === 80007 ||
//     networkCode === "ECONNRESET" ||
//     networkCode === "ETIMEDOUT" ||
//     networkCode === "ECONNABORTED";
//
//   return {
//     status,
//     code,
//     errorSubcode,
//     type,
//     message: sanitizedMessage,
//     fbtraceId,
//     isTransient,
//   };
// }
//
// function sleep(ms: number): Promise<void> {
//   return new Promise((resolve) => setTimeout(resolve, ms));
// }
//
// export interface GraphRequestOptions {
//   method?: Method;
//   path?: string;
//   absoluteUrl?: string;
//   params?: Record<string, unknown>;
//   data?: unknown;
//   headers?: Record<string, string>;
//   responseType?: AxiosRequestConfig["responseType"];
//   maxRetries?: number;
//   accessTokenOverride?: string;
// }
//
// export interface ResolvedOrganizationWhatsAppCredentials {
//   source: "EMBEDDED_SIGNUP" | "ENVIRONMENT" | "NONE";
//   integrationId?: string;
//   accessToken?: string;
//   phoneNumberId?: string;
//   businessAccountId?: string;
//   businessId?: string;
//   displayPhoneNumber?: string;
//   verifiedName?: string;
//   qualityRating?: string;
//   platformType?: string;
//   codeVerificationStatus?: string;
//   coexistenceEnabled?: boolean;
//   webhookSubscribed?: boolean;
//   grantedScopes?: string[];
//   lastSyncedAt?: Date | null;
// }
//
// export interface EmbeddedSignupCallbackInput {
//   code: string;
//   state?: string;
//   wabaId?: string;
//   phoneNumberId?: string;
//   businessId?: string;
//   finishType?: string;
//   isCoexistence?: boolean;
//   redirectUri?: string;
//   syncHistory?: boolean;
//   syncContacts?: boolean;
// }
//
// export const OFFICIAL_META_WHATSAPP_CAPABILITIES = {
//   embeddedSignupOAuth: true,
//   coexistenceBusinessAppOnboarding: true,
//   coexistenceQrStepViaMetaEmbeddedSignup: true,
//   coexistenceOutboundMessageEchoes: true,
//   coexistenceHistoryWebhookSync: true,
//   coexistenceContactStateSync: true,
//   cloudApiTextAndMediaMessaging: true,
//   cloudApiTemplateSyncAndBroadcast: true,
//   cloudApiDeliveryAndReadReceipts: true,
//   ordinaryConsumerWhatsAppWebCompanionPairing: false,
// } as const;
//
// export const OFFICIAL_META_WHATSAPP_LIMITATIONS = [
//   "Meta's official WhatsApp Cloud API does not support ordinary consumer WhatsApp Web companion-device pairing or unofficial WebSocket QR sessions.",
//   "Linking an existing WhatsApp Business mobile app via QR code is supported exclusively through Meta's official Embedded Signup Coexistence flow (featureType: 'whatsapp_business_app_onboarding'), where Meta's hosted popup renders the onboarding QR code.",
//   "Historical chat and contact synchronization is provided by Meta only for eligible WhatsApp Business App Coexistence accounts via POST /{PHONE_NUMBER_ID}/smb_app_data and delivered asynchronously to the webhook.",
// ] as const;
//
// export class MetaWhatsAppService {
//   private getStateSigningSecret(): string {
//     return (
//       process.env.VAULT_ENCRYPTION_KEY ||
//       process.env.JWT_SECRET ||
//       process.env.META_APP_SECRET ||
//       "zyoris-meta-embedded-signup-state-secret"
//     );
//   }
//
//   createSignedEmbeddedSignupState(payload: {
//     organizationId: string;
//     userId?: string;
//     featureType?: string;
//     expiresInMs?: number;
//   }): string {
//     const now = Date.now();
//     const stateData = {
//       orgId: payload.organizationId,
//       uid: payload.userId || null,
//       ft: payload.featureType || "whatsapp_business_app_onboarding",
//       nonce: crypto.randomBytes(12).toString("hex"),
//       iat: now,
//       exp: now + (payload.expiresInMs ?? 15 * 60 * 1000),
//     };
//     const encoded = Buffer.from(JSON.stringify(stateData), "utf8").toString(
//       "base64url"
//     );
//     const sig = crypto
//       .createHmac("sha256", this.getStateSigningSecret())
//       .update(encoded)
//       .digest("base64url");
//     return `${encoded}.${sig}`;
//   }
//
//   verifySignedEmbeddedSignupState(
//     stateToken: string,
//     expectedOrganizationId: string
//   ): {
//     valid: boolean;
//     organizationId: string;
//     userId?: string | null;
//     featureType?: string;
//   } {
//     const parts = (stateToken || "").split(".");
//     if (parts.length !== 2) {
//       throw AppError.badRequest("Invalid Embedded Signup state token format.");
//     }
//     const [encoded, providedSig] = parts;
//     const expectedSig = crypto
//       .createHmac("sha256", this.getStateSigningSecret())
//       .update(encoded)
//       .digest("base64url");
//
//     const providedBuf = Buffer.from(providedSig);
//     const expectedBuf = Buffer.from(expectedSig);
//     if (
//       providedBuf.length !== expectedBuf.length ||
//       !crypto.timingSafeEqual(providedBuf, expectedBuf)
//     ) {
//       throw AppError.forbidden(
//         "Invalid Embedded Signup state signature."
//       );
//     }
//
//     let parsed: any;
//     try {
//       parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
//     } catch {
//       throw AppError.badRequest("Malformed Embedded Signup state payload.");
//     }
//
//     if (!parsed?.orgId || parsed.orgId !== expectedOrganizationId) {
//       throw AppError.forbidden(
//         "Embedded Signup state token does not match the authenticated organization."
//       );
//     }
//
//     if (typeof parsed.exp === "number" && Date.now() > parsed.exp) {
//       throw AppError.badRequest(
//         "Embedded Signup state token has expired. Please start a new onboarding session."
//       );
//     }
//
//     return {
//       valid: true,
//       organizationId: parsed.orgId,
//       userId: parsed.uid,
//       featureType: parsed.ft,
//     };
//   }
//
//   async resolveOrganizationCredentials(
//     organizationId?: string | null
//   ): Promise<ResolvedOrganizationWhatsAppCredentials> {
//     const envConfig = getMetaWhatsAppConfig();
//
//     if (organizationId && (prisma as any).integration?.findFirst) {
//       try {
//         const integration = await prisma.integration.findFirst({
//           where: {
//             organizationId,
//             provider: IntegrationProvider.META_WHATSAPP as any,
//             enabled: true,
//             status: IntegrationStatus.ACTIVE as any,
//           },
//           orderBy: { updatedAt: "desc" },
//         });
//
//         if (integration) {
//           const cfg = (integration.config as Record<string, any>) || {};
//           let decryptedToken: string | undefined;
//
//           if ((prisma as any).integrationCredential?.findFirst) {
//             try {
//               const vaultCreds =
//                 await CredentialVaultService.retrieveDecryptedCredentials(
//                   organizationId,
//                   integration.id
//                 );
//               decryptedToken = vaultCreds.accessToken || vaultCreds.apiKey;
//             } catch {
//               decryptedToken = undefined;
//             }
//           }
//
//           const effectiveToken = decryptedToken || envConfig.accessToken;
//           const effectivePhoneId =
//             (typeof cfg.phoneNumberId === "string" && cfg.phoneNumberId) ||
//             envConfig.phoneNumberId;
//           const effectiveWabaId =
//             (typeof cfg.wabaId === "string" && cfg.wabaId) ||
//             (typeof cfg.businessAccountId === "string" &&
//               cfg.businessAccountId) ||
//             envConfig.businessAccountId;
//
//           if (effectiveToken) {
//             return {
//               source: "EMBEDDED_SIGNUP",
//               integrationId: integration.id,
//               accessToken: effectiveToken,
//               phoneNumberId: effectivePhoneId,
//               businessAccountId: effectiveWabaId,
//               businessId:
//                 typeof cfg.businessId === "string" ? cfg.businessId : undefined,
//               displayPhoneNumber:
//                 typeof cfg.displayPhoneNumber === "string"
//                   ? cfg.displayPhoneNumber
//                   : undefined,
//               verifiedName:
//                 typeof cfg.verifiedName === "string"
//                   ? cfg.verifiedName
//                   : undefined,
//               qualityRating:
//                 typeof cfg.qualityRating === "string"
//                   ? cfg.qualityRating
//                   : undefined,
//               platformType:
//                 typeof cfg.platformType === "string"
//                   ? cfg.platformType
//                   : undefined,
//               codeVerificationStatus:
//                 typeof cfg.codeVerificationStatus === "string"
//                   ? cfg.codeVerificationStatus
//                   : undefined,
//               coexistenceEnabled: Boolean(cfg.coexistenceEnabled),
//               webhookSubscribed: Boolean(cfg.webhookSubscribed),
//               grantedScopes: Array.isArray(cfg.grantedScopes)
//                 ? cfg.grantedScopes
//                 : undefined,
//               lastSyncedAt: integration.lastSyncedAt,
//             };
//           }
//         }
//       } catch (err) {
//         logger.warn(
//           { err, organizationId },
//           "Failed to query organization WhatsApp integration from vault; falling back to environment configuration"
//         );
//       }
//     }
//
//     if (envConfig.accessToken || envConfig.phoneNumberId || envConfig.businessAccountId) {
//       return {
//         source:
//           envConfig.accessToken && envConfig.phoneNumberId
//             ? "ENVIRONMENT"
//             : "NONE",
//         accessToken: envConfig.accessToken,
//         phoneNumberId: envConfig.phoneNumberId,
//         businessAccountId: envConfig.businessAccountId,
//       };
//     }
//
//     return {
//       source: "NONE",
//     };
//   }
//
//   getEmbeddedSignupConfig(organizationId: string) {
//     const config = getMetaWhatsAppConfig();
//     const isConfigured = Boolean(
//       config.appId && config.appSecret && config.embeddedSignupConfigId
//     );
//
//     const missingEnvVars: string[] = [];
//     if (!config.appId) missingEnvVars.push("META_APP_ID");
//     if (!config.appSecret) missingEnvVars.push("META_APP_SECRET");
//     if (!config.embeddedSignupConfigId) {
//       missingEnvVars.push("META_EMBEDDED_SIGNUP_CONFIG_ID");
//     }
//
//     return {
//       enabled: isConfigured,
//       organizationId,
//       appId: config.appId || null,
//       configId: config.embeddedSignupConfigId || null,
//       redirectUri: config.embeddedSignupRedirectUri || null,
//       graphApiVersion: config.apiVersion,
//       sdkUrl: "https://connect.facebook.net/en_US/sdk.js",
//       featureType: "whatsapp_business_app_onboarding",
//       sessionInfoVersion: "3",
//       requiredPermissions: [
//         "whatsapp_business_management",
//         "whatsapp_business_messaging",
//       ],
//       missingEnvironmentVariables: missingEnvVars,
//       capabilities: OFFICIAL_META_WHATSAPP_CAPABILITIES,
//       limitations: OFFICIAL_META_WHATSAPP_LIMITATIONS,
//     };
//   }
//
//   async createEmbeddedSignupSession(
//     organizationId: string,
//     userId?: string,
//     options: {
//       enableCoexistence?: boolean;
//       redirectUri?: string;
//     } = {}
//   ) {
//     const config = getMetaWhatsAppConfig();
//     if (!config.appId || !config.embeddedSignupConfigId) {
//       throw new AppError(
//         ErrorCode.SERVICE_UNAVAILABLE,
//         "Meta Embedded Signup is not configured. Required environment variables: META_APP_ID, META_APP_SECRET, META_EMBEDDED_SIGNUP_CONFIG_ID.",
//         503
//       );
//     }
//
//     const enableCoexistence = options.enableCoexistence ?? true;
//     const featureType = enableCoexistence
//       ? "whatsapp_business_app_onboarding"
//       : undefined;
//
//     const state = this.createSignedEmbeddedSignupState({
//       organizationId,
//       userId,
//       featureType: featureType || "standard_cloud_api",
//     });
//
//     getIO()
//       .to(`org:${organizationId}`)
//       .emit("whatsapp:embedded-signup:session", {
//         organizationId,
//         status: "INITIATED",
//         featureType: featureType || "standard_cloud_api",
//         initiatedAt: new Date().toISOString(),
//       });
//
//     return {
//       organizationId,
//       state,
//       appId: config.appId,
//       configId: config.embeddedSignupConfigId,
//       graphApiVersion: config.apiVersion,
//       sdkUrl: "https://connect.facebook.net/en_US/sdk.js",
//       redirectUri: options.redirectUri || config.embeddedSignupRedirectUri || null,
//       fbLoginParams: {
//         config_id: config.embeddedSignupConfigId,
//         response_type: "code",
//         override_default_response_type: true,
//         extras: {
//           setup: {},
//           ...(featureType ? { featureType } : {}),
//           sessionInfoVersion: "3",
//         },
//       },
//       coexistenceQrFlowInfo: {
//         supportedViaMetaPopup: enableCoexistence,
//         description:
//           "When launched with featureType 'whatsapp_business_app_onboarding', Meta's official Embedded Signup popup displays the Coexistence QR code for linking an eligible WhatsApp Business mobile app.",
//       },
//       capabilities: OFFICIAL_META_WHATSAPP_CAPABILITIES,
//       limitations: OFFICIAL_META_WHATSAPP_LIMITATIONS,
//     };
//   }
//
//   async exchangeEmbeddedSignupCodeForToken(
//     code: string,
//     redirectUri?: string
//   ): Promise<{
//     accessToken: string;
//     tokenType?: string;
//     expiresIn?: number;
//   }> {
//     const config = getMetaWhatsAppConfig();
//     if (!config.appId || !config.appSecret) {
//       throw new AppError(
//         ErrorCode.SERVICE_UNAVAILABLE,
//         "META_APP_ID and META_APP_SECRET are required to exchange Embedded Signup authorization codes.",
//         503
//       );
//     }
//
//     const params: Record<string, string> = {
//       client_id: config.appId,
//       client_secret: config.appSecret,
//       code: code.trim(),
//     };
//     const effectiveRedirectUri =
//       redirectUri || config.embeddedSignupRedirectUri;
//     if (effectiveRedirectUri) {
//       params.redirect_uri = effectiveRedirectUri;
//     }
//
//     const response = await axios.get<{
//       access_token?: string;
//       token_type?: string;
//       expires_in?: number;
//     }>(`${config.baseUrl}/${config.apiVersion}/oauth/access_token`, {
//       params,
//     });
//
//     const accessToken = response.data?.access_token;
//     if (!accessToken) {
//       throw new AppError(
//         ErrorCode.EXTERNAL_API_ERROR,
//         "Meta OAuth token exchange did not return an access_token.",
//         502
//       );
//     }
//
//     return {
//       accessToken,
//       tokenType: response.data?.token_type,
//       expiresIn: response.data?.expires_in,
//     };
//   }
//
//   async inspectTokenAndDiscoverAssets(accessToken: string): Promise<{
//     isValid: boolean;
//     scopes: string[];
//     wabaIds: string[];
//     phoneNumberIds: string[];
//     businessId?: string;
//     expiresAt?: Date | null;
//   }> {
//     const config = getMetaWhatsAppConfig();
//     if (!config.appId || !config.appSecret) {
//       return {
//         isValid: true,
//         scopes: [],
//         wabaIds: [],
//         phoneNumberIds: [],
//       };
//     }
//
//     try {
//       const response = await axios.get<{ data?: Record<string, any> }>(
//         `${config.baseUrl}/${config.apiVersion}/debug_token`,
//         {
//           params: {
//             input_token: accessToken,
//             access_token: `${config.appId}|${config.appSecret}`,
//           },
//         }
//       );
//
//       const tokenData = response.data?.data || {};
//       const scopes: string[] = Array.isArray(tokenData.scopes)
//         ? tokenData.scopes
//         : [];
//       const granularScopes: Array<{
//         scope?: string;
//         target_ids?: string[];
//       }> = Array.isArray(tokenData.granular_scopes)
//         ? tokenData.granular_scopes
//         : [];
//
//       const wabaIds = new Set<string>();
//       const phoneNumberIds = new Set<string>();
//
//       for (const gs of granularScopes) {
//         const targets = Array.isArray(gs?.target_ids) ? gs.target_ids : [];
//         if (gs.scope === "whatsapp_business_management") {
//           targets.forEach((id) => wabaIds.add(String(id)));
//         } else if (gs.scope === "whatsapp_business_messaging") {
//           targets.forEach((id) => phoneNumberIds.add(String(id)));
//         }
//       }
//
//       const expiresAt =
//         typeof tokenData.expires_at === "number" && tokenData.expires_at > 0
//           ? new Date(tokenData.expires_at * 1000)
//           : null;
//
//       return {
//         isValid: tokenData.is_valid !== false,
//         scopes,
//         wabaIds: Array.from(wabaIds),
//         phoneNumberIds: Array.from(phoneNumberIds),
//         businessId:
//           typeof tokenData.profile_id === "string"
//             ? tokenData.profile_id
//             : undefined,
//         expiresAt,
//       };
//     } catch (err) {
//       logger.warn(
//         { err: normalizeMetaGraphError(err) },
//         "Failed to inspect token via Meta /debug_token; proceeding with provided session-info IDs"
//       );
//       return {
//         isValid: true,
//         scopes: [],
//         wabaIds: [],
//         phoneNumberIds: [],
//       };
//     }
//   }
//
//   async completeEmbeddedSignup(
//     organizationId: string,
//     input: EmbeddedSignupCallbackInput,
//     userId?: string
//   ) {
//     if (input.state) {
//       this.verifySignedEmbeddedSignupState(input.state, organizationId);
//     }
//
//     const tokenData = await this.exchangeEmbeddedSignupCodeForToken(
//       input.code,
//       input.redirectUri
//     );
//     const accessToken = tokenData.accessToken;
//
//     const debugInfo = await this.inspectTokenAndDiscoverAssets(accessToken);
//     if (!debugInfo.isValid) {
//       throw AppError.unauthorized(
//         "The access token returned by Meta Embedded Signup is invalid or expired."
//       );
//     }
//
//     const wabaId =
//       input.wabaId?.trim() ||
//       debugInfo.wabaIds[0] ||
//       getMetaWhatsAppConfig().businessAccountId;
//
//     let phoneNumberId =
//       input.phoneNumberId?.trim() || debugInfo.phoneNumberIds[0];
//
//     let wabaDetails: Record<string, any> | null = null;
//     if (wabaId) {
//       try {
//         wabaDetails = await this.graphRequest<Record<string, any>>({
//           method: "GET",
//           path: `${wabaId}`,
//           params: {
//             fields:
//               "id,name,currency,timezone_id,message_template_namespace,account_review_status",
//           },
//           accessTokenOverride: accessToken,
//         });
//       } catch (err) {
//         logger.warn(
//           { err: normalizeMetaGraphError(err), wabaId },
//           "Unable to fetch WABA details during Embedded Signup completion"
//         );
//       }
//     }
//
//     let phoneDetails: {
//       phoneNumberId: string;
//       displayPhoneNumber?: string;
//       verifiedName?: string;
//       codeVerificationStatus?: string;
//       qualityRating?: string;
//       platformType?: string;
//       throughput?: any;
//       nameStatus?: string;
//       accountMode?: string;
//       coexistenceEligible: boolean;
//     } | null = null;
//
//     if (!phoneNumberId && wabaId) {
//       try {
//         const wabaNumbers = await this.paginateGraphEdge<Record<string, any>>(
//           `${wabaId}/phone_numbers`,
//           {
//             fields:
//               "id,display_phone_number,verified_name,quality_rating,code_verification_status,platform_type,throughput,account_mode",
//           },
//           2,
//           accessToken
//         );
//         if (wabaNumbers.length > 0 && wabaNumbers[0].id) {
//           phoneNumberId = String(wabaNumbers[0].id);
//         }
//       } catch (err) {
//         logger.warn(
//           { err: normalizeMetaGraphError(err), wabaId },
//           "Unable to list WABA phone numbers during Embedded Signup completion"
//         );
//       }
//     }
//
//     if (phoneNumberId) {
//       try {
//         phoneDetails = await this.getPhoneNumberDetails(
//           phoneNumberId,
//           accessToken
//         );
//       } catch (err) {
//         logger.warn(
//           { err: normalizeMetaGraphError(err), phoneNumberId },
//           "Unable to fetch phone number details during Embedded Signup completion"
//         );
//       }
//     }
//
//     if (!wabaId && !phoneNumberId) {
//       throw AppError.badRequest(
//         "Could not determine WhatsApp Business Account ID (wabaId) or Phone Number ID (phoneNumberId) from Meta Embedded Signup."
//       );
//     }
//
//     let webhookSubscribed = false;
//     const warnings: string[] = [];
//
//     if (wabaId) {
//       try {
//         await this.graphRequest({
//           method: "POST",
//           path: `${wabaId}/subscribed_apps`,
//           accessTokenOverride: accessToken,
//         });
//         webhookSubscribed = true;
//       } catch (err) {
//         const normalized = normalizeMetaGraphError(err);
//         warnings.push(
//           `Failed to subscribe app to WABA webhooks: ${normalized.message}`
//         );
//       }
//     }
//
//     const isCoexistence = Boolean(
//       input.isCoexistence ||
//         input.finishType === "FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING" ||
//         phoneDetails?.coexistenceEligible
//     );
//
//     const coexistenceSyncResults: {
//       contactsSyncRequestId?: string | null;
//       historySyncRequestId?: string | null;
//     } = {};
//
//     if (isCoexistence && phoneNumberId) {
//       if (input.syncContacts !== false) {
//         try {
//           const stateSync = await this.requestCoexistenceSync(
//             "smb_app_state_sync",
//             phoneNumberId,
//             accessToken
//           );
//           coexistenceSyncResults.contactsSyncRequestId = stateSync.requestId;
//         } catch (err) {
//           const normalized = normalizeMetaGraphError(err);
//           warnings.push(
//             `Coexistence contact state sync (smb_app_state_sync) could not be initiated: ${normalized.message}`
//           );
//         }
//       }
//
//       if (input.syncHistory !== false) {
//         try {
//           const historySync = await this.requestCoexistenceSync(
//             "history",
//             phoneNumberId,
//             accessToken
//           );
//           coexistenceSyncResults.historySyncRequestId = historySync.requestId;
//         } catch (err) {
//           const normalized = normalizeMetaGraphError(err);
//           warnings.push(
//             `Coexistence chat history sync (history) could not be initiated: ${normalized.message}`
//           );
//         }
//       }
//     }
//
//     const connectionConfig = {
//       wabaId: wabaId || null,
//       businessAccountId: wabaId || null,
//       phoneNumberId: phoneNumberId || null,
//       businessId: input.businessId || debugInfo.businessId || null,
//       displayPhoneNumber: phoneDetails?.displayPhoneNumber || null,
//       verifiedName: phoneDetails?.verifiedName || wabaDetails?.name || null,
//       qualityRating: phoneDetails?.qualityRating || null,
//       platformType: phoneDetails?.platformType || null,
//       codeVerificationStatus: phoneDetails?.codeVerificationStatus || null,
//       accountMode: phoneDetails?.accountMode || null,
//       coexistenceEnabled: isCoexistence,
//       webhookSubscribed,
//       finishType:
//         input.finishType ||
//         (isCoexistence
//           ? "FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING"
//           : "FINISH"),
//       grantedScopes: debugInfo.scopes,
//       coexistenceSync: coexistenceSyncResults,
//       connectedByUserId: userId || null,
//       connectedAt: new Date().toISOString(),
//     };
//
//     const existingIntegration = await prisma.integration.findFirst({
//       where: {
//         organizationId,
//         provider: IntegrationProvider.META_WHATSAPP as any,
//       },
//     });
//
//     const integration = existingIntegration
//       ? await prisma.integration.update({
//           where: { id: existingIntegration.id },
//           data: {
//             name: META_WHATSAPP_INTEGRATION_NAME,
//             category: IntegrationCategory.COMMUNICATION as any,
//             status: IntegrationStatus.ACTIVE as any,
//             enabled: true,
//             config: connectionConfig as any,
//             metadata: {
//               waba: wabaDetails,
//               coexistenceSyncResults,
//               warnings,
//             } as any,
//             lastSyncedAt: new Date(),
//             errorMessage: null,
//             errorCount: 0,
//           },
//         })
//       : await prisma.integration.create({
//           data: {
//             organizationId,
//             name: META_WHATSAPP_INTEGRATION_NAME,
//             provider: IntegrationProvider.META_WHATSAPP as any,
//             category: IntegrationCategory.COMMUNICATION as any,
//             status: IntegrationStatus.ACTIVE as any,
//             enabled: true,
//             description:
//               "Official Meta WhatsApp Business Cloud API & Coexistence Integration",
//             config: connectionConfig as any,
//             metadata: {
//               waba: wabaDetails,
//               coexistenceSyncResults,
//               warnings,
//             } as any,
//             lastSyncedAt: new Date(),
//           },
//         });
//
//     await prisma.integrationCredential.updateMany({
//       where: {
//         organizationId,
//         integrationId: integration.id,
//         isActive: true,
//       },
//       data: {
//         isActive: false,
//       },
//     });
//
//     const tokenExpiresAt =
//       tokenData.expiresIn && tokenData.expiresIn > 0
//         ? new Date(Date.now() + tokenData.expiresIn * 1000)
//         : debugInfo.expiresAt ?? null;
//
//     await CredentialVaultService.storeCredentials({
//       organizationId,
//       integrationId: integration.id,
//       authType: IntegrationAuthType.OAUTH2,
//       accessToken,
//       tokenExpiresAt,
//       clientId: getMetaWhatsAppConfig().appId || null,
//     });
//
//     const statusPayload = {
//       connected: true,
//       status: "CONNECTED",
//       connectionSource: "EMBEDDED_SIGNUP" as const,
//       integrationId: integration.id,
//       wabaId: wabaId || null,
//       phoneNumberId: phoneNumberId || null,
//       displayPhoneNumber: phoneDetails?.displayPhoneNumber || null,
//       verifiedName: phoneDetails?.verifiedName || wabaDetails?.name || null,
//       qualityRating: phoneDetails?.qualityRating || null,
//       platformType: phoneDetails?.platformType || null,
//       coexistenceEnabled: isCoexistence,
//       webhookSubscribed,
//       coexistenceSync: coexistenceSyncResults,
//       warnings,
//     };
//
//     getIO()
//       .to(`org:${organizationId}`)
//       .emit("whatsapp:connection-status", statusPayload);
//
//     return statusPayload;
//   }
//
//   async getConnectionStatus(organizationId: string) {
//     const resolved = await this.resolveOrganizationCredentials(organizationId);
//     const config = getMetaWhatsAppConfig();
//
//     if (!resolved.accessToken || !resolved.phoneNumberId) {
//       return {
//         connected: false,
//         status: "DISCONNECTED",
//         connectionSource: resolved.source,
//         reason: "WhatsApp is not configured or connected for this organization.",
//         embeddedSignupConfigured: Boolean(
//           config.appId && config.appSecret && config.embeddedSignupConfigId
//         ),
//         capabilities: OFFICIAL_META_WHATSAPP_CAPABILITIES,
//         limitations: OFFICIAL_META_WHATSAPP_LIMITATIONS,
//       };
//     }
//
//     try {
//       const details = await this.getPhoneNumberDetails(
//         resolved.phoneNumberId,
//         resolved.accessToken
//       );
//
//       return {
//         connected: true,
//         status: "CONNECTED",
//         connectionSource: resolved.source,
//         integrationId: resolved.integrationId || null,
//         wabaId: resolved.businessAccountId || null,
//         phoneNumberId: details.phoneNumberId,
//         displayPhoneNumber: details.displayPhoneNumber,
//         verifiedName: details.verifiedName,
//         codeVerificationStatus: details.codeVerificationStatus,
//         qualityRating: details.qualityRating,
//         platformType: details.platformType,
//         throughput: details.throughput,
//         coexistenceEnabled: Boolean(
//           resolved.coexistenceEnabled || details.coexistenceEligible
//         ),
//         webhookSubscribed: Boolean(resolved.webhookSubscribed),
//         lastSyncedAt: resolved.lastSyncedAt || null,
//         embeddedSignupConfigured: Boolean(
//           config.appId && config.appSecret && config.embeddedSignupConfigId
//         ),
//         capabilities: OFFICIAL_META_WHATSAPP_CAPABILITIES,
//         limitations: OFFICIAL_META_WHATSAPP_LIMITATIONS,
//       };
//     } catch (err) {
//       const normalized = normalizeMetaGraphError(err);
//       logger.warn(
//         {
//           organizationId,
//           status: normalized.status,
//           error: normalized.message,
//         },
//         "WhatsApp Cloud API connection status check failed"
//       );
//       return {
//         connected: false,
//         status: "ERROR",
//         connectionSource: resolved.source,
//         phoneNumberId: resolved.phoneNumberId,
//         wabaId: resolved.businessAccountId || null,
//         reason:
//           "Unable to reach WhatsApp Cloud API. Check credentials or network.",
//         errorDetail: normalized.message,
//         embeddedSignupConfigured: Boolean(
//           config.appId && config.appSecret && config.embeddedSignupConfigId
//         ),
//         capabilities: OFFICIAL_META_WHATSAPP_CAPABILITIES,
//         limitations: OFFICIAL_META_WHATSAPP_LIMITATIONS,
//       };
//     }
//   }
//
//   async disconnectOrganizationWhatsApp(
//     organizationId: string,
//     options: { unsubscribeWebhooks?: boolean } = {}
//   ) {
//     const resolved = await this.resolveOrganizationCredentials(organizationId);
//     const warnings: string[] = [];
//
//     if (
//       options.unsubscribeWebhooks &&
//       resolved.businessAccountId &&
//       resolved.accessToken
//     ) {
//       try {
//         await this.graphRequest({
//           method: "DELETE",
//           path: `${resolved.businessAccountId}/subscribed_apps`,
//           accessTokenOverride: resolved.accessToken,
//         });
//       } catch (err) {
//         const normalized = normalizeMetaGraphError(err);
//         warnings.push(
//           `Could not unsubscribe app webhooks from WABA: ${normalized.message}`
//         );
//       }
//     }
//
//     const existingIntegration = await prisma.integration.findFirst({
//       where: {
//         organizationId,
//         provider: IntegrationProvider.META_WHATSAPP as any,
//       },
//     });
//
//     if (existingIntegration) {
//       await prisma.integrationCredential.updateMany({
//         where: {
//           organizationId,
//           integrationId: existingIntegration.id,
//           isActive: true,
//         },
//         data: {
//           isActive: false,
//         },
//       });
//
//       await prisma.integration.update({
//         where: { id: existingIntegration.id },
//         data: {
//           status: IntegrationStatus.DISCONNECTED as any,
//           enabled: false,
//           updatedAt: new Date(),
//         },
//       });
//     }
//
//     const payload = {
//       connected: false,
//       disconnected: true,
//       status: "DISCONNECTED",
//       organizationId,
//       integrationId: existingIntegration?.id || null,
//       disconnectedAt: new Date().toISOString(),
//       warnings,
//     };
//
//     getIO()
//       .to(`org:${organizationId}`)
//       .emit("whatsapp:connection-status", payload);
//
//     return payload;
//   }
//
//   async graphRequest<T = any>(options: GraphRequestOptions): Promise<T> {
//     const config = getMetaWhatsAppConfig();
//     const accessToken = options.accessTokenOverride || config.accessToken;
//     if (!accessToken) {
//       throw new AppError(
//         ErrorCode.SERVICE_UNAVAILABLE,
//         "WhatsApp Cloud API access token is not configured.",
//         503
//       );
//     }
//
//     const method = (options.method || "GET").toUpperCase() as Method;
//     const url = options.absoluteUrl
//       ? options.absoluteUrl
//       : `${config.baseUrl}/${config.apiVersion}/${(options.path || "").replace(/^\/+/, "")}`;
//
//     const maxRetries = options.maxRetries ?? config.maxRetries;
//     let attempt = 0;
//
//     while (true) {
//       try {
//         const headers: Record<string, string> = {
//           Authorization: `Bearer ${accessToken}`,
//           ...(options.headers || {}),
//         };
//
//         if (
//           !headers["Content-Type"] &&
//           options.data !== undefined &&
//           !(options.data instanceof FormData)
//         ) {
//           headers["Content-Type"] = "application/json";
//         }
//
//         const response = await axios.request<T>({
//           method,
//           url,
//           params: options.params,
//           data: options.data,
//           headers,
//           responseType: options.responseType,
//           maxBodyLength: Infinity,
//           maxContentLength: Infinity,
//         });
//
//         return response.data;
//       } catch (err) {
//         const normalized = normalizeMetaGraphError(err);
//         if (attempt < maxRetries && normalized.isTransient) {
//           attempt += 1;
//           const delayMs = config.retryBaseDelayMs * Math.pow(2, attempt - 1);
//           logger.warn(
//             {
//               attempt,
//               maxRetries,
//               delayMs,
//               status: normalized.status,
//               code: normalized.code,
//               fbtraceId: normalized.fbtraceId,
//             },
//             "Retrying transient Meta WhatsApp Graph API request"
//           );
//           await sleep(delayMs);
//           continue;
//         }
//
//         throw err;
//       }
//     }
//   }
//
//   async paginateGraphEdge<T = any>(
//     path: string,
//     params: Record<string, unknown> = {},
//     maxPages = 10,
//     accessTokenOverride?: string
//   ): Promise<T[]> {
//     const items: T[] = [];
//     let afterCursor: string | undefined;
//     let page = 0;
//
//     while (page < maxPages) {
//       page += 1;
//       const response = await this.graphRequest<{
//         data?: T[];
//         paging?: {
//           cursors?: { after?: string };
//           next?: string;
//         };
//       }>({
//         method: "GET",
//         path,
//         params: {
//           limit: 100,
//           ...params,
//           ...(afterCursor ? { after: afterCursor } : {}),
//         },
//         accessTokenOverride,
//       });
//
//       if (Array.isArray(response?.data)) {
//         items.push(...response.data);
//       }
//
//       const nextAfter = response?.paging?.cursors?.after;
//       const hasNext = Boolean(response?.paging?.next && nextAfter);
//       if (!hasNext || nextAfter === afterCursor) {
//         break;
//       }
//       afterCursor = nextAfter;
//     }
//
//     return items;
//   }
//
//   async resolveCrmEntitiesForPhone(organizationId: string, rawPhone: string) {
//     const candidates = buildPhoneLookupCandidates(rawPhone);
//     if (candidates.length === 0) {
//       return {
//         lead: null,
//         contact: null,
//         activeDeal: null,
//       };
//     }
//
//     const [existingLead, existingContact] = await Promise.all([
//       prisma.lead.findFirst({
//         where: {
//           organizationId,
//           phone: { in: candidates },
//         },
//       }),
//       prisma.contact.findFirst({
//         where: {
//           organizationId,
//           phone: { in: candidates },
//         },
//       }),
//     ]);
//
//     const activeDeal = existingContact
//       ? await prisma.deal.findFirst({
//           where: {
//             contactId: existingContact.id,
//             organizationId,
//             stage: {
//               notIn: ["WON", "LOST"],
//             },
//           },
//           orderBy: {
//             createdAt: "desc",
//           },
//         })
//       : null;
//
//     return {
//       lead: existingLead,
//       contact: existingContact,
//       activeDeal,
//     };
//   }
//
//   async getPhoneNumberDetails(
//     phoneNumberIdOverride?: string,
//     accessTokenOverride?: string,
//     organizationId?: string
//   ) {
//     const resolved = organizationId
//       ? await this.resolveOrganizationCredentials(organizationId)
//       : undefined;
//     const config = getMetaWhatsAppConfig();
//     const phoneNumberId =
//       phoneNumberIdOverride ||
//       resolved?.phoneNumberId ||
//       config.phoneNumberId;
//     const accessToken =
//       accessTokenOverride || resolved?.accessToken || config.accessToken;
//
//     if (!phoneNumberId || !accessToken) {
//       throw new AppError(
//         ErrorCode.SERVICE_UNAVAILABLE,
//         "WhatsApp is not configured on this environment.",
//         503
//       );
//     }
//
//     const data = await this.graphRequest<Record<string, any>>({
//       method: "GET",
//       path: `${phoneNumberId}`,
//       params: {
//         fields:
//           "id,verified_name,code_verification_status,quality_rating,platform_type,throughput,display_phone_number,name_status,account_mode",
//       },
//       accessTokenOverride: accessToken,
//     });
//
//     return {
//       phoneNumberId: data.id || phoneNumberId,
//       displayPhoneNumber: data.display_phone_number,
//       verifiedName: data.verified_name,
//       codeVerificationStatus: data.code_verification_status,
//       qualityRating: data.quality_rating,
//       platformType: data.platform_type,
//       throughput: data.throughput,
//       nameStatus: data.name_status,
//       accountMode: data.account_mode,
//       coexistenceEligible:
//         typeof data.platform_type === "string" &&
//         data.platform_type.toUpperCase().includes("SMB"),
//     };
//   }
//
//   async listPhoneNumbers(wabaIdOverride?: string, organizationId?: string) {
//     const resolved = organizationId
//       ? await this.resolveOrganizationCredentials(organizationId)
//       : undefined;
//     const config = getMetaWhatsAppConfig();
//     const wabaId =
//       wabaIdOverride ||
//       resolved?.businessAccountId ||
//       config.businessAccountId;
//     const accessToken = resolved?.accessToken || config.accessToken;
//     const phoneNumberId = resolved?.phoneNumberId || config.phoneNumberId;
//
//     if (wabaId) {
//       const numbers = await this.paginateGraphEdge<Record<string, any>>(
//         `${wabaId}/phone_numbers`,
//         {
//           fields:
//             "id,display_phone_number,verified_name,quality_rating,code_verification_status,platform_type,throughput,account_mode",
//         },
//         10,
//         accessToken
//       );
//
//       return numbers.map((item) => ({
//         phoneNumberId: item.id,
//         displayPhoneNumber: item.display_phone_number,
//         verifiedName: item.verified_name,
//         codeVerificationStatus: item.code_verification_status,
//         qualityRating: item.quality_rating,
//         platformType: item.platform_type,
//         throughput: item.throughput,
//         accountMode: item.account_mode,
//       }));
//     }
//
//     if (phoneNumberId) {
//       const single = await this.getPhoneNumberDetails(
//         phoneNumberId,
//         accessToken
//       );
//       return [single];
//     }
//
//     throw new AppError(
//       ErrorCode.SERVICE_UNAVAILABLE,
//       "Neither WHATSAPP_BUSINESS_ACCOUNT_ID nor WHATSAPP_PHONE_NUMBER_ID is configured.",
//       503
//     );
//   }
//
//   async getSubscribedApps(
//     wabaIdOverride?: string,
//     accessTokenOverride?: string,
//     organizationId?: string
//   ) {
//     const resolved = organizationId
//       ? await this.resolveOrganizationCredentials(organizationId)
//       : undefined;
//     const config = getMetaWhatsAppConfig();
//     const wabaId =
//       wabaIdOverride ||
//       resolved?.businessAccountId ||
//       config.businessAccountId;
//     const accessToken =
//       accessTokenOverride || resolved?.accessToken || config.accessToken;
//
//     if (!wabaId) {
//       return {
//         configured: false,
//         apps: [],
//         reason: "WHATSAPP_BUSINESS_ACCOUNT_ID is not configured.",
//       };
//     }
//
//     const response = await this.graphRequest<{ data?: any[] }>({
//       method: "GET",
//       path: `${wabaId}/subscribed_apps`,
//       accessTokenOverride: accessToken,
//     });
//
//     return {
//       configured: true,
//       wabaId,
//       apps: response?.data ?? [],
//     };
//   }
//
//   async subscribeAppToWaba(wabaIdOverride?: string, organizationId?: string) {
//     const resolved = organizationId
//       ? await this.resolveOrganizationCredentials(organizationId)
//       : undefined;
//     const config = getMetaWhatsAppConfig();
//     const wabaId =
//       wabaIdOverride ||
//       resolved?.businessAccountId ||
//       config.businessAccountId;
//     const accessToken = resolved?.accessToken || config.accessToken;
//
//     if (!wabaId) {
//       throw AppError.badRequest(
//         "WHATSAPP_BUSINESS_ACCOUNT_ID is required to subscribe app webhooks on the WABA."
//       );
//     }
//
//     const response = await this.graphRequest<{ success?: boolean }>({
//       method: "POST",
//       path: `${wabaId}/subscribed_apps`,
//       accessTokenOverride: accessToken,
//     });
//
//     return {
//       success: Boolean(response?.success ?? true),
//       wabaId,
//     };
//   }
//
//   async getAccountOverview(organizationId?: string) {
//     const resolved = organizationId
//       ? await this.resolveOrganizationCredentials(organizationId)
//       : undefined;
//     const config = getMetaWhatsAppConfig();
//     const accessToken = resolved?.accessToken || config.accessToken;
//     const phoneNumberId = resolved?.phoneNumberId || config.phoneNumberId;
//     const businessAccountId =
//       resolved?.businessAccountId || config.businessAccountId;
//
//     if (!accessToken || (!phoneNumberId && !businessAccountId)) {
//       throw new AppError(
//         ErrorCode.SERVICE_UNAVAILABLE,
//         "WhatsApp is not configured on this environment.",
//         503
//       );
//     }
//
//     let wabaDetails: Record<string, any> | null = null;
//     let subscribedApps: any[] = [];
//     const warnings: string[] = [];
//
//     if (businessAccountId) {
//       try {
//         wabaDetails = await this.graphRequest<Record<string, any>>({
//           method: "GET",
//           path: `${businessAccountId}`,
//           params: {
//             fields:
//               "id,name,currency,timezone_id,message_template_namespace,account_review_status",
//           },
//           accessTokenOverride: accessToken,
//         });
//       } catch (err) {
//         const normalized = normalizeMetaGraphError(err);
//         warnings.push(`Failed to fetch WABA metadata: ${normalized.message}`);
//       }
//
//       try {
//         const subResult = await this.getSubscribedApps(
//           businessAccountId,
//           accessToken
//         );
//         subscribedApps = subResult.apps;
//       } catch (err) {
//         const normalized = normalizeMetaGraphError(err);
//         warnings.push(
//           `Failed to fetch WABA subscribed apps: ${normalized.message}`
//         );
//       }
//     } else {
//       warnings.push(
//         "WHATSAPP_BUSINESS_ACCOUNT_ID is not set; WABA-level metadata and template sync require WHATSAPP_BUSINESS_ACCOUNT_ID."
//       );
//     }
//
//     const phoneNumbers = await this.listPhoneNumbers(
//       businessAccountId,
//       organizationId
//     );
//
//     return {
//       connectionSource: resolved?.source || "ENVIRONMENT",
//       businessAccountId: businessAccountId ?? null,
//       waba: wabaDetails,
//       phoneNumbers,
//       subscribedApps,
//       warnings,
//     };
//   }
//
//   private mapMetaTemplateStatus(metaStatus?: string): string {
//     const upper = (metaStatus || "").toUpperCase();
//     if (upper === "APPROVED") return "APPROVED";
//     if (upper === "PENDING" || upper === "IN_APPEAL") return "PENDING";
//     if (upper === "REJECTED" || upper === "DISABLED") return "REJECTED";
//     if (upper === "PAUSED" || upper === "LIMIT_EXCEEDED") return "INACTIVE";
//     return "ACTIVE";
//   }
//
//   private extractTemplateBodyFromComponents(components?: any[]): string {
//     if (!Array.isArray(components) || components.length === 0) {
//       return "";
//     }
//     const bodyComponent = components.find(
//       (c) => typeof c?.type === "string" && c.type.toUpperCase() === "BODY"
//     );
//     if (bodyComponent?.text) {
//       return String(bodyComponent.text);
//     }
//     const texts = components
//       .map((c) => c?.text)
//       .filter((t): t is string => typeof t === "string" && t.trim().length > 0);
//     return texts.join("\n");
//   }
//
//   async syncTemplatesFromMeta(organizationId: string, wabaIdOverride?: string) {
//     const resolved = await this.resolveOrganizationCredentials(organizationId);
//     const config = getMetaWhatsAppConfig();
//     const accessToken = resolved.accessToken || config.accessToken;
//     const wabaId =
//       wabaIdOverride ||
//       resolved.businessAccountId ||
//       config.businessAccountId;
//
//     if (!accessToken) {
//       throw new AppError(
//         ErrorCode.SERVICE_UNAVAILABLE,
//         "WhatsApp is not configured on this environment.",
//         503
//       );
//     }
//
//     if (!wabaId) {
//       throw AppError.badRequest(
//         "WHATSAPP_BUSINESS_ACCOUNT_ID is required to synchronize templates from Meta."
//       );
//     }
//
//     const metaTemplates = await this.paginateGraphEdge<Record<string, any>>(
//       `${wabaId}/message_templates`,
//       {
//         fields: "id,name,status,category,language,components",
//       },
//       10,
//       accessToken
//     );
//
//     let created = 0;
//     let updated = 0;
//     const syncedTemplates: any[] = [];
//
//     for (const remote of metaTemplates) {
//       const name = typeof remote.name === "string" ? remote.name.trim() : "";
//       if (!name) continue;
//
//       const language =
//         typeof remote.language === "string" && remote.language.trim()
//           ? remote.language.trim()
//           : "en_US";
//       const category =
//         typeof remote.category === "string" && remote.category.trim()
//           ? remote.category.trim().toUpperCase()
//           : "MARKETING";
//       const status = this.mapMetaTemplateStatus(remote.status);
//       const body =
//         this.extractTemplateBodyFromComponents(remote.components) ||
//         `[Meta Template: ${name}]`;
//
//       const existing = await prisma.whatsAppTemplate.findFirst({
//         where: {
//           organizationId,
//           name,
//           language,
//         },
//       });
//
//       if (existing) {
//         const record = await prisma.whatsAppTemplate.update({
//           where: { id: existing.id },
//           data: {
//             body,
//             category,
//             status,
//           },
//         });
//         updated += 1;
//         syncedTemplates.push(record);
//       } else {
//         const record = await prisma.whatsAppTemplate.create({
//           data: {
//             organizationId,
//             name,
//             body,
//             category,
//             language,
//             status,
//           },
//         });
//         created += 1;
//         syncedTemplates.push(record);
//       }
//     }
//
//     return {
//       wabaId,
//       totalFetchedFromMeta: metaTemplates.length,
//       created,
//       updated,
//       templates: syncedTemplates,
//     };
//   }
//
//   async requestCoexistenceSync(
//     syncType: "history" | "smb_app_state_sync",
//     phoneNumberIdOverride?: string,
//     accessTokenOverride?: string,
//     organizationId?: string
//   ) {
//     const resolved = organizationId
//       ? await this.resolveOrganizationCredentials(organizationId)
//       : undefined;
//     const config = getMetaWhatsAppConfig();
//     const phoneNumberId =
//       phoneNumberIdOverride ||
//       resolved?.phoneNumberId ||
//       config.phoneNumberId;
//     const accessToken =
//       accessTokenOverride || resolved?.accessToken || config.accessToken;
//
//     if (!phoneNumberId || !accessToken) {
//       throw new AppError(
//         ErrorCode.SERVICE_UNAVAILABLE,
//         "WhatsApp is not configured on this environment.",
//         503
//       );
//     }
//
//     const response = await this.graphRequest<Record<string, any>>({
//       method: "POST",
//       path: `${phoneNumberId}/smb_app_data`,
//       data: {
//         messaging_product: "whatsapp",
//         sync_type: syncType,
//       },
//       accessTokenOverride: accessToken,
//     });
//
//     return {
//       success: true,
//       phoneNumberId,
//       syncType,
//       requestId: response?.request_id ?? null,
//       raw: response,
//     };
//   }
//
//   async resolveMediaUrl(
//     mediaMetaId: string,
//     accessTokenOverride?: string
//   ): Promise<{
//     url?: string;
//     mimeType?: string;
//     sha256?: string;
//     fileSize?: number;
//   }> {
//     const data = await this.graphRequest<Record<string, any>>({
//       method: "GET",
//       path: `${mediaMetaId}`,
//       accessTokenOverride,
//     });
//
//     return {
//       url: data?.url,
//       mimeType: data?.mime_type,
//       sha256: data?.sha256,
//       fileSize: data?.file_size,
//     };
//   }
//
//   async sendOutboundMessage(
//     organizationId: string,
//     input: {
//       to: string;
//       message?: string;
//       mediaType?: SupportedWhatsAppMediaType;
//       mediaUrl?: string;
//       mediaCaption?: string;
//     },
//     options: { userId?: string } = {}
//   ) {
//     const resolved = await this.resolveOrganizationCredentials(organizationId);
//     const config = getMetaWhatsAppConfig();
//     const phoneNumberId = resolved.phoneNumberId || config.phoneNumberId;
//     const accessToken = resolved.accessToken || config.accessToken;
//
//     const graphMediaType = input.mediaType
//       ? META_MEDIA_TYPE_TO_GRAPH[input.mediaType]
//       : undefined;
//
//     const payload =
//       input.mediaType && input.mediaUrl && graphMediaType
//         ? {
//             messaging_product: "whatsapp",
//             recipient_type: "individual",
//             to: input.to,
//             type: graphMediaType,
//             [graphMediaType]: {
//               link: input.mediaUrl,
//               ...(input.mediaCaption &&
//               input.mediaType !== "STICKER" &&
//               input.mediaType !== "AUDIO"
//                 ? { caption: input.mediaCaption }
//                 : {}),
//             },
//           }
//         : {
//             messaging_product: "whatsapp",
//             recipient_type: "individual",
//             to: input.to,
//             type: "text",
//             text: {
//               body: input.message,
//             },
//           };
//
//     const response = await axios.post(
//       `${config.baseUrl}/${config.apiVersion}/${phoneNumberId}/messages`,
//       payload,
//       {
//         headers: {
//           Authorization: `Bearer ${accessToken}`,
//           "Content-Type": "application/json",
//         },
//       }
//     );
//
//     const metaMessageId: string | undefined = response.data?.messages?.[0]?.id;
//     const outboundMessageText =
//       input.message ?? (input.mediaCaption || `[${input.mediaType || "MEDIA"}]`);
//
//     const persisted = await this.persistOutboundConversationAndMessage({
//       organizationId,
//       to: input.to,
//       metaPhoneNumberId: phoneNumberId,
//       metaMessageId,
//       messageText: outboundMessageText,
//       mediaType: input.mediaType,
//       mediaUrl: input.mediaUrl,
//       mediaCaption: input.mediaCaption,
//       userId: options.userId,
//     });
//
//     getIO().to(`org:${organizationId}`).emit("whatsapp:message", {
//       conversationId: persisted.conversation.id,
//       direction: "OUTBOUND",
//       message: outboundMessageText,
//       mediaType: input.mediaType,
//       mediaUrl: input.mediaUrl,
//       mediaCaption: input.mediaCaption,
//       createdAt: persisted.message.createdAt.toISOString(),
//     });
//
//     return {
//       success: true,
//       metaMessageId,
//       conversationId: persisted.conversation.id,
//       messageId: persisted.message.id,
//     };
//   }
//
//   async sendOutboundTemplate(
//     organizationId: string,
//     input: {
//       to: string;
//       templateName: string;
//       language: string;
//       parameters: string[];
//       messageLabel?: string;
//     },
//     options: { userId?: string } = {}
//   ) {
//     const resolved = await this.resolveOrganizationCredentials(organizationId);
//     const config = getMetaWhatsAppConfig();
//     const phoneNumberId = resolved.phoneNumberId || config.phoneNumberId;
//     const accessToken = resolved.accessToken || config.accessToken;
//
//     const response = await axios.post(
//       `${config.baseUrl}/${config.apiVersion}/${phoneNumberId}/messages`,
//       {
//         messaging_product: "whatsapp",
//         to: input.to,
//         type: "template",
//         template: {
//           name: input.templateName,
//           language: {
//             code: input.language,
//           },
//           components: [
//             {
//               type: "body",
//               parameters: input.parameters.map((value) => ({
//                 type: "text",
//                 text: value,
//               })),
//             },
//           ],
//         },
//       },
//       {
//         headers: {
//           Authorization: `Bearer ${accessToken}`,
//           "Content-Type": "application/json",
//         },
//       }
//     );
//
//     const metaMessageId: string | undefined = response.data?.messages?.[0]?.id;
//     const templateMessageText =
//       input.messageLabel || `Template: ${input.templateName}`;
//
//     const persisted = await this.persistOutboundConversationAndMessage({
//       organizationId,
//       to: input.to,
//       metaPhoneNumberId: phoneNumberId,
//       metaMessageId,
//       messageText: templateMessageText,
//       userId: options.userId,
//     });
//
//     return {
//       success: true,
//       metaMessageId,
//       conversationId: persisted.conversation.id,
//       messageId: persisted.message.id,
//     };
//   }
//
//   async persistOutboundConversationAndMessage(params: {
//     organizationId: string;
//     to: string;
//     metaPhoneNumberId?: string;
//     metaMessageId?: string;
//     messageText: string;
//     mediaType?: SupportedWhatsAppMediaType;
//     mediaUrl?: string;
//     mediaCaption?: string;
//     userId?: string;
//   }) {
//     const {
//       organizationId,
//       to,
//       metaPhoneNumberId,
//       metaMessageId,
//       messageText,
//       mediaType,
//       mediaUrl,
//       mediaCaption,
//       userId,
//     } = params;
//
//     const crmEntities = await this.resolveCrmEntitiesForPhone(organizationId, to);
//
//     let conversation = await prisma.whatsAppConversation.findFirst({
//       where: {
//         phoneNumber: to,
//         organizationId,
//       },
//     });
//
//     if (!conversation) {
//       conversation = await prisma.whatsAppConversation.create({
//         data: {
//           organizationId,
//           phoneNumber: to,
//           metaPhoneNumberId,
//           leadId: crmEntities.lead?.id,
//           contactId: crmEntities.contact?.id,
//           dealId: crmEntities.activeDeal?.id,
//         },
//       });
//     } else {
//       conversation = await prisma.whatsAppConversation.update({
//         where: { id: conversation.id },
//         data: {
//           metaPhoneNumberId: metaPhoneNumberId ?? conversation.metaPhoneNumberId,
//           leadId: conversation.leadId ?? crmEntities.lead?.id,
//           contactId: conversation.contactId ?? crmEntities.contact?.id,
//           dealId: conversation.dealId ?? crmEntities.activeDeal?.id,
//         },
//       });
//     }
//
//     const createdMessage = await prisma.whatsAppMessage.create({
//       data: {
//         conversationId: conversation.id,
//         direction: "OUTBOUND",
//         message: messageText,
//         metaId: metaMessageId,
//         mediaType: mediaType as any,
//         mediaUrl,
//         mediaCaption,
//       },
//     });
//
//     try {
//       await activityCaptureService.captureActivity({
//         organizationId,
//         createdById: userId,
//         channel: "WHATSAPP",
//         source: "META_WHATSAPP",
//         externalId: metaMessageId || createdMessage.id,
//         leadId: conversation.leadId || crmEntities.lead?.id || undefined,
//         contactId: conversation.contactId || crmEntities.contact?.id || undefined,
//         dealId: conversation.dealId || crmEntities.activeDeal?.id || undefined,
//         payload: {
//           metaMessageId: metaMessageId || undefined,
//           messageId: createdMessage.id,
//           from: metaPhoneNumberId || "WHATSAPP_BUSINESS",
//           to,
//           direction: "OUTBOUND",
//           text: messageText,
//           mediaUrl: mediaUrl || null,
//           occurredAt: createdMessage.createdAt,
//         },
//       });
//     } catch (captureErr) {
//       logger.warn(
//         { err: captureErr, conversationId: conversation.id, metaMessageId },
//         "Failed to capture outbound WhatsApp message in ActivityCapture pipeline"
//       );
//     }
//
//     return {
//       conversation,
//       message: createdMessage,
//     };
//   }
//
//   extractIncomingMessageContent(incomingMessage: Record<string, any>): {
//     text: string;
//     mediaType?: SupportedWhatsAppMediaType;
//     mediaMetaId?: string;
//     mediaMimeType?: string;
//     mediaCaption?: string;
//   } {
//     const messageType =
//       typeof incomingMessage?.type === "string"
//         ? incomingMessage.type.toLowerCase()
//         : "text";
//
//     const mappedMedia = GRAPH_MEDIA_TYPE_TO_ENUM[messageType];
//     if (mappedMedia) {
//       const mediaObj = incomingMessage?.[messageType] || {};
//       const caption =
//         typeof mediaObj.caption === "string" ? mediaObj.caption : undefined;
//       return {
//         text: caption ?? "",
//         mediaType: mappedMedia,
//         mediaMetaId: mediaObj.id,
//         mediaMimeType: mediaObj.mime_type,
//         mediaCaption: caption,
//       };
//     }
//
//     if (messageType === "text") {
//       return {
//         text: incomingMessage?.text?.body ?? "",
//       };
//     }
//
//     if (messageType === "button") {
//       return {
//         text:
//           incomingMessage?.button?.text ||
//           incomingMessage?.button?.payload ||
//           "[Button reply]",
//       };
//     }
//
//     if (messageType === "interactive") {
//       const interactive = incomingMessage?.interactive || {};
//       const replyTitle =
//         interactive?.button_reply?.title ||
//         interactive?.list_reply?.title ||
//         interactive?.nfm_reply?.body;
//       const replyDesc = interactive?.list_reply?.description;
//       return {
//         text: replyTitle
//           ? replyDesc
//             ? `${replyTitle} - ${replyDesc}`
//             : String(replyTitle)
//           : "[Interactive reply]",
//       };
//     }
//
//     if (messageType === "location") {
//       const loc = incomingMessage?.location || {};
//       const label = [loc.name, loc.address].filter(Boolean).join(", ");
//       const coords =
//         loc.latitude !== undefined && loc.longitude !== undefined
//           ? `(${loc.latitude}, ${loc.longitude})`
//           : "";
//       return {
//         text: `[Location] ${[label, coords].filter(Boolean).join(" ") || "Shared location"}`,
//       };
//     }
//
//     if (messageType === "contacts") {
//       const firstContact = Array.isArray(incomingMessage?.contacts)
//         ? incomingMessage.contacts[0]
//         : null;
//       const formattedName = firstContact?.name?.formatted_name || "Contact card";
//       return {
//         text: `[Contact] ${formattedName}`,
//       };
//     }
//
//     if (messageType === "reaction") {
//       const emoji = incomingMessage?.reaction?.emoji || "👍";
//       return {
//         text: `[Reaction] ${emoji}`,
//       };
//     }
//
//     return {
//       text: incomingMessage?.text?.body ?? "",
//     };
//   }
//
//   async resolveOrganizationForPhoneNumberId(
//     metaPhoneNumberId: string,
//     wabaId?: string
//   ): Promise<string | null> {
//     if ((prisma as any).integration?.findMany) {
//       try {
//         const integrations = await prisma.integration.findMany({
//           where: {
//             provider: IntegrationProvider.META_WHATSAPP as any,
//             enabled: true,
//           },
//           select: {
//             organizationId: true,
//             config: true,
//           },
//         });
//
//         for (const integ of integrations) {
//           const cfg = (integ.config as Record<string, any>) || {};
//           if (
//             (metaPhoneNumberId && cfg.phoneNumberId === metaPhoneNumberId) ||
//             (wabaId && (cfg.wabaId === wabaId || cfg.businessAccountId === wabaId))
//           ) {
//             return integ.organizationId;
//           }
//         }
//       } catch {
//         // Ignore if mocked or table unavailable
//       }
//     }
//
//     const existingConversation = await prisma.whatsAppConversation.findFirst({
//       where: {
//         metaPhoneNumberId,
//       },
//       select: {
//         organizationId: true,
//       },
//     });
//
//     if (existingConversation?.organizationId) {
//       return existingConversation.organizationId;
//     }
//
//     const fallbackOrg = await prisma.organization.findFirst({
//       select: { id: true },
//     });
//
//     return fallbackOrg?.id ?? null;
//   }
//
//   async processStatusEvents(
//     statuses: any[],
//     metaPhoneNumberId?: string
//   ): Promise<{ processed: number; matched: number }> {
//     let processed = 0;
//     let matched = 0;
//
//     for (const statusEvent of statuses) {
//       processed += 1;
//       const statusMetaId =
//         typeof statusEvent?.id === "string" ? statusEvent.id : undefined;
//       const statusValue =
//         typeof statusEvent?.status === "string"
//           ? statusEvent.status.toUpperCase()
//           : "UNKNOWN";
//       if (!statusMetaId) continue;
//
//       const existingMsg = await prisma.whatsAppMessage.findFirst({
//         where: { metaId: statusMetaId },
//       });
//
//       if (!existingMsg) continue;
//       matched += 1;
//
//       const conversation = await prisma.whatsAppConversation.findFirst({
//         where: { id: existingMsg.conversationId },
//         select: { id: true, organizationId: true, phoneNumber: true },
//       });
//
//       if (conversation?.organizationId) {
//         getIO()
//           .to(`org:${conversation.organizationId}`)
//           .emit("whatsapp:message-status", {
//             conversationId: conversation.id,
//             messageId: existingMsg.id,
//             metaId: statusMetaId,
//             recipientId: statusEvent?.recipient_id || conversation.phoneNumber,
//             status: statusValue,
//             timestamp: statusEvent?.timestamp || null,
//             metaPhoneNumberId: metaPhoneNumberId || null,
//             errors: Array.isArray(statusEvent?.errors)
//               ? statusEvent.errors
//               : undefined,
//           });
//       }
//     }
//
//     return { processed, matched };
//   }
//
//   async processCoexistenceStateSyncEvents(
//     stateSyncEvents: any[],
//     metaPhoneNumberId: string,
//     wabaId?: string
//   ): Promise<{ processed: number }> {
//     const organizationId = await this.resolveOrganizationForPhoneNumberId(
//       metaPhoneNumberId,
//       wabaId
//     );
//     if (!organizationId) return { processed: 0 };
//
//     let processed = 0;
//     for (const item of stateSyncEvents) {
//       if (item?.type !== "contact" || !item?.contact) continue;
//       const action = String(item?.action || "add").toLowerCase();
//       if (action === "remove") continue;
//
//       const rawPhone =
//         item.contact.phone_number || item.contact.wa_id || "";
//       const phoneNumber = normalizeWhatsAppPhone(rawPhone);
//       if (!phoneNumber) continue;
//
//       const customerName: string | undefined =
//         item.contact.full_name || item.contact.first_name || undefined;
//
//       const crmEntities = await this.resolveCrmEntitiesForPhone(
//         organizationId,
//         phoneNumber
//       );
//
//       let leadId = crmEntities.lead?.id;
//       if (!leadId && !crmEntities.contact?.id) {
//         try {
//           const createdLead = await prisma.lead.create({
//             data: {
//               organizationId,
//               name: customerName || `WhatsApp ${phoneNumber}`,
//               phone: phoneNumber,
//               source: "WHATSAPP_COEXISTENCE",
//               status: "NEW",
//               score: 50,
//             },
//           });
//           leadId = createdLead.id;
//         } catch {
//           const existingLead = await prisma.lead.findFirst({
//             where: {
//               organizationId,
//               phone: { in: buildPhoneLookupCandidates(phoneNumber) },
//               deletedAt: null,
//             },
//             select: { id: true },
//           });
//           leadId = existingLead?.id;
//         }
//       }
//
//       await prisma.whatsAppConversation.upsert({
//         where: {
//           organizationId_phoneNumber: { organizationId, phoneNumber },
//         },
//         create: {
//           organizationId,
//           phoneNumber,
//           customerName,
//           metaPhoneNumberId,
//           leadId,
//           contactId: crmEntities.contact?.id,
//           dealId: crmEntities.activeDeal?.id,
//         },
//         update: {
//           customerName: customerName ?? undefined,
//           metaPhoneNumberId: metaPhoneNumberId || undefined,
//           leadId: leadId ?? undefined,
//           contactId: crmEntities.contact?.id ?? undefined,
//           dealId: crmEntities.activeDeal?.id ?? undefined,
//         },
//       });
//       processed += 1;
//     }
//
//     if (processed > 0) {
//       getIO()
//         .to(`org:${organizationId}`)
//         .emit("whatsapp:coexistence:contacts-synced", {
//           organizationId,
//           processed,
//         });
//     }
//
//     return { processed };
//   }
//
//   async processSingleWebhookMessage(params: {
//     incomingMessage: Record<string, any>;
//     contacts?: any[];
//     metaPhoneNumberId: string;
//     wabaId?: string;
//     directionOverride?: "INBOUND" | "OUTBOUND";
//     isCoexistenceEchoOrHistory?: boolean;
//   }) {
//     const {
//       incomingMessage,
//       contacts,
//       metaPhoneNumberId,
//       wabaId,
//       directionOverride,
//       isCoexistenceEchoOrHistory = false,
//     } = params;
//
//     const direction = directionOverride || "INBOUND";
//     const phoneNumber: string | undefined =
//       direction === "OUTBOUND"
//         ? incomingMessage?.to || incomingMessage?.recipient_id
//         : incomingMessage?.from;
//
//     const matchingContactProfile = Array.isArray(contacts)
//       ? contacts.find((c) => c?.wa_id === phoneNumber) || contacts[0]
//       : undefined;
//     const customerName: string | undefined =
//       matchingContactProfile?.profile?.name;
//
//     const metaId: string | undefined = incomingMessage?.id;
//
//     if (!phoneNumber) {
//       return {
//         status: 400 as const,
//         body: {
//           success: false,
//           message: "phone number missing",
//         },
//       };
//     }
//
//     if (!metaPhoneNumberId) {
//       return {
//         status: 400 as const,
//         body: {
//           success: false,
//           message: "phone_number_id not found in webhook payload",
//         },
//       };
//     }
//
//     if (!metaId) {
//       return {
//         status: 400 as const,
//         body: {
//           success: false,
//           message: "message id missing from webhook payload",
//         },
//       };
//     }
//
//     const organizationId = await this.resolveOrganizationForPhoneNumberId(
//       metaPhoneNumberId,
//       wabaId
//     );
//
//     if (!organizationId) {
//       return {
//         status: 400 as const,
//         body: {
//           success: false,
//           message:
//             "Webhook received for unknown WhatsApp phone number, and no organizations found in DB",
//         },
//       };
//     }
//
//     const existingMessage = await prisma.whatsAppMessage.findFirst({
//       where: { metaId },
//     });
//
//     if (existingMessage) {
//       return {
//         status: 200 as const,
//         body: {
//           success: true,
//           duplicate: true,
//         },
//       };
//     }
//
//     const extracted = this.extractIncomingMessageContent(incomingMessage);
//     const message = extracted.text;
//     const mediaType = extracted.mediaType;
//     const mediaMetaId = extracted.mediaMetaId;
//     const mediaMimeType = extracted.mediaMimeType;
//     const mediaCaption = extracted.mediaCaption;
//
//     const existingLead = await prisma.lead.findFirst({
//       where: {
//         phone: phoneNumber,
//         organizationId,
//       },
//     });
//
//     const existingContact = await prisma.contact.findFirst({
//       where: {
//         phone: phoneNumber,
//         organizationId,
//       },
//     });
//
//     const activeDeal = existingContact
//       ? await prisma.deal.findFirst({
//           where: {
//             contactId: existingContact.id,
//             organizationId,
//             stage: {
//               notIn: ["WON", "LOST"],
//             },
//           },
//           orderBy: {
//             createdAt: "desc",
//           },
//         })
//       : null;
//
//     const conversation = await prisma.whatsAppConversation.upsert({
//       where: { organizationId_phoneNumber: { organizationId, phoneNumber } },
//       create: {
//         organizationId,
//         phoneNumber,
//         customerName,
//         leadId: existingLead?.id,
//         contactId: existingContact?.id,
//         dealId: activeDeal?.id,
//         metaPhoneNumberId,
//       },
//       update: {
//         customerName: customerName ?? undefined,
//         metaPhoneNumberId: metaPhoneNumberId ?? undefined,
//         leadId: existingLead?.id,
//         contactId: existingContact?.id,
//         dealId: activeDeal?.id,
//       },
//     });
//
//     let leadId = existingLead?.id;
//
//     if (direction === "INBOUND" && !existingLead && !existingContact) {
//       logger.info(
//         {
//           phoneNumber,
//           organizationId,
//           customerName,
//           message: message?.substring(0, 100),
//         },
//         "Creating new lead from WhatsApp webhook"
//       );
//
//       let leadName = customerName || phoneNumber || "WhatsApp Lead";
//       const leadSource = "WHATSAPP";
//       let city: string | undefined;
//       let aiExtractionResult: any = null;
//
//       if (message) {
//         try {
//           const extraction =
//             await whatsappLeadExtractionService.extractLeadFromMessage(
//               message,
//               phoneNumber
//             );
//           if (extraction?.isPotentialLead && extraction.confidence >= 0.75) {
//             aiExtractionResult = extraction;
//             leadName = extraction.extractedData.name || leadName;
//             city = extraction.extractedData.city || undefined;
//           }
//         } catch (aiErr) {
//           logger.warn(
//             { err: aiErr, phoneNumber },
//             "AI extraction failed, proceeding with default lead creation"
//           );
//         }
//       }
//
//       const result = await prisma.$transaction(async (tx) => {
//         const existingInTx = await tx.lead.findFirst({
//           where: {
//             organizationId,
//             phone: phoneNumber,
//           },
//           select: {
//             id: true,
//           },
//         });
//
//         const resolvedLead = existingInTx
//           ? existingInTx
//           : await tx.lead.create({
//               data: {
//                 organizationId,
//                 name: leadName,
//                 phone: phoneNumber,
//                 email: null,
//                 company: null,
//                 source: leadSource,
//                 status: "NEW",
//                 city: city || null,
//                 budget: aiExtractionResult?.extractedData?.budget || null,
//               },
//             });
//
//         if (!existingInTx && aiExtractionResult) {
//           await tx.leadActivity.create({
//             data: {
//               leadId: resolvedLead.id,
//               type: "NOTE_ADDED",
//               message:
//                 "🤖 Auto-Detected via WhatsApp AI\n\nExtracted Details:\n- Interest: " +
//                 (aiExtractionResult.extractedData.interest || "N/A") +
//                 "\n- Budget: " +
//                 (aiExtractionResult.extractedData.budget || "N/A") +
//                 "\n- Project: " +
//                 (aiExtractionResult.extractedData.project || "N/A") +
//                 "\n- Timeline: " +
//                 (aiExtractionResult.extractedData.timeline || "N/A"),
//               createdById: undefined,
//               metadata: {
//                 isAiDetected: true,
//                 extractionData: aiExtractionResult.extractedData,
//                 confidence: aiExtractionResult.confidence,
//               },
//             },
//           });
//         }
//
//         await tx.whatsAppConversation.update({
//           where: { id: conversation.id },
//           data: { leadId: resolvedLead.id },
//         });
//
//         return { leadId: resolvedLead.id, isExisting: Boolean(existingInTx) };
//       });
//
//       leadId = result.leadId;
//
//       logger.info(
//         {
//           leadId,
//           phoneNumber,
//           source: leadSource,
//           isExisting: result.isExisting,
//         },
//         result.isExisting
//           ? "Lead already existed (race condition handled)"
//           : "New lead created from WhatsApp"
//       );
//     }
//
//     let resolvedMediaUrl: string | undefined;
//     const orgCreds = await this.resolveOrganizationCredentials(organizationId);
//     const config = getMetaWhatsAppConfig();
//     const effectiveToken = orgCreds.accessToken || config.accessToken;
//
//     if (mediaMetaId && effectiveToken) {
//       try {
//         const mediaLookup = await axios.get(
//           `${config.baseUrl}/${config.apiVersion}/${mediaMetaId}`,
//           {
//             headers: {
//               Authorization: `Bearer ${effectiveToken}`,
//             },
//           }
//         );
//         resolvedMediaUrl = mediaLookup.data?.url;
//       } catch (mediaErr) {
//         logger.error(
//           { err: mediaErr, mediaMetaId },
//           "Failed to resolve WhatsApp media URL"
//         );
//       }
//     }
//
//     const createdMessage = await prisma.whatsAppMessage.create({
//       data: {
//         conversationId: conversation.id,
//         direction,
//         message: message || "",
//         metaId,
//         mediaType: mediaType as any,
//         mediaUrl: resolvedMediaUrl,
//         mediaMimeType,
//         mediaCaption,
//       },
//     });
//
//     try {
//       const normalizedText =
//         (message && message.trim()) ||
//         (mediaType ? `[${mediaType}]` : "[WhatsApp message]");
//
//       await activityCaptureService.captureActivity({
//         organizationId,
//         channel: "WHATSAPP",
//         source: "META_WHATSAPP",
//         externalId: metaId,
//         leadId: leadId || conversation.leadId || undefined,
//         contactId: existingContact?.id || conversation.contactId || undefined,
//         dealId: activeDeal?.id || conversation.dealId || undefined,
//         payload: {
//           metaMessageId: metaId,
//           messageId: createdMessage.id,
//           from: direction === "INBOUND" ? phoneNumber : metaPhoneNumberId,
//           to: direction === "INBOUND" ? metaPhoneNumberId : phoneNumber,
//           direction,
//           text: normalizedText,
//           mediaUrl: resolvedMediaUrl || null,
//           occurredAt: createdMessage.createdAt,
//         },
//       });
//     } catch (captureErr) {
//       logger.warn(
//         { err: captureErr, conversationId: conversation.id, metaId },
//         "Failed to capture WhatsApp webhook message in ActivityCapture pipeline"
//       );
//     }
//
//     getIO().to(`org:${organizationId}`).emit("whatsapp:message", {
//       conversationId: conversation.id,
//       direction,
//       message: message || "",
//       mediaType,
//       mediaUrl: resolvedMediaUrl,
//       mediaMimeType,
//       mediaCaption,
//       createdAt: new Date().toISOString(),
//     });
//
//     await prisma.whatsAppConversation.update({
//       where: { id: conversation.id },
//       data: {
//         customerName: customerName ?? conversation.customerName,
//       },
//     });
//
//     if (direction === "INBOUND" && !isCoexistenceEchoOrHistory) {
//       try {
//         await CommunicationNotificationAdapter.notifyWhatsAppReceived({
//           organizationId,
//           messageId: createdMessage.id,
//           conversationId: conversation.id,
//           messagePreview:
//             message || (mediaType ? `[${mediaType}]` : "New message"),
//           senderPhone: phoneNumber,
//           senderName: customerName || conversation.customerName || undefined,
//           assignedToId: conversation.assignedToId || undefined,
//         });
//       } catch (notifErr) {
//         logger.error(
//           { err: notifErr, conversationId: conversation.id },
//           "Failed to dispatch WhatsApp notification"
//         );
//       }
//     }
//
//     logger.info(
//       { conversationId: conversation.id, leadId, phoneNumber, direction },
//       "WhatsApp webhook message processed successfully"
//     );
//
//     return {
//       status: 200 as const,
//       body: {
//         success: true,
//         conversationId: conversation.id,
//         leadId,
//         dealId: activeDeal?.id,
//       },
//     };
//   }
//
//   async processWebhookPayload(body: { object?: string; entry?: any[] }) {
//     const entries = Array.isArray(body?.entry) ? body.entry : [];
//     const firstChange = entries[0]?.changes?.[0]?.value;
//
//     const allChanges: Array<{ entryId?: string; field?: string; value: any }> =
//       [];
//     for (const entry of entries) {
//       if (Array.isArray(entry?.changes)) {
//         for (const ch of entry.changes) {
//           if (ch?.value) {
//             allChanges.push({
//               entryId: typeof entry.id === "string" ? entry.id : undefined,
//               field: ch.field,
//               value: ch.value,
//             });
//           }
//         }
//       }
//     }
//
//     if (allChanges.length === 0) {
//       const phoneNumber = firstChange?.messages?.[0]?.from;
//       if (!phoneNumber) {
//         return {
//           status: 400 as const,
//           body: {
//             success: false,
//             message: "phone number missing",
//           },
//         };
//       }
//     }
//
//     let totalStatusEvents = 0;
//     let totalMatchedStatuses = 0;
//     let totalContactsSynced = 0;
//     const messageResults: Array<{ status: number; body: Record<string, any> }> =
//       [];
//     let templateUpdatesProcessed = 0;
//
//     for (const { entryId, field, value: change } of allChanges) {
//       const metaPhoneNumberId: string | undefined =
//         change?.metadata?.phone_number_id;
//       const displayPhone = normalizeWhatsAppPhone(
//         change?.metadata?.display_phone_number
//       );
//
//       if (
//         field === "message_template_status_update" &&
//         change?.message_template_name
//       ) {
//         const mappedStatus = this.mapMetaTemplateStatus(change.event);
//         await prisma.whatsAppTemplate.updateMany({
//           where: {
//             name: String(change.message_template_name),
//           },
//           data: {
//             status: mappedStatus,
//           },
//         });
//         templateUpdatesProcessed += 1;
//         continue;
//       }
//
//       if (Array.isArray(change?.statuses) && change.statuses.length > 0) {
//         const statusSummary = await this.processStatusEvents(
//           change.statuses,
//           metaPhoneNumberId
//         );
//         totalStatusEvents += statusSummary.processed;
//         totalMatchedStatuses += statusSummary.matched;
//       }
//
//       if (Array.isArray(change?.state_sync) && change.state_sync.length > 0) {
//         const stateSyncSummary = await this.processCoexistenceStateSyncEvents(
//           change.state_sync,
//           metaPhoneNumberId || "",
//           entryId
//         );
//         totalContactsSynced += stateSyncSummary.processed;
//       }
//
//       if (Array.isArray(change?.messages) && change.messages.length > 0) {
//         for (const incomingMessage of change.messages) {
//           const res = await this.processSingleWebhookMessage({
//             incomingMessage,
//             contacts: change.contacts,
//             metaPhoneNumberId: metaPhoneNumberId || "",
//             wabaId: entryId,
//             directionOverride: "INBOUND",
//           });
//           messageResults.push(res);
//         }
//       }
//
//       const echoes =
//         change?.smb_message_echoes || change?.message_echoes || [];
//       if (Array.isArray(echoes) && echoes.length > 0) {
//         for (const echoMessage of echoes) {
//           const res = await this.processSingleWebhookMessage({
//             incomingMessage: echoMessage,
//             contacts: change.contacts,
//             metaPhoneNumberId: metaPhoneNumberId || "",
//             wabaId: entryId,
//             directionOverride: "OUTBOUND",
//             isCoexistenceEchoOrHistory: true,
//           });
//           messageResults.push(res);
//         }
//       }
//
//       if (Array.isArray(change?.history) && change.history.length > 0) {
//         for (const historyChunk of change.history) {
//           const threads = Array.isArray(historyChunk?.threads)
//             ? historyChunk.threads
//             : [];
//           for (const thread of threads) {
//             const threadMessages = Array.isArray(thread?.messages)
//               ? thread.messages
//               : [];
//             for (const histMsg of threadMessages) {
//               const fromNormalized = normalizeWhatsAppPhone(histMsg?.from);
//               const isOutbound =
//                 Boolean(histMsg?.from_me) ||
//                 (displayPhone && fromNormalized === displayPhone);
//               const normalizedMsg = isOutbound
//                 ? { ...histMsg, to: histMsg.to || thread?.id }
//                 : { ...histMsg, from: histMsg.from || thread?.id };
//
//               const res = await this.processSingleWebhookMessage({
//                 incomingMessage: normalizedMsg,
//                 contacts: change.contacts,
//                 metaPhoneNumberId: metaPhoneNumberId || "",
//                 wabaId: entryId,
//                 directionOverride: isOutbound ? "OUTBOUND" : "INBOUND",
//                 isCoexistenceEchoOrHistory: true,
//               });
//               messageResults.push(res);
//             }
//           }
//         }
//       }
//
//       if (
//         !change?.statuses?.length &&
//         !change?.state_sync?.length &&
//         !change?.messages?.length &&
//         !echoes?.length &&
//         !change?.history?.length &&
//         field !== "message_template_status_update"
//       ) {
//         const res = await this.processSingleWebhookMessage({
//           incomingMessage: change?.messages?.[0] || {},
//           contacts: change?.contacts,
//           metaPhoneNumberId: metaPhoneNumberId || "",
//           wabaId: entryId,
//           directionOverride: "INBOUND",
//         });
//         messageResults.push(res);
//       }
//     }
//
//     if (
//       messageResults.length === 1 &&
//       totalStatusEvents === 0 &&
//       totalContactsSynced === 0
//     ) {
//       return messageResults[0];
//     }
//
//     if (messageResults.length > 0) {
//       const firstError = messageResults.find((r) => r.status >= 400);
//       if (firstError && messageResults.length === 1) {
//         return firstError;
//       }
//       const lastSuccess =
//         [...messageResults].reverse().find((r) => r.status === 200) ||
//         messageResults[0];
//       return {
//         status: lastSuccess.status,
//         body: {
//           ...lastSuccess.body,
//           processedMessages: messageResults.length,
//           statusEventsProcessed: totalStatusEvents,
//           statusEventsMatched: totalMatchedStatuses,
//           contactsSynced: totalContactsSynced,
//         },
//       };
//     }
//
//     if (totalStatusEvents > 0) {
//       return {
//         status: 200 as const,
//         body: {
//           success: true,
//           statusEvent: true,
//           processedStatuses: totalStatusEvents,
//           matchedStatuses: totalMatchedStatuses,
//         },
//       };
//     }
//
//     if (totalContactsSynced > 0) {
//       return {
//         status: 200 as const,
//         body: {
//           success: true,
//           coexistenceContactSync: true,
//           contactsSynced: totalContactsSynced,
//         },
//       };
//     }
//
//     if (templateUpdatesProcessed > 0) {
//       return {
//         status: 200 as const,
//         body: {
//           success: true,
//           templateStatusUpdate: true,
//           updatedCount: templateUpdatesProcessed,
//         },
//       };
//     }
//
//     return {
//       status: 400 as const,
//       body: {
//         success: false,
//         message: "phone number missing",
//       },
//     };
//   }
//
//   async runDiagnostics(organizationId: string) {
//     const config = getMetaWhatsAppConfig();
//     const resolved = await this.resolveOrganizationCredentials(organizationId);
//
//     const effectivePhoneNumberId =
//       resolved.phoneNumberId || config.phoneNumberId;
//     const effectiveAccessToken = resolved.accessToken || config.accessToken;
//     const effectiveBusinessAccountId =
//       resolved.businessAccountId || config.businessAccountId;
//
//     const envCheck = {
//       hasPhoneNumberId: Boolean(effectivePhoneNumberId),
//       hasAccessToken: Boolean(effectiveAccessToken),
//       hasVerifyToken: Boolean(config.verifyToken),
//       hasBusinessAccountId: Boolean(effectiveBusinessAccountId),
//       hasMetaAppId: Boolean(config.appId),
//       hasMetaAppSecret: Boolean(config.appSecret),
//       hasEmbeddedSignupConfigId: Boolean(config.embeddedSignupConfigId),
//       connectionSource: resolved.source,
//       apiVersion: config.apiVersion,
//     };
//
//     const issues: Array<{
//       severity: "ERROR" | "WARNING" | "INFO";
//       code: string;
//       message: string;
//     }> = [];
//
//     if (!envCheck.hasPhoneNumberId) {
//       issues.push({
//         severity: "ERROR",
//         code: "MISSING_PHONE_NUMBER_ID",
//         message:
//           "No WhatsApp Phone Number ID is configured (via Meta Embedded Signup or WHATSAPP_PHONE_NUMBER_ID).",
//       });
//     }
//     if (!envCheck.hasAccessToken) {
//       issues.push({
//         severity: "ERROR",
//         code: "MISSING_ACCESS_TOKEN",
//         message:
//           "No WhatsApp Access Token is configured (via Meta Embedded Signup or WHATSAPP_ACCESS_TOKEN).",
//       });
//     }
//     if (!envCheck.hasVerifyToken) {
//       issues.push({
//         severity: "WARNING",
//         code: "MISSING_VERIFY_TOKEN",
//         message:
//           "WHATSAPP_VERIFY_TOKEN is not configured; Meta webhook verification (GET /whatsapp/webhook) will reject subscription challenges.",
//       });
//     }
//     if (!envCheck.hasBusinessAccountId) {
//       issues.push({
//         severity: "WARNING",
//         code: "MISSING_BUSINESS_ACCOUNT_ID",
//         message:
//           "WHATSAPP_BUSINESS_ACCOUNT_ID is not configured; WABA template synchronization and subscribed_apps inspection require this ID.",
//       });
//     }
//     if (
//       !envCheck.hasMetaAppId ||
//       !envCheck.hasMetaAppSecret ||
//       !envCheck.hasEmbeddedSignupConfigId
//     ) {
//       issues.push({
//         severity: "INFO",
//         code: "EMBEDDED_SIGNUP_ENV_INCOMPLETE",
//         message:
//           "Meta Embedded Signup (Coexistence onboarding) requires META_APP_ID, META_APP_SECRET, and META_EMBEDDED_SIGNUP_CONFIG_ID.",
//       });
//     }
//
//     let databaseStatus: {
//       healthy: boolean;
//       organizationConversationCount: number;
//       organizationMessageCount: number;
//       organizationTemplateCount: number;
//       error?: string;
//     } = {
//       healthy: false,
//       organizationConversationCount: 0,
//       organizationMessageCount: 0,
//       organizationTemplateCount: 0,
//     };
//
//     try {
//       const [convCount, msgCount, tplCount] = await Promise.all([
//         prisma.whatsAppConversation.count({ where: { organizationId } }),
//         prisma.whatsAppMessage.count({
//           where: { conversation: { organizationId } },
//         }),
//         prisma.whatsAppTemplate.count({ where: { organizationId } }),
//       ]);
//       databaseStatus = {
//         healthy: true,
//         organizationConversationCount: convCount,
//         organizationMessageCount: msgCount,
//         organizationTemplateCount: tplCount,
//       };
//     } catch (dbErr: any) {
//       databaseStatus = {
//         healthy: false,
//         organizationConversationCount: 0,
//         organizationMessageCount: 0,
//         organizationTemplateCount: 0,
//         error: dbErr?.message || "Database query failed",
//       };
//       issues.push({
//         severity: "ERROR",
//         code: "DATABASE_UNREACHABLE",
//         message: "Failed to query WhatsApp tables in database.",
//       });
//     }
//
//     let phoneNumberCheck: {
//       reachable: boolean;
//       phoneNumberId?: string;
//       displayPhoneNumber?: string;
//       verifiedName?: string;
//       qualityRating?: string;
//       platformType?: string;
//       codeVerificationStatus?: string;
//       coexistenceEligible?: boolean;
//       error?: MetaGraphErrorDetails;
//     } = {
//       reachable: false,
//     };
//
//     if (effectivePhoneNumberId && effectiveAccessToken) {
//       try {
//         const details = await this.getPhoneNumberDetails(
//           effectivePhoneNumberId,
//           effectiveAccessToken
//         );
//         phoneNumberCheck = {
//           reachable: true,
//           ...details,
//         };
//       } catch (err) {
//         const normalized = normalizeMetaGraphError(err);
//         phoneNumberCheck = {
//           reachable: false,
//           phoneNumberId: effectivePhoneNumberId,
//           error: normalized,
//         };
//         issues.push({
//           severity: "ERROR",
//           code: "META_PHONE_NUMBER_CHECK_FAILED",
//           message: `Meta Graph API phone number check failed: ${normalized.message}`,
//         });
//       }
//     }
//
//     let wabaCheck: {
//       configured: boolean;
//       reachable: boolean;
//       businessAccountId?: string;
//       subscribedAppsCount?: number;
//       error?: MetaGraphErrorDetails;
//     } = {
//       configured: envCheck.hasBusinessAccountId,
//       reachable: false,
//       businessAccountId: effectiveBusinessAccountId,
//     };
//
//     if (effectiveBusinessAccountId && effectiveAccessToken) {
//       try {
//         const subApps = await this.getSubscribedApps(
//           effectiveBusinessAccountId,
//           effectiveAccessToken
//         );
//         wabaCheck = {
//           configured: true,
//           reachable: true,
//           businessAccountId: effectiveBusinessAccountId,
//           subscribedAppsCount: subApps.apps.length,
//         };
//         if (subApps.apps.length === 0) {
//           issues.push({
//             severity: "WARNING",
//             code: "WABA_NO_SUBSCRIBED_APPS",
//             message:
//               "No apps are subscribed to webhooks on this WABA. Call POST /whatsapp/account/subscribe-webhook or configure webhooks in Meta App Dashboard.",
//           });
//         }
//       } catch (err) {
//         const normalized = normalizeMetaGraphError(err);
//         wabaCheck = {
//           configured: true,
//           reachable: false,
//           businessAccountId: effectiveBusinessAccountId,
//           error: normalized,
//         };
//         issues.push({
//           severity: "WARNING",
//           code: "META_WABA_CHECK_FAILED",
//           message: `Meta Graph API WABA check failed: ${normalized.message}`,
//         });
//       }
//     }
//
//     const overallHealthy =
//       envCheck.hasPhoneNumberId &&
//       envCheck.hasAccessToken &&
//       databaseStatus.healthy &&
//       phoneNumberCheck.reachable;
//
//     return {
//       healthy: overallHealthy,
//       provider: "META_CLOUD_API",
//       connectionSource: resolved.source,
//       environment: envCheck,
//       database: databaseStatus,
//       metaPhoneNumber: phoneNumberCheck,
//       metaBusinessAccount: wabaCheck,
//       capabilities: OFFICIAL_META_WHATSAPP_CAPABILITIES,
//       limitations: OFFICIAL_META_WHATSAPP_LIMITATIONS,
//       issues,
//       checkedAt: new Date().toISOString(),
//     };
//   }
// }
//
// export const metaWhatsAppService = new MetaWhatsAppService();
//

export {};
