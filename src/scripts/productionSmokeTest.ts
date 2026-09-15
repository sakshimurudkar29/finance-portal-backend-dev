import axios from "axios";

const BASE_URL = process.env.PRODUCTION_URL || "https://zyoris.onrender.com";

interface TestResult {
  name: string;
  endpoint: string;
  expectedStatus: number | number[];
  actualStatus: number;
  passed: boolean;
  details?: any;
}

async function runSmokeTests() {
  console.log(`\n===============================================================`);
  console.log(`   ZYORIS BACKEND — PRODUCTION LIVE API SMOKE TEST RUNNER      `);
  console.log(`   Target: ${BASE_URL}                                         `);
  console.log(`===============================================================\n`);

  const results: TestResult[] = [];

  const testEndpoint = async (
    name: string,
    method: "GET" | "POST" | "PUT" | "DELETE",
    path: string,
    expectedStatus: number | number[],
    data?: any,
    headers?: Record<string, string>
  ): Promise<TestResult> => {
    try {
      const response = await axios({
        method,
        url: `${BASE_URL}${path}`,
        data,
        headers,
        validateStatus: () => true, // capture all status codes
        timeout: 10000,
      });

      const allowedStatuses = Array.isArray(expectedStatus) ? expectedStatus : [expectedStatus];
      const passed = allowedStatuses.includes(response.status);

      const result: TestResult = {
        name,
        endpoint: `${method} ${path}`,
        expectedStatus,
        actualStatus: response.status,
        passed,
        details: response.data,
      };

      results.push(result);
      const mark = passed ? "✅ PASS" : "❌ FAIL";
      console.log(`${mark} | ${name.padEnd(50)} | HTTP ${response.status} (expected ${allowedStatuses.join("/")})`);
      return result;
    } catch (err: any) {
      const result: TestResult = {
        name,
        endpoint: `${method} ${path}`,
        expectedStatus,
        actualStatus: 0,
        passed: false,
        details: err.message,
      };
      results.push(result);
      console.log(`❌ FAIL | ${name.padEnd(50)} | Error: ${err.message}`);
      return result;
    }
  };

  // 1. Health & Readiness Probes
  await testEndpoint("Service Health Check", "GET", "/health", 200);
  await testEndpoint("Service Liveness Probe", "GET", "/health/live", 200);
  await testEndpoint("Service Readiness Probe", "GET", "/health/ready", 200);

  // 2. Swagger / OpenAPI Spec Exposure
  const docsResult = await testEndpoint("OpenAPI 3.0 Documentation JSON", "GET", "/docs.json", 200);
  if (docsResult.passed && docsResult.details && docsResult.details.paths) {
    const paths = Object.keys(docsResult.details.paths);
    const criticalPaths = [
      "/workspace/my-tasks",
      "/tasks/my-tasks",
      "/tasks/assignment-events",
      "/workspace/tasks/bulk-update",
      "/attachments",
      "/attachments/{id}/download",
      "/attachments/{id}/preview",
      "/attachments/{id}/archive",
      "/exports",
      "/exports/{entityType}/{entityId}",
      "/projects",
      "/tasks",
    ];

    console.log(`\n--- OpenAPI Route Schema Audit ---`);
    for (const cp of criticalPaths) {
      const found = paths.includes(cp);
      console.log(`${found ? "✅ FOUND" : "❌ MISSING"} | Route registered in OpenAPI: ${cp}`);
    }
  }

  // 3. Authentication & Error Envelope Probes
  await testEndpoint("Auth Login (Missing Payload -> 400)", "POST", "/auth/login", 400, {});
  await testEndpoint("Auth Login (Invalid Credentials -> 401)", "POST", "/auth/login", 401, {
    email: "nonexistent_qa_user_999@zyoris.com",
    password: "Password123!",
  });

  // 4. Protected Route Authorization Guards (Unauthenticated Request Rejection)
  await testEndpoint("Guard: GET /workspace/my-tasks without token", "GET", "/workspace/my-tasks", 401);
  await testEndpoint("Guard: GET /tasks/my-tasks without token", "GET", "/tasks/my-tasks", 401);
  await testEndpoint("Guard: GET /workspace/tasks/assignment-events without token", "GET", "/workspace/tasks/assignment-events", 401);
  await testEndpoint("Guard: POST /workspace/tasks/bulk-update without token", "POST", "/workspace/tasks/bulk-update", 401, {});
  await testEndpoint("Guard: GET /tasks without token", "GET", "/tasks", 401);
  await testEndpoint("Guard: POST /tasks without token", "POST", "/tasks", 401, {});
  await testEndpoint("Guard: GET /projects without token", "GET", "/projects", 401);
  await testEndpoint("Guard: POST /projects without token", "POST", "/projects", 401, {});
  await testEndpoint("Guard: GET /attachments without token", "GET", "/attachments", 401);
  await testEndpoint("Guard: POST /attachments without token", "POST", "/attachments", 401, {});
  await testEndpoint("Guard: GET /exports without token", "GET", "/exports", 401);
  await testEndpoint("Guard: POST /exports without token", "POST", "/exports", 401, {});

  // 5. File & Upload Access Security Guards
  await testEndpoint("Guard: GET /uploads/:id/download without token", "GET", "/uploads/cm_fake_file_id/download", 401);
  await testEndpoint("Guard: Direct static upload access blocked", "GET", "/uploads/arbitrary_file.pdf", [401, 404]);

  // 6. Database Import Mutation Protection
  await testEndpoint("Guard: POST /workspace/databases/:id/import/preview without token", "POST", "/workspace/databases/db_123/import/preview", 401);
  await testEndpoint("Guard: POST /workspace/databases/:id/import/commit without token", "POST", "/workspace/databases/db_123/import/commit", 401);

  // 7. Summary
  const passedCount = results.filter((r) => r.passed).length;
  const totalCount = results.length;
  console.log(`\n===============================================================`);
  console.log(`   SMOKE TEST SUMMARY: ${passedCount}/${totalCount} tests passed (${Math.round((passedCount / totalCount) * 100)}%)`);
  console.log(`===============================================================\n`);

  if (passedCount !== totalCount) {
    process.exit(1);
  }
}

runSmokeTests().catch((err) => {
  console.error("Smoke test suite failed with error:", err);
  process.exit(1);
});

