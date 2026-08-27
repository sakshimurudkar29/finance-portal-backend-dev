import { calculatePriorityScore } from "../services/priority.service";

describe("priority scoring", () => {
  it("uses configured weights and tier thresholds instead of fixed tier boundaries", () => {
    const result = calculatePriorityScore(
      [
        { key: "fit", score: 80, maxScore: 100, evidence: { source: "ICP" } },
        { key: "engagement", score: 60, maxScore: 100, evidence: { activities: 3 } },
      ],
      [
        { id: "fit-dimension", key: "fit", weight: 3 },
        { id: "engagement-dimension", key: "engagement", weight: 1 },
      ],
      [["HIGH", 70], ["MEDIUM", 40], ["LOW", 0]]
    );

    expect(result.score).toBe(75);
    expect(result.tier).toBe("HIGH");
    expect(result.factors).toHaveLength(2);
    expect(result.factors[0]).toMatchObject({ factorKey: "fit", dimensionId: "fit-dimension" });
  });
});
