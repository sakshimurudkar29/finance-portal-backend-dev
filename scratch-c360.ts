import { customer360ContextService } from "./src/services/ai/customer360Context.service";
import * as dotenv from "dotenv";
dotenv.config();

async function runTest() {
  console.log("=== Testing AI Context Service ===\n");
  try {
    console.log("1. Building Context...");
    const context = await customer360ContextService.buildCustomer360Context({
      customerId: "test_customer_123",
      includeTimeline: true,
      includeGraph: true
    });
    console.log("✅ Context Built Successfully:");
    console.log(JSON.stringify(context, null, 2));

    console.log("\n2. Generating Insights...");
    // This will attempt a real Groq call if configured
    const insights = await customer360ContextService.generateInsights(context);
    console.log("✅ Insights Generated Successfully:");
    console.log(JSON.stringify(insights, null, 2));
    
  } catch (error: any) {
    console.error("❌ Error during test:", error.message);
  }
}

runTest();
