import SwaggerParser from "@apidevtools/swagger-parser";
import { openApiSpec } from "../docs/swagger";

describe("OpenAPI / Swagger Lead Import Specification", () => {
  it("validates that the complete OpenAPI specification has valid structure and zero broken references", async () => {
    const specCopy = JSON.parse(JSON.stringify(openApiSpec));
    const validated = await SwaggerParser.validate(specCopy);

    expect(validated).toBeDefined();
    expect((validated as any).openapi).toBe("3.0.3");
  });

  it("contains the /leads/import-text endpoint with valid POST definition and schema", () => {
    const paths = (openApiSpec as any).paths || {};

    expect(paths["/leads/import-text"]).toBeDefined();
    const endpoint = paths["/leads/import-text"].post;
    expect(endpoint).toBeDefined();
    expect(endpoint.summary).toBe("Bulk Lead Import from Copied and Pasted Text");
    expect(endpoint.security).toEqual([{ bearerAuth: [] }]);

    // Check request body
    const reqBody = endpoint.requestBody;
    expect(reqBody).toBeDefined();
    expect(reqBody.required).toBe(true);
    const content = reqBody.content["application/json"];
    expect(content).toBeDefined();
    expect(content.schema.properties.text).toBeDefined();

    // Check response definitions
    expect(endpoint.responses["200"]).toBeDefined();
    expect(endpoint.responses["400"]).toBeDefined();
    expect(endpoint.responses["401"]).toBeDefined();
    expect(endpoint.responses["403"]).toBeDefined();
  });
});
