import { buildLeadSharePayload } from "./leadShare.service";
import { generateLeadSharePdf } from "../utils/leadPdfGenerator";

export async function exportLeadSharePdf(
  organizationId: string,
  userId: string,
  role: string,
  leadId: string
): Promise<Buffer> {
  const payload = await buildLeadSharePayload(
    organizationId,
    userId,
    role,
    leadId
  );

  return generateLeadSharePdf(payload);
}