import { PrismaClient } from "@prisma/client";
import { generateAnalyticsAndInsights } from "./src/services/ai/AnalyticsGenerationService";
import fs from "fs";
import Papa from "papaparse";

const prisma = new PrismaClient();

async function testAI() {
  console.log("Loading CSV file...");
  const fileContent = fs.readFileSync("../business_data_demo.csv", "utf8");
  const parsed = Papa.parse(fileContent, { header: true, skipEmptyLines: true });
  const rows = parsed.data as any[];

  console.log(`Parsed ${rows.length} rows`);
  const keys = Object.keys(rows[0] || {});
  const schema = keys.map(k => `${k} (string)`);
  
  const org = await prisma.organization.findFirst();
  const user = await prisma.user.findFirst();

  console.log(`Creating test dataset in DB for User: ${user?.email}`);
  const dataset = await prisma.uploadedDataset.create({
    data: {
      organizationId: org!.id,
      userId: user!.id,
      filename: "test_business_data_demo.csv",
      fileType: "text/csv",
      fileSize: fileContent.length,
      fileUrl: "memory",
    }
  });

  try {
    console.log("Calling Groq LLM API to process the data...");
    await generateAnalyticsAndInsights(dataset.id, schema, rows, { ...dataset, user });
    console.log("✅ Groq AI successfully processed the data and returned valid JSON!");
    
    const kpis = await prisma.datasetAnalysis.count({ where: { datasetId: dataset.id, type: "KPI" }});
    const anomalies = await prisma.datasetAnalysis.count({ where: { datasetId: dataset.id, type: "ANOMALY" }});
    const recommendations = await prisma.datasetAnalysis.count({ where: { datasetId: dataset.id, type: "RECOMMENDATION" }});
    const charts = await prisma.generatedChart.count({ where: { datasetId: dataset.id }});
    
    console.log("\n📊 Generated AI Insights:");
    console.log("KPIs:", kpis);
    console.log("Anomalies:", anomalies);
    console.log("Recommendations:", recommendations);
    console.log("Charts Generated:", charts);
  } catch (err) {
    console.error("❌ Failed AI generation:", err);
  }
}

testAI().then(() => process.exit(0));
