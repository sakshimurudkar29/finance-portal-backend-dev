# Zyoris Integration Engine — Technical Architecture & API Documentation

## 1. Overview & Architecture

The Zyoris Integration Engine provides a secure, multi-tenant integration framework connecting external CRM, ERP, accounting, marketing, payment, and communication providers with the Zyoris canonical schema.

```text
┌─────────────────────────────────────────────────────────────────────────┐
│                      Client Application / Frontend                      │
└────────────────────────────────────┬────────────────────────────────────┘
                                     │ (Bearer JWT / Tenant Isolation)
┌────────────────────────────────────▼────────────────────────────────────┐
│                  Integration Engine API Layer (/api/v1)                 │
├──────────────────┬───────────────────┬────────────────┬─────────────────┤
│ Marketplace      │ Field Mappings    │ SyncRuns &     │ Dashboards &    │
│ & Connections    │ & Transformations │ SyncErrors     │ Health Probes   │
└────────┬─────────┴─────────┬─────────┴────────┬───────┴────────┬────────┘
         │                   │                  │                │
┌────────▼─────────┐┌────────▼─────────┐┌───────▼────────┐┌──────▼────────┐
│ Credential Vault ││ Schema Discovery ││ Sync Engine &  ││ Audit Logging │
│ (AES-256-GCM)    ││ & Adapters       ││ Progress State ││ & Sanitization│
└──────────────────┘└──────────────────┘└────────────────┘└───────────────┘
```

---

## 2. Authentication, RBAC & Multi-Tenancy

* **Multi-Tenant Isolation**: Every integration, mapping, sync run, and sync error is strictly partitioned by `organizationId`.
* **RBAC Roles & Permissions**:
  * `ADMIN`: Full access to create, configure, update, rotate credentials, sync, mapping, retry, and delete.
  * `MANAGER`: Ability to trigger syncs, view dashboards, and initiate retries.
  * `EMPLOYEE` / `VIEWER`: Read-only access to connector marketplace, dashboards, and error logs (modifications return HTTP 403 `FORBIDDEN`).

---

## 3. Credential Vault & Secret Protection

* **Encryption at Rest**: AES-256-GCM with authenticated tags (`v1:<iv>:<tag>:<ciphertext>`).
* **Execution Boundary Scoping**: Decryption occurs solely inside the connector execution boundary (`src/services/credentialVault.service.ts`). Plaintext secrets are never returned in API responses.
* **Error & Log Redaction**: Bearer tokens, API keys, passwords, and secrets are automatically sanitized before storage or logging.

---

## 4. Schema Discovery, Field Mapping & Safe Transformation Engine

* **Schema Discovery**: Dynamically queries external providers or falls back to static catalog schemas, returning normalized field definitions, data types, nullability, and sample values.
* **Authoritative Field Mappings**:
  * Persisted in `IntegrationMapping`.
  * Pre-activation validation enforces that all required target Zyoris entity fields are mapped (`REQUIRED_FIELDS_UNMAPPED`).
* **Pure Transformation Engine (`src/integrations/transformationEngine.ts`)**:
  * Supported operations: `trim`, `uppercase`, `lowercase`, `date_format`, `phone_normalize`, `split`, `combine`, `default`, `none`.
  * Deterministic and secure: Zero dynamic script evaluation or arbitrary code execution paths.
  * Preview endpoint: `POST /api/v1/integrations/:id/mappings/preview`.

---

## 5. SyncRun Lifecycle & Progress State

* **Lifecycle States**: `PENDING` $\to$ `RUNNING` $\to$ `SUCCESS` / `PARTIAL_SUCCESS` / `FAILED` / `CANCELLED`.
* **Atomic Non-Negative Counters**:
  * `fetched`: Total records retrieved from source.
  * `created`: New records inserted into canonical store.
  * `updated`: Existing records modified.
  * `skipped`: Filtered records ignored.
  * `failed`: Errored records.
* **Duration Calculation**: Deterministically calculated in milliseconds (`completedAt - startedAt`).
* **Continuation**: Tracks `cursor` and queue `jobId`.

---

## 6. SyncError Management & Strict Backend Retry Guards

* **Record-Level Errors**: Persists `externalId`, `field`, sanitized `reason`, `errorCode`, and `retryable` status.
* **Deterministic Classification**:
  * **Retryable (`true`)**: HTTP 429 (Rate Limit), 502/503/504, `ECONNRESET`, `ETIMEDOUT`, transient DB locks.
  * **Non-Retryable (`false`)**: HTTP 400 (Validation / Mapping), 401/403 (Auth / Permissions), 404 (Not Found).
* **Strict Backend Retry Guard (`POST /api/v1/integrations/:id/sync-errors/:errorId/retry`)**:
  * Backend verifies the persisted `SyncError.retryable` state.
  * If `retryable === false`, immediately rejects with HTTP 400 (`NON_RETRYABLE_ERROR`), ignoring any client override flags.
  * If `retryable === true`, increments `retryCount`, marks resolved, spawns a new retry `SyncRun`, and records an audit event.

