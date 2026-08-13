import { riskExtractionService } from "./riskExtraction.service";
import * as dotenv from 'dotenv';
import * as path from 'path';

// Load environment variables for the test
dotenv.config({ path: path.resolve(__dirname, '../../../../.env') }); // Ensure GROQ_API_KEY is available if in .env

async function runTest() {
  const sampleTranscript = `
    Hi Alex,
    Thanks for the demo today. The product looks great, but we are a bit concerned about the pricing—it's slightly above our current budget constraints for this quarter. 
    Additionally, we are evaluating CompetitorX which offers a similar feature set for a lower price. 
    However, we'd still like to see if we can work out a timeline that fits our deployment window by end of next month.
    Let me know if there's any flexibility.
    Best,
    Sarah
  `;

  console.log("Running Risk Extraction Test...");
  console.log("Analyzing transcript:");
  console.log(sampleTranscript);
  console.log("-----------------------------------------");

  try {
    const risks = await riskExtractionService.extractRisks(sampleTranscript, "EMAIL");
    console.log("Extraction Successful!");
    console.log(JSON.stringify(risks, null, 2));
  } catch (error) {
    console.error("Test failed:", error);
  }
}

runTest();
