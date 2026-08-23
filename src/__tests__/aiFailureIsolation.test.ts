import { withFailureIsolation } from "../services/ai/leadIntelligence.service";

describe("AI failure isolation", () => {
  it("returns the typed fallback object instead of rejecting", async () => {
    const result = await withFailureIsolation(
      async () => { throw new Error("provider timeout"); },
      "test"
    );

    expect(result).toMatchObject({
      status: "ERROR",
      errorEnum: "LLM_FAILURE",
      analysisVersion: "1.0.0",
      fallback: true,
    });
  });
});