---

## 7. Integration Dashboard & Health Metrics

* **Integration-Specific Dashboard (`GET /api/v1/integrations/:id/dashboard`)**:
  * Live health evaluation: `HEALTHY`, `DEGRADED`, `UNHEALTHY`, `INACTIVE`.
  * Sync timestamps: `lastSyncedAt`, `lastSuccessfulSync`, and calculated `nextScheduledSync`.
  * Aggregate counters summed across all runs.
  * 5 most recent `SyncRun` and `SyncError` entries.
* **Organization Dashboard (`GET /api/v1/integrations/dashboard`)**:
  * Global status distribution (healthy, degraded, unhealthy, inactive) and organizational aggregate sync counters.

---

## 8. Audit Events

* **Tracked Lifecycle & Config Events**: `INTEGRATION_CREATED`, `INTEGRATION_UPDATED`, `INTEGRATION_DELETED`, `INTEGRATION_CONNECTED`, `INTEGRATION_PAUSED`, `INTEGRATION_RESUMED`, `INTEGRATION_CREDENTIALS_ROTATED`, `INTEGRATION_SYNC_TRIGGERED`, `INTEGRATION_SYNC_CANCELLED`, and `INTEGRATION_SYNC_ERROR_RETRIED`.
* **Deep Sanitization**: Automatically redacts tokens, keys, and passwords before saving to `prisma.auditLog`.

---

## 9. Health Check Probes & Production Configuration

* **`GET /health`**: General application health, database reachability, and environment.
* **`GET /health/live`**: Liveness probe (200 OK with process uptime).
* **`GET /health/ready`**: Readiness probe (200 OK if DB is reachable, 503 Service Unavailable if database is unreachable).
* **Production Validation**:
  * `DATABASE_URL` and `JWT_SECRET` must be set to production-grade values.
  * CORS scoped strictly to allowed frontend origins.
  * Logging configured via Pino with secret redaction.

---

## 10. Complete API Reference

| Method | Endpoint | Description | Auth |
| :--- | :--- | :--- | :--- |
| `GET` | `/health` | Application & Database Health | Public |
| `GET` | `/health/live` | Liveness Probe | Public |
| `GET` | `/health/ready` | Readiness Probe | Public |
| `GET` | `/api/v1/integrations/connectors` | Marketplace Catalog & Schemas | User |
| `GET` | `/api/v1/integrations` | List Connected Integrations | User |
| `POST` | `/api/v1/integrations` | Create / Connect Integration | Admin |
| `GET` | `/api/v1/integrations/:id` | Get Integration Instance Detail | User |
| `PATCH` | `/api/v1/integrations/:id` | Update Integration Config / Status | Admin |
| `DELETE` | `/api/v1/integrations/:id` | Disconnect / Delete Integration | Admin |
| `POST` | `/api/v1/integrations/:id/pause` | Pause Integration | Admin |
| `POST` | `/api/v1/integrations/:id/resume` | Resume Integration | Admin |
| `POST` | `/api/v1/integrations/:id/rotate-credentials` | Rotate Encrypted Credentials | Admin |
| `POST` | `/api/v1/integrations/:id/sync` | Trigger Manual Sync | Sync/Admin |
| `GET` | `/api/v1/integrations/:id/schema` | Discover Provider Schema & Fields | User |
| `GET` | `/api/v1/integrations/:id/mappings` | List Entity Field Mappings | User |
| `POST` | `/api/v1/integrations/:id/mappings` | Create Field Mapping | Admin |
| `GET` | `/api/v1/integrations/:id/mappings/:mappingId` | Get Field Mapping Detail | User |
| `PATCH` | `/api/v1/integrations/:id/mappings/:mappingId` | Update Field Mapping | Admin |
| `DELETE` | `/api/v1/integrations/:id/mappings/:mappingId` | Delete Field Mapping | Admin |
| `POST` | `/api/v1/integrations/:id/mappings/preview` | Preview Safe Transformation | User |
| `GET` | `/api/v1/integrations/:id/sync-runs` | List Paginated Sync Runs | User |
| `GET` | `/api/v1/integrations/:id/sync-runs/:runId` | Get Sync Run Detail & Error Summary | User |
| `POST` | `/api/v1/integrations/:id/sync-runs/:runId/cancel` | Cancel Active Sync Run | Admin |
| `GET` | `/api/v1/integrations/:id/sync-runs/:runId/errors` | List Errors for Specific Run | User |
| `GET` | `/api/v1/integrations/:id/sync-errors` | List All Integration Sync Errors | User |
| `GET` | `/api/v1/integrations/:id/sync-errors/:errorId` | Get Single Sync Error Detail | User |
| `POST` | `/api/v1/integrations/:id/sync-errors/:errorId/retry` | Retry Error with Retry Guard | Admin/Manager |
| `GET` | `/api/v1/integrations/:id/dashboard` | Integration Health & Metrics Dashboard | User |
| `GET` | `/api/v1/integrations/dashboard` | Organization-Wide Dashboard Overview | User |

