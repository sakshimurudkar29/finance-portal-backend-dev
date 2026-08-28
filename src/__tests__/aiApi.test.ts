import express from "express";
import request from "supertest";

const mockEvaluation = { runEvaluationPipeline: jest.fn(), addGoldenDatasetExample: jest.fn(), getLatestResults: jest.fn() };
const mockMonitoring = { getDriftMetrics: jest.fn(), getQualityAlerts: jest.fn() };
const mockConversion = { getConversionProbability: jest.fn(), triggerRetraining: jest.fn() };
const mockLeadIntelligence = {
  extractRisks: jest.fn(), extractTimeline: jest.fn(), extractDecisionMaker: jest.fn(),
  extractCompetitors: jest.fn(), extractRequirements: jest.fn(), generateNBA: jest.fn(),
};

jest.mock("../services/ai/evaluation.service", () => ({ evaluationService: mockEvaluation }));
jest.mock("../services/ai/monitoring.service", () => ({ monitoringService: mockMonitoring }));
jest.mock("../services/ai/conversionModel.service", () => ({ conversionModelService: mockConversion }));
jest.mock("../services/ai/leadIntelligence.service", () => ({
  leadIntelligenceService: mockLeadIntelligence,
  withFailureIsolation: async (operation: () => Promise<unknown>) => {
    try { return await operation(); } catch { return { status: "ERROR", errorEnum: "LLM_FAILURE", analysisVersion: "1.0.0", fallback: true }; }
  },
}));

import { aiDebugRouter } from "../routes/ai/debug";
import { aiEvaluationsRouter } from "../routes/ai/evaluations";
import { aiMonitoringRouter } from "../routes/ai/monitoring";
import { aiConversionRouter } from "../routes/ai/conversionProbability";
import { aiExtractionRouter } from "../routes/aiExtraction";

const app = express();
app.use(express.json());
app.use((req, _res, next) => { req.user = { userId: "user-1", role: "ADMIN", organizationId: "org-1", tokenType: "access" }; next(); });
app.use("/api/ai/debug", aiDebugRouter);
app.use("/api/ai/evaluations", aiEvaluationsRouter);
app.use("/api/ai/monitoring", aiMonitoringRouter);
app.use("/api/ai/conversion-probability", aiConversionRouter);
app.use("/ai", aiExtractionRouter);

describe("AI-11 through AI-14 HTTP APIs", () => {
  beforeEach(() => jest.clearAllMocks());

  it("returns the typed failure fallback without a 500", async () => {
    await request(app).post("/api/ai/debug/force-failure").expect(200).expect({ status: "ERROR", errorEnum: "LLM_FAILURE", analysisVersion: "1.0.0", fallback: true });
  });

  it("returns a failure fallback directly from every existing extraction route", async () => {
    const fallback = { status: "ERROR", errorEnum: "LLM_FAILURE", analysisVersion: "1.0.0", fallback: true };
    const routes: Array<[string, keyof typeof mockLeadIntelligence]> = [["risks/extract", "extractRisks"], ["timeline/extract", "extractTimeline"], ["decision-maker/extract", "extractDecisionMaker"], ["competitor/extract", "extractCompetitors"], ["requirements/extract", "extractRequirements"], ["nba/generate", "generateNBA"]];
    for (const [path, method] of routes) {
      mockLeadIntelligence[method].mockResolvedValue(fallback);
      const res = await request(app).post(`/ai/${path}`).send({ sourceText: "Rate limited", sourceType: "EMAIL" });
      if (res.status !== 200) console.error(`Failed ${path}:`, res.body);
      expect(res.status).toBe(200);
      expect(res.headers["content-type"]).toMatch(/json/);
      expect(res.body).toEqual(fallback);
    }
  });

  it("starts evaluation, stores golden examples, and reads latest results", async () => {
    mockEvaluation.runEvaluationPipeline.mockResolvedValue({ reportId: "run-1", status: "PENDING", sampleCount: 1 });
    mockEvaluation.addGoldenDatasetExample.mockResolvedValue({ id: "example-1" });
    mockEvaluation.getLatestResults.mockResolvedValue({ id: "run-1", status: "COMPLETED", intentPrecision: 0.9 });
    await request(app).post("/api/ai/evaluations/run").expect(202).expect({ reportId: "run-1", status: "PENDING", sampleCount: 1 });
    await request(app).post("/api/ai/evaluations/golden-dataset").send({ sourceText: "Need a demo next month", sourceType: "EMAIL", expectedIntent: "HIGH", expectedTimeline: "Next month" }).expect(201);
    await request(app).get("/api/ai/evaluations/results").expect(200).then((response) => expect(response.body.intentPrecision).toBe(0.9));
    expect(mockEvaluation.addGoldenDatasetExample).toHaveBeenCalledWith("org-1", expect.any(Object));
  });

  it("returns drift comparison and active alerts", async () => {
    mockMonitoring.getDriftMetrics.mockResolvedValue({ metric: { confidenceDrop: 0.11 }, comparison: { confidenceDropExceeded: true } });
    mockMonitoring.getQualityAlerts.mockResolvedValue([{ id: "alert-1" }]);
    await request(app).get("/api/ai/monitoring/drift?days=7").expect(200).then((response) => expect(response.body.comparison.confidenceDropExceeded).toBe(true));
    await request(app).get("/api/ai/monitoring/alerts").expect(200).then((response) => expect(response.body).toHaveLength(1));
  });

  it("returns conversion state and starts retraining", async () => {
    mockConversion.getConversionProbability.mockResolvedValue({ conversionProbability: null, status: "COLLECTING_DATA", outcomeCount: 12, requiredOutcomeCount: 200 });
    mockConversion.triggerRetraining.mockResolvedValue({ jobId: "train-1", status: "PENDING", outcomeCount: 12, requiredOutcomeCount: 200 });
    await request(app).get("/api/ai/conversion-probability/lead-1").expect(200).then((response) => expect(response.body.status).toBe("COLLECTING_DATA"));
    await request(app).post("/api/ai/conversion-probability/train").expect(202).then((response) => expect(response.body.jobId).toBe("train-1"));
  });
});
