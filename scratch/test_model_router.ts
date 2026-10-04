import { modelRouter } from "./src/services/ai/core/modelRouter";
async function run() {
  const result = await modelRouter.routeCompletion<string>({
    tier: "REASONING",
    systemPrompt: "You are a precise data extraction agent. Always return structured JSON.",
    userPrompt: "Generate a list of 100 fake leads in JSON format: { \"leads\": [...] }",
    jsonFormat: false,
  });
  console.log("Success:", result.success);
  console.log("Data length:", typeof result.data === "string" ? result.data.length : result.data);
  console.log("Raw Text length:", result.rawText?.length);
  console.log("Error:", result.error);
  console.log("Metrics:", result.metrics);
}
run();
