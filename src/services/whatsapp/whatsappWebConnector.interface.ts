// Temporarily disabled: WhatsApp Web Companion Connector Interface
// export type WhatsAppWebConnectionStatus =
//   | "DISCONNECTED"
//   | "INITIALIZING"
//   | "QR_READY"
//   | "AUTHENTICATING"
//   | "CONNECTED"
//   | "RECONNECTING"
//   | "ERROR";
//
// export interface WhatsAppWebInboundEvent {
//   organizationId: string;
//   externalMessageId: string;
//   remoteJid: string;
//   phoneNumber: string;
//   pushName?: string;
//   direction: "INBOUND" | "OUTBOUND";
//   text: string;
//   mediaType?: "IMAGE" | "DOCUMENT" | "AUDIO" | "VIDEO" | "STICKER" | null;
//   mediaUrl?: string | null;
//   mediaCaption?: string | null;
//   timestamp: Date;
//   rawPayload?: Record<string, unknown>;
// }
//
// export interface WhatsAppWebSendMessageInput {
//   organizationId: string;
//   toPhoneNumber: string;
//   message?: string;
//   mediaType?: "IMAGE" | "DOCUMENT" | "AUDIO" | "VIDEO" | "STICKER";
//   mediaUrl?: string;
//   mediaCaption?: string;
// }
//
// export interface WhatsAppWebSendMessageResult {
//   externalMessageId: string;
//   timestamp: Date;
// }
//
// export interface WhatsAppWebConnectorCallbacks {
//   onQrCode: (organizationId: string, qrPayload: string, expiresAt: Date) => Promise<void>;
//   onAuthenticated: (
//     organizationId: string,
//     info: {
//       phoneNumber: string;
//       displayName?: string;
//       deviceJid: string;
//       credentialsBundle: Record<string, unknown>;
//     }
//   ) => Promise<void>;
//   onStatusChange: (
//     organizationId: string,
//     status: WhatsAppWebConnectionStatus,
//     reason?: string
//   ) => Promise<void>;
//   onMessage: (event: WhatsAppWebInboundEvent) => Promise<void>;
// }
//
// export interface IWhatsAppWebConnector {
//   startSession(
//     organizationId: string,
//     restoredCredentials?: Record<string, unknown> | null,
//     callbacks?: WhatsAppWebConnectorCallbacks
//   ): Promise<void>;
//   stopSession(organizationId: string, logout?: boolean): Promise<void>;
//   sendMessage(input: WhatsAppWebSendMessageInput): Promise<WhatsAppWebSendMessageResult>;
//   isSessionTransportActive(organizationId: string): boolean;
// }

export {};

