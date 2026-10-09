import SwaggerParser from "@apidevtools/swagger-parser";
import request from "supertest";
import app from "../../src/app";
import { openApiSpec } from "../../src/docs/swagger";

describe("OpenAPI / Swagger Specification Verification", () => {
  it("successfully parses and validates the generated OpenAPI specification with zero structural errors", async () => {
    // Deep clone to ensure SwaggerParser can mutate/dereference cleanly during validation
    const specCopy = JSON.parse(JSON.stringify(openApiSpec));
    const validated = await SwaggerParser.validate(specCopy);

    expect(validated).toBeDefined();
    expect(validated.openapi).toBe("3.0.3");
    expect(validated.info.title).toBe("Zyoris Backend API");
  });

  it("contains all new Sales Activity and Meeting routes in OpenAPI paths", () => {
    const paths = (openApiSpec as any).paths || {};

    // Check Sales Activities endpoints
    expect(paths["/api/sales/activities"]).toBeDefined();
    expect(paths["/api/sales/activities"].post).toBeDefined();
    expect(paths["/api/sales/activities"].get).toBeDefined();

    expect(paths["/api/sales/activities/{channel}"]).toBeDefined();
    expect(paths["/api/sales/activities/{channel}"].post).toBeDefined();

    expect(paths["/api/sales/activities/{id}"]).toBeDefined();
    expect(paths["/api/sales/activities/{id}"].get).toBeDefined();

    expect(paths["/api/sales/activities/reviews"]).toBeDefined();
    expect(paths["/api/sales/activities/reviews"].get).toBeDefined();

    expect(paths["/api/sales/activities/reviews/{id}/resolve"]).toBeDefined();
    expect(paths["/api/sales/activities/reviews/{id}/resolve"].post).toBeDefined();

    expect(paths["/api/sales/activities/reviews/{id}/dismiss"]).toBeDefined();
    expect(paths["/api/sales/activities/reviews/{id}/dismiss"].post).toBeDefined();

    // Check Sales Meetings endpoints
    expect(paths["/api/sales/meetings/{id}/prep"]).toBeDefined();
    expect(paths["/api/sales/meetings/{id}/prep"].get).toBeDefined();

    expect(paths["/api/sales/meetings/transcript"]).toBeDefined();
    expect(paths["/api/sales/meetings/transcript"].post).toBeDefined();

    expect(paths["/api/sales/meetings/{id}/intelligence"]).toBeDefined();
    expect(paths["/api/sales/meetings/{id}/intelligence"].get).toBeDefined();

    // Check Task 2 Proposals, Outreach, Sequences endpoints
    expect(paths["/api/sales/proposals"]).toBeDefined();
    expect(paths["/api/sales/proposals"].post).toBeDefined();
    expect(paths["/api/sales/proposals"].get).toBeDefined();

    expect(paths["/api/sales/outreach/generate"]).toBeDefined();
    expect(paths["/api/sales/outreach/generate"].post).toBeDefined();

    expect(paths["/api/sales/sequences"]).toBeDefined();
    expect(paths["/api/sales/sequences"].post).toBeDefined();
    expect(paths["/api/sales/sequences"].get).toBeDefined();
  });

  it("contains canonical Sales Execution components and schemas with no broken refs", () => {
    const schemas = (openApiSpec as any).components?.schemas || {};

    expect(schemas.CapturedActivity).toBeDefined();
    expect(schemas.CapturedActivity.properties.channel).toBeDefined();
    expect(schemas.CapturedActivity.properties.duplicateStatus).toBeDefined();
    expect(schemas.CapturedActivity.properties.identityStatus).toBeDefined();

    expect(schemas.ActivityManualReview).toBeDefined();
    expect(schemas.ActivityManualReview.properties.candidateCustomerIds).toBeDefined();
    expect(schemas.ActivityManualReview.properties.reviewStatus).toBeDefined();

    expect(schemas.MeetingIntelligence).toBeDefined();
    expect(schemas.MeetingIntelligence.properties.status).toBeDefined();
    expect(schemas.MeetingIntelligence.properties.actionItems).toBeDefined();
    expect(schemas.MeetingIntelligence.properties.commitments).toBeDefined();

    // Check Task 2 CRM Proposal, Outreach, Sequence schemas
    expect(schemas.CrmUpdateProposal).toBeDefined();
    expect(schemas.CrmUpdateProposal.properties.riskLevel).toBeDefined();
    expect(schemas.CrmUpdateProposal.properties.approvalRequirement).toBeDefined();

    expect(schemas.CrmApprovalRule).toBeDefined();
    expect(schemas.CrmApprovalRule.properties.targetEntityType).toBeDefined();

    expect(schemas.OutreachDraft).toBeDefined();
    expect(schemas.OutreachDraft.properties.groundingMetadata).toBeDefined();

    expect(schemas.Sequence).toBeDefined();
    expect(schemas.SequenceStep).toBeDefined();
    expect(schemas.SequenceEnrollment).toBeDefined();
    expect(schemas.SequenceExecutionLog).toBeDefined();

    // Check Task 3 Scoring, Calibration, and Routing schemas
    expect(schemas.LeadScoringResponse).toBeDefined();
    expect(schemas.LeadScoringResponse.properties.score).toBeDefined();
    expect(schemas.LeadScoringResponse.properties.scoringReasons).toBeDefined();
    expect(schemas.LeadScoringResponse.properties.calibration).toBeDefined();

    expect(schemas.LeadScoreFactor).toBeDefined();
    expect(schemas.LeadScoreFactor.properties.factorKey).toBeDefined();
    expect(schemas.LeadScoreFactor.properties.contribution).toBeDefined();

    expect(schemas.LeadCalibrationMetadata).toBeDefined();
    expect(schemas.LeadCalibrationMetadata.properties.method).toBeDefined();

    expect(schemas.LeadRoutingResponse).toBeDefined();
    expect(schemas.LeadRoutingResponse.properties.assignedOwnerId).toBeDefined();
    expect(schemas.LeadRoutingResponse.properties.auditTrail).toBeDefined();

    expect(schemas.LeadRoutingStatusResponse).toBeDefined();
    expect(schemas.LeadRoutingStatusResponse.properties.isAssigned).toBeDefined();
  });

  it("serves the generated OpenAPI document via GET /docs.json without error", async () => {
    const res = await request(app).get("/docs.json");

    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toContain("application/json");
    expect(res.body.openapi).toBe("3.0.3");
    expect(res.body.paths["/api/sales/activities"]).toBeDefined();
    expect(res.body.components.securitySchemes.bearerAuth).toBeDefined();
  });
});
