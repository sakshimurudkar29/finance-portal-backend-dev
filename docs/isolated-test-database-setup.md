# Isolated Test Database Setup & Architecture Guide

**Project**: Zyoris Finance Portal (`zyoris-backend`)  
**Scope**: Backend Development & Safe Integration Testing  
**Document Version**: 1.0  
**Status**: APPROVED PREREQUISITE FOR STAGE 0  

---

## 1. Safety Mandate & Objective

To prevent any possibility of database writes, accidental schema changes, or data corruption against the shared Neon PostgreSQL production database, **all database integration testing must be executed against a completely isolated, local containerized PostgreSQL instance**.

### Core Safety Principle: `NODE_ENV=test` is Not a Database Safety Boundary
In standard Node.js / Prisma architectures, `NODE_ENV=test` does **not** change the database endpoint. If `.env` contains a connection string pointing to Neon (`*.neon.tech`), any test or script executing un-mocked Prisma queries will write directly to the Neon production database regardless of `NODE_ENV`.

To eliminate this hazard, Zyoris enforces programmatic safety guards (`src/lib/dbSafetyGuard.ts`) that inspect the database hostname before any connection attempt.

---

## 2. Technical Requirements for Isolated Test Database

| Requirement | Specification | Reason |
| :--- | :--- | :--- |
| **Engine** | PostgreSQL 16 (Alpine Linux) | Matches PostgreSQL 16 features on Neon. |
| **Host** | `localhost` or `127.0.0.1` | Strictly local loopback interface. |
| **Port** | `5433` (Non-default port) | Avoids conflicts with local default Postgres (`5432`). |
| **Database Name** | `zyoris_test` | Clearly distinct from production database names. |
| **User / Password** | `test` / `test` | Ephemeral test credentials. |
| **Isolation Level** | Local Docker container or local VM | Physical separation from network and cloud databases. |

---

## 3. Step-by-Step Provisioning Guide

### Step 3.1: Start the Local Test Database Container
Run the following Docker command in PowerShell or terminal:

```bash
docker run -d \
  --name zyoris-test-db \
  -p 5433:5432 \
  -e POSTGRES_DB=zyoris_test \
  -e POSTGRES_USER=test \
  -e POSTGRES_PASSWORD=test \
  postgres:16-alpine
```

### Step 3.2: Verify Container Health
Verify that the container is running and accepting connections:

```bash
docker ps --filter "name=zyoris-test-db"
docker exec -it zyoris-test-db pg_isready -U test -d zyoris_test
```

Expected output:
```
/var/run/postgresql:5432 - accepting connections
```

### Step 3.3: Configure Test Environment Variables
Create a local `.env.test` file (never committed to git) with the dedicated isolated connection string:

```ini
# .env.test - ISOLATED LOCAL TEST DATABASE ONLY
DATABASE_URL=postgresql://test:test@localhost:5433/zyoris_test
NODE_ENV=test
JWT_SECRET=isolated-test-secret-key-32-chars-min
JWT_REFRESH_SECRET=isolated-test-refresh-secret-32-chars
PORT=4001
```

### Step 3.4: Deploy Schema to Isolated Test Database Only
Once the container is active and `DATABASE_URL` is set to `localhost:5433`, run Prisma migration against the test database:

```bash
# Apply schema to local test database ONLY
npx prisma db push --skip-generate
```

---

## 4. Programmatic Database Safety Guard (`src/lib/dbSafetyGuard.ts`)

The backend includes a safety guard utility at `src/lib/dbSafetyGuard.ts` that programmatically evaluates the connection string:

### Banned Host Patterns
Any connection string containing these domains is rejected with an `UnsafeDatabaseError`:
- `*.neon.tech`, `*.neon.database`
- `*.amazonaws.com`, `*.rds.amazonaws.com`
- `*.azure.com`, `*.windows.net`
- `*.cloud.google.com`
- `*.supabase.co`, `*.supabase.in`
- Non-loopback IP addresses (public IPs, remote VPCs)

### Permitted Isolated Hosts
Only loopback connections are permitted:
- `localhost`
- `127.0.0.1`
- `::1`

### Usage Example in Test & Migration Scripts
```typescript
import { assertIsolatedDatabase } from "../lib/dbSafetyGuard";

// Throws immediately if DATABASE_URL points to Neon or any remote host
assertIsolatedDatabase(process.env.DATABASE_URL);
```

---

## 5. Teardown & Reset Instructions

To reset or wipe test data:
```bash
# Stop and remove the test container and its volume
docker rm -f zyoris-test-db

# Re-create fresh clean container
docker run -d --name zyoris-test-db -p 5433:5432 -e POSTGRES_DB=zyoris_test -e POSTGRES_USER=test -e POSTGRES_PASSWORD=test postgres:16-alpine
```

---

## 6. Current Operating Mode

Until the user explicitly provisions the local Docker container and confirms its availability:
- **ALL tests will run using in-memory mocked interfaces (`mockPrisma`)**.
- **NO migrations, seeds, or connections will be attempted against any database**.
