const pdf = require("pdf-parse");
import { LeadCSVRow } from "../../utils/readCsv";
import { modelRouter } from "../ai/core/modelRouter";
import { AppError } from "../../shared/error";

// Optional: for PPT, if we need it
// import officeParser from "officeparser";

export async function extractLeadsFromUnstructuredFile(
  file: Express.Multer.File
): Promise<LeadCSVRow[]> {
  const extension = file.originalname.split(".").pop()?.toLowerCase();
  
  let extractedText = "";

  try {
    console.log(`[aiExtraction] Received file: ${file.originalname}, Buffer size: ${file.buffer.length}, extension: ${extension}`);
    if (extension === "pdf") {
      const data = await pdf(file.buffer);
      extractedText = data.text;
    } else if (extension === "ppt" || extension === "pptx") {
      // Need a PPT parser. Since officeparser might have issues from buffer,
      // let's try a fallback or assume the user primarily wants PDF.
      // If we use officeParser:
      const officeParser = require('officeparser');
      extractedText = await officeParser.parseOfficeAsync(file.buffer);
    } else {
      throw AppError.badRequest("Unsupported file type for AI extraction.");
    }
  } catch (error: any) {
    throw AppError.badRequest("Failed to extract text from the document. " + error.message);
  }

  if (!extractedText || extractedText.trim() === "") {
    throw AppError.badRequest("No text could be extracted from the document.");
  }

  // --- Heuristic Local Parser ---
  const lines = extractedText.split('\n');
  const parsedLeads: LeadCSVRow[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;

    // Strict heuristic: A lead row MUST contain an email. Phone alone is too loose and matches random numbers.
    const emailMatch = line.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
    
    if (emailMatch) {
      const email = emailMatch[0];
      const phoneMatch = line.match(/(?:\+?\d{1,3}[-.\s]?)?\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4}/);
      let phone = phoneMatch ? phoneMatch[0] : "";
      
      // Remove email and phone from line to extract name/company
      let remainder = line.replace(email, "").replace(phone, "").trim();
      
      // Clean up remainder of random separators
      remainder = remainder.replace(/\|/g, "").replace(/\s{2,}/g, " ").trim();
      
      const parts = remainder.split(" ");
      
      let name = "";
      let company = "";
      
      if (remainder.length > 0) {
        const parts = remainder.split(" ");
        name = parts.slice(0, Math.min(2, parts.length)).join(" ");
        if (parts.length > 2) {
           company = parts.slice(2).join(" ");
        }
      } else {
        // Cells are likely on separate lines (pdf-parse behavior)
        // Name is usually on the line before the email
        if (i > 0) {
          const prevLine = lines[i-1].trim();
          if (prevLine && !prevLine.match(/@/) && prevLine.length < 50) {
             name = prevLine;
          }
        }
        // Phone or Company might be on the line after the email
        if (i + 1 < lines.length) {
          const nextLine = lines[i+1].trim();
          if (nextLine && !nextLine.match(/@/) && nextLine.length < 50) {
            const nextPhoneMatch = nextLine.match(/(?:\+?\d{1,3}[-.\s]?)?\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4}/);
            if (nextPhoneMatch && !phone) {
               phone = nextPhoneMatch[0];
               if (i + 2 < lines.length) {
                  company = lines[i+2].trim();
               }
            } else {
               company = nextLine;
            }
          }
        }
      }

      parsedLeads.push({
        name: name || "Unknown Lead",
        email,
        phone,
        company,
        status: "NEW", // Default
        source: "PDF Import"
      });
      
      // Safety limit to prevent massive garbage extraction and DB timeouts
      if (parsedLeads.length >= 1000) break;
    }
  }

  if (parsedLeads.length === 0) {
    throw AppError.badRequest("Could not automatically identify any valid leads (missing emails or phone numbers in the document).");
  }

  return parsedLeads;
}
