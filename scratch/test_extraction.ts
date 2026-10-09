import { extractLeadsFromUnstructuredFile } from "./src/services/import/aiExtraction.service";
import fs from "fs";
import path from "path";

async function run() {
  const buffer = fs.readFileSync("data1.pdf");
  const file: any = {
    originalname: "data1.pdf",
    buffer: buffer,
    size: buffer.length
  };
  
  try {
    const leads = await extractLeadsFromUnstructuredFile(file);
    console.log("Extracted leads:", JSON.stringify(leads, null, 2));
  } catch (e) {
    console.error("Extraction error:", e);
  }
}

run();
