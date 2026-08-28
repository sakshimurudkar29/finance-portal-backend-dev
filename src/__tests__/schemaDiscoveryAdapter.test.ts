import axios from "axios";
import {
  discoverFieldsFromJson,
  extractPaginationMetadata,
  extractRecordCount,
  humanizeLabel,
  isSensitiveKey,
  sanitizeSampleValue,
  detectDataType,
  fetchSamplePayload,
} from "../integrations/schemaDiscoveryAdapter";
import { DecryptedCredentials } from "../services/credentialVault.service";
import { IntegrationAuthType } from "../types/integration";

jest.mock("axios");
const mockedAxios = axios as jest.Mocked<typeof axios>;

describe("Schema Discovery Engine & Adapter", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    if (mockedAxios.isAxiosError) {
      mockedAxios.isAxiosError.mockImplementation((err: any) => Boolean(err?.isAxiosError));
    }
  });

  describe("1. Label Generation & Acronym Handling", () => {
    it("should convert camelCase, snake_case, PascalCase, and kebab-case to clean titles", () => {
      expect(humanizeLabel("first_name")).toBe("First Name");
      expect(humanizeLabel("createdAt")).toBe("Created At");
      expect(humanizeLabel("CompanyName")).toBe("Company Name");
      expect(humanizeLabel("phone-number")).toBe("Phone Number");
      expect(humanizeLabel("id")).toBe("ID");
      expect(humanizeLabel("accountId")).toBe("Account ID");
      expect(humanizeLabel("customer.address.city")).toBe("City");
      expect(humanizeLabel("items[0].sku")).toBe("SKU");
    });
  });

  describe("2. Type Detection", () => {
    it("should correctly detect primitive and complex JSON data types", () => {
      expect(detectDataType("hello")).toBe("string");
      expect(detectDataType(1234)).toBe("number");
      expect(detectDataType(99.95)).toBe("number");
      expect(detectDataType(true)).toBe("boolean");
      expect(detectDataType(false)).toBe("boolean");
      expect(detectDataType("2026-08-27T10:00:00.000Z")).toBe("date");
      expect(detectDataType(null)).toBe("null");
      expect(detectDataType([1, 2, 3])).toBe("array");
      expect(detectDataType({ a: 1 })).toBe("object");
    });
  });

  describe("3. Security & Sensitive Key Sanitization", () => {
    it("should identify sensitive credentials and authorization keys", () => {
      expect(isSensitiveKey("apiKey")).toBe(true);
      expect(isSensitiveKey("api_secret")).toBe(true);
      expect(isSensitiveKey("accessToken")).toBe(true);
      expect(isSensitiveKey("refreshToken")).toBe(true);
      expect(isSensitiveKey("password")).toBe(true);
      expect(isSensitiveKey("clientSecret")).toBe(true);
      expect(isSensitiveKey("webhookSecret")).toBe(true);
      expect(isSensitiveKey("Authorization")).toBe(true);
      expect(isSensitiveKey("name")).toBe(false);
      expect(isSensitiveKey("email")).toBe(false);
    });

    it("should mask sensitive values in sample metadata", () => {
      expect(sanitizeSampleValue("sk_live_123456789", "apiKey")).toBe("********");
      expect(sanitizeSampleValue("P@ssw0rd123!", "password")).toBe("********");
      expect(sanitizeSampleValue("Bearer eyJhbGciOi...", "authHeader")).toBe("********");
      expect(sanitizeSampleValue("Kolkata", "address.city")).toBe("Kolkata");
      expect(sanitizeSampleValue(42, "age")).toBe(42);
    });
  });

  describe("4. JSON Object Schema Discovery & Nested Path Handling", () => {
    it("should discover fields from single nested object", () => {
      const sampleObject = {
        id: 101,
        name: "John Doe",
        email: "john@example.com",
        isActive: true,
        address: {
          city: "Kolkata",
          postalCode: "700001",
          geo: {
            lat: 22.5726,
            lng: 88.3639,
          },
        },
      };

      const fields = discoverFieldsFromJson(sampleObject);

      expect(fields).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            path: "id",
            label: "ID",
            type: "number",
            nullable: false,
            required: true,
            sampleValue: 101,
            nestedPath: "id",
          }),
          expect.objectContaining({
            path: "name",
            label: "Name",
            type: "string",
            nullable: false,
            required: true,
            sampleValue: "John Doe",
            nestedPath: "name",
          }),
          expect.objectContaining({
            path: "address.city",
            label: "City",
            type: "string",
            nullable: false,
            required: true,
            sampleValue: "Kolkata",
            nestedPath: "address.city",
          }),
          expect.objectContaining({
            path: "address.geo.lat",
            label: "Lat",
            type: "number",
            nullable: false,
            required: true,
            sampleValue: 22.5726,
            nestedPath: "address.geo.lat",
          }),
        ])
      );
    });
  });

  describe("5. JSON Array Schema Discovery & Nullability Merging", () => {
    it("should discover merged fields across array items and detect nullable fields", () => {
      const sampleArray = [
        { id: 1, name: "Alice", phone: "+123456", age: 30 },
        { id: 2, name: "Bob", phone: null, age: 25 },
        { id: 3, name: "Charlie", phone: "+987654" }, // missing age
      ];

      const fields = discoverFieldsFromJson(sampleArray);

      const idField = fields.find((f) => f.path === "id");
      expect(idField).toBeDefined();
      expect(idField?.nullable).toBe(false);
      expect(idField?.required).toBe(true);

      const phoneField = fields.find((f) => f.path === "phone");
      expect(phoneField).toBeDefined();
      expect(phoneField?.nullable).toBe(true);
      expect(phoneField?.required).toBe(false);

      const ageField = fields.find((f) => f.path === "age");
      expect(ageField).toBeDefined();
      expect(ageField?.nullable).toBe(true);
      expect(ageField?.required).toBe(false);
    });

    it("should handle nested array of objects", () => {
      const payload = {
        customers: [
          { id: "c1", profile: { firstName: "Jane" } },
          { id: "c2", profile: { firstName: "Jack" } },
        ],
      };

      const fields = discoverFieldsFromJson(payload);
      expect(fields).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ path: "id", label: "ID" }),
          expect.objectContaining({ path: "profile.firstName", label: "First Name", sampleValue: "Jane" }),
        ])
      );
    });
  });

  describe("6. Record Information & Pagination Metadata", () => {
    it("should extract recordCount from array and object payloads", () => {
      expect(extractRecordCount([1, 2, 3, 4])).toBe(4);
      expect(extractRecordCount({ items: [{ id: 1 }, { id: 2 }] })).toBe(2);
      expect(extractRecordCount({ total: 50, results: [] })).toBe(50);
      expect(extractRecordCount({ id: 1, name: "Single" })).toBe(1);
      expect(extractRecordCount(null)).toBeNull();
    });

    it("should extract pagination metadata from HubSpot format", () => {
      const hubspotPayload = {
        results: [{ id: "1" }],
        paging: {
          next: {
            after: "cursor_hubspot_999",
            link: "https://api.hubapi.com/...",
          },
        },
        limit: 10,
        total: 150,
      };

      const pagination = extractPaginationMetadata(hubspotPayload);
      expect(pagination).toEqual({
        hasNext: true,
        nextCursor: "cursor_hubspot_999",
        pageSize: 10,
        total: 150,
      });
    });

    it("should extract pagination metadata from Stripe format", () => {
      const stripePayload = {
        object: "list",
        data: [{ id: "cus_abc123" }, { id: "cus_def456" }],
        has_more: true,
        total_count: 500,
      };

      const pagination = extractPaginationMetadata(stripePayload);
      expect(pagination).toEqual({
        hasNext: true,
        nextCursor: "cus_def456",
        total: 500,
      });
    });

    it("should return null for non-paginated objects", () => {
      expect(extractPaginationMetadata({ id: 1, name: "Plain" })).toBeNull();
      expect(extractPaginationMetadata([])).toBeNull();
    });
  });

  describe("7. Live Connector Sample Fetch (fetchSamplePayload)", () => {
    it("should fetch sample data from Stripe customer endpoint", async () => {
      mockedAxios.get.mockResolvedValueOnce({
        data: {
          object: "list",
          data: [{ id: "cus_1", email: "cust@stripe.com", created: 1600000000 }],
        },
      });

      const creds: DecryptedCredentials = {
        integrationId: "int_stripe_1",
        organizationId: "org_1",
        authType: IntegrationAuthType.API_KEY,
        apiKey: "sk_test_mock_stripe_key",
      };

      const res = await fetchSamplePayload("STRIPE", creds);
      expect(res.payload).toBeDefined();
      expect(mockedAxios.get).toHaveBeenCalledWith(
        "https://api.stripe.com/v1/customers?limit=2",
        expect.objectContaining({
          headers: { Authorization: "Bearer sk_test_mock_stripe_key" },
        })
      );
    });

    it("should fetch sample data from HubSpot contacts endpoint", async () => {
      mockedAxios.get.mockResolvedValueOnce({
        data: {
          results: [{ id: "c_1", properties: { firstname: "Hub", email: "hub@spot.com" } }],
          total: 1,
        },
      });

      const creds: DecryptedCredentials = {
        integrationId: "int_hubspot_1",
        organizationId: "org_1",
        authType: IntegrationAuthType.OAUTH2,
        accessToken: "mock_hubspot_token",
      };

      const res = await fetchSamplePayload("HUBSPOT", creds);
      expect(res.payload).toBeDefined();
    });

    it("should handle sample fetch failure gracefully without throwing", async () => {
      mockedAxios.get.mockRejectedValueOnce({
        isAxiosError: true,
        response: { status: 401, data: { error: "Invalid API key" } },
      });

      const creds: DecryptedCredentials = {
        integrationId: "int_stripe_1",
        organizationId: "org_1",
        authType: IntegrationAuthType.API_KEY,
        apiKey: "sk_test_bad_key",
      };

      const res = await fetchSamplePayload("STRIPE", creds);
      expect(res.payload).toBeNull();
      expect(res.error?.category).toBe("AUTHENTICATION");
    });
  });
});
