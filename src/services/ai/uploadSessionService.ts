import { prisma } from "../../lib/prisma";
import csvParser from "csv-parser";
import * as xlsx from "xlsx";
import { Readable } from "stream";
import { runDatasetIntelligence } from "./datasetIntelligenceService";

/**
 * Service to handle the initial upload of a dataset, creating the session,
 * parsing the raw data, and triggering the intelligence pipeline.
 */
export async function handleDatasetUpload(
  fileBuffer: Buffer,
  filename: string,
  organizationId: string,
  userId: string
) {
  // 1. Create a pending AnalysisSession
  const session = await prisma.analysisSession.create({
    data: {
      organizationId,
      userId,
      filename,
      fileType: filename.split('.').pop() || 'unknown',
      fileSize: fileBuffer.length,
      fileUrl: "local_memory", // In production, this would be an S3 URL
      status: "PROCESSING",
    }
  });

  try {
    let parsedRows: any[] = [];
    
    // 2. Parse file based on extension
    if (filename.endsWith(".csv")) {
      const stream = Readable.from(fileBuffer.toString('utf-8'));
      await new Promise<void>((resolve, reject) => {
        stream
          .pipe(csvParser())
          .on("data", (data) => parsedRows.push(data))
          .on("end", resolve)
          .on("error", reject);
      });
    } else if (filename.endsWith(".xlsx") || filename.endsWith(".xls")) {
      const workbook = xlsx.read(fileBuffer, { type: "buffer" });
      const sheetName = workbook.SheetNames[0];
      const sheet = workbook.Sheets[sheetName];
      parsedRows = xlsx.utils.sheet_to_json(sheet);
    } else {
      throw new Error("Unsupported file type. Please upload a CSV or Excel file.");
    }

    if (parsedRows.length === 0) {
      throw new Error("The uploaded file is empty or could not be parsed.");
    }

    // Determine initial column/row count
    const rowCount = parsedRows.length;
    const columns = Object.keys(parsedRows[0]);
    
    // Create base Dataset record
    await prisma.dataset.create({
      data: {
        sessionId: session.id,
        rowCount,
        columnCount: columns.length,
      }
    });

    // 3. Hand off to intelligence service asynchronously to profile and generate insights
    // We do not await this, we return the session ID immediately so the frontend can poll or connect to websocket.
    runDatasetIntelligence(session.id, parsedRows, columns).catch((err) => {
      console.error(`Error running intelligence for session ${session.id}:`, err);
      prisma.analysisSession.update({
        where: { id: session.id },
        data: { status: "FAILED", errorMessage: err.message || "Failed to process intelligence." }
      }).catch(console.error);
    });

    return session;

  } catch (error: any) {
    // Mark session as failed
    await prisma.analysisSession.update({
      where: { id: session.id },
      data: {
        status: "FAILED",
        errorMessage: error.message || "Failed to parse uploaded file."
      }
    });
    throw error;
  }
}
