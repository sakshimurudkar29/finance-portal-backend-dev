// Temporarily disabled: WhatsApp Web Companion Session & Synchronization Service
// import { prisma } from "../../lib/prisma";
// import { getIO } from "../../lib/socket";
// import { AppError } from "../../shared/error";
// import { logger } from "../../shared/logger";
// import { CredentialVaultService } from "../credentialVault.service";
// import { activityCaptureService } from "../activityCapture/activityCapture.service";
// import { whatsappLeadExtractionService } from "../ai/whatsappLeadExtraction.service";
// import { CommunicationNotificationAdapter } from "../notification/adapters/communicationNotification.adapter";
//
// export class WhatsAppWebService {
//   async getSessionStatus(organizationId: string) {
//     return {
//       organizationId,
//       status: "DISCONNECTED",
//       connected: false,
//     };
//   }
//
//   async initiateConnection(organizationId: string, _userId?: string, _forceNewQr = false) {
//     return this.getSessionStatus(organizationId);
//   }
//
//   async disconnectSession(organizationId: string, _logout = true) {
//     return this.getSessionStatus(organizationId);
//   }
//
//   async restoreActiveSessionsOnBoot(): Promise<void> {
//     return;
//   }
// }
//
// export const whatsappWebService = new WhatsAppWebService();

export {};

