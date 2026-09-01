import { riskExtractionService } from "./src/services/ai/riskExtraction.service";
import { competitorExtractionService } from "./src/services/ai/competitorExtraction.service";
import { requirementsExtractionService } from "./src/services/ai/requirementsExtraction.service";
import { nbaGenerationService } from "./src/services/ai/nbaGeneration.service";
import { timelineExtractionService } from "./src/services/ai/timelineExtraction.service";
import { decisionMakerExtractionService } from "./src/services/ai/decisionMakerExtraction.service";

async function main() {
  const text = "We are currently evaluating solutions. Our budget is around 50k, but pricing might be a concern. We are also looking at ACME Corp. The VP of Sales, John, will make the final call next month. We need a system that supports SSO. Let's schedule a demo to review this.";
  const type = "EMAIL";

  console.log("Testing Risks...");
  console.log(await riskExtractionService.extractRisks(text, type));

  console.log("\nTesting Competitors...");
  console.log(await competitorExtractionService.extractCompetitors(text, type));

  console.log("\nTesting Requirements...");
  console.log(await requirementsExtractionService.extractRequirements(text, type));

  console.log("\nTesting NBA...");
  console.log(await nbaGenerationService.generateNextBestAction(text, type));

  console.log("\nTesting Timeline...");
  console.log(await timelineExtractionService.extractTimeline(text, type));

  console.log("\nTesting Decision Maker...");
  console.log(await decisionMakerExtractionService.extractDecisionMaker(text, type));
}

main().catch(console.error);
