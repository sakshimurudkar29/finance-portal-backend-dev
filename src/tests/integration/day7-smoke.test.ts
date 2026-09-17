import request from "supertest";
import { app } from "../../app";

describe("Day 7 Production Smoke Test", () => {
  it("should boot the server and return 200 for the Swagger docs JSON", async () => {
    // Ping the Swagger docs JSON endpoint to verify routing and openapi spec compiles
    const res = await request(app).get("/docs.json");
    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty("openapi");
    expect(res.body.info).toHaveProperty("title");
  });

  it("should successfully route to the global search endpoint and reject unauthorized access", async () => {
    // Ping the Workspace Search endpoint without a token. 
    // We expect a 401 Unauthorized, which proves the route is mounted and active
    // without needing to seed a complex database state for a smoke test.
    const res = await request(app).get("/workspace/search?q=test&page=1&limit=20");
    
    // The exact error depends on the error handler, typically 401
    expect(res.status).toBe(401);
    expect(res.body.success).toBe(false);
  });
});
