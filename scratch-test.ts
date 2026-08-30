import express from "express";
import request from "supertest";

async function testAll() {
  console.log("Starting tests for ALL endpoints...");
  
  // Dynamically import all routers
  const { aiExtractionRouter } = await import("./src/routes/aiExtraction");
  const { aiDebugRouter } = await import("./src/routes/ai/debug");
  const { aiEvaluationsRouter } = await import("./src/routes/ai/evaluations");
  const { aiMonitoringRouter } = await import("./src/routes/ai/monitoring");
  const { aiConversionRouter } = await import("./src/routes/ai/conversionProbability");
  const { leadsRouter } = await import("./src/routes/lead");
  
  const testApp = express();
  testApp.use(express.json());
  
  // Mock requireAuth
  testApp.use((req, res, next) => { 
    (req as any).user = { userId: "user-1", organizationId: "org-1", role: "ADMIN" }; 
    next(); 
  });
  
  testApp.use("/ai", aiExtractionRouter);
  testApp.use("/api/ai/debug", aiDebugRouter);
  testApp.use("/api/ai/evaluations", aiEvaluationsRouter);
  testApp.use("/api/ai/monitoring", aiMonitoringRouter);
  testApp.use("/api/ai/conversion-probability", aiConversionRouter);
  testApp.use("/leads", leadsRouter);
  
  const endpoints = [
    { method: "post", url: "/api/ai/debug/force-failure", body: {} },
    { method: "post", url: "/api/ai/evaluations/run", body: {} },
    { method: "post", url: "/api/ai/evaluations/golden-dataset", body: { sourceText: "test email", sourceType: "EMAIL", expectedIntent: "HIGH" } },
    { method: "get", url: "/api/ai/evaluations/results", body: undefined },
    { method: "get", url: "/api/ai/monitoring/drift", body: undefined },
    { method: "get", url: "/api/ai/monitoring/alerts", body: undefined },
    { method: "get", url: "/api/ai/conversion-probability/lead-123", body: undefined },
    { method: "post", url: "/api/ai/conversion-probability/train", body: {} },
    { method: "post", url: "/leads/lead-123/risks/extract", body: { sourceText: "test email", sourceType: "EMAIL" } },
    { method: "get", url: "/leads/lead-123/risks", body: undefined },
    { method: "post", url: "/leads/lead-123/timeline/extract", body: { sourceText: "test email", sourceType: "EMAIL" } },
    { method: "get", url: "/leads/lead-123/timeline", body: undefined }
  ];
  
  for (const ep of endpoints) {
    console.log(`\nTesting [${ep.method.toUpperCase()}] ${ep.url} ...`);
    try {
      let res;
      if (ep.method === "get") {
        res = await request(testApp).get(ep.url);
      } else {
        res = await request(testApp).post(ep.url).send(ep.body as any);
      }
      console.log(`Status: ${res.status}`);
      if (res.status >= 400) {
        console.log(`Body:`, JSON.stringify(res.body, null, 2));
      } else {
        console.log(`Success.`);
      }
    } catch (e) {
      console.log(`Error testing ${ep.url}:`, e);
    }
  }
  
  process.exit(0);
}

testAll().catch(console.error);
