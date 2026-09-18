# Production Rollback Runbook — Zyoris Backend

## 1. Production Deployment Specifications

The Zyoris Backend runs as a managed web service on **Render**, backed by a managed **Neon PostgreSQL** database and **AWS S3** private object storage.

| Specification | Production Value | Verification Source |
| :--- | :--- | :--- |
| **Production API URL** | `https://zyoris.onrender.com` | `src/app.ts`, `src/docs/swagger.ts`, live health check |
| **Render Service Name** | `zyoris-backend` | Reported by `/health` (`"service":"zyoris-backend"`) |
| **Deployment Branch** | Configured in **Render Dashboard -> Settings -> Branch** *(Common: `dev`, `main`, `production`, or active release branch)* | Render Web Service configuration |
| **Build Command** | `npm install && npx prisma generate && npx prisma migrate deploy && npm run build` | `DEPLOYMENT.md`, `package.json` |
| **Start Command** | `npm start` (`node dist/app.js`) | `package.json` |
| **Database Provider** | Neon Managed PostgreSQL (`DATABASE_URL`, SSL required) | `DEPLOYMENT.md`, `/health/ready` |
| **Storage Provider** | AWS S3 (`AWS_S3_BUCKET=zyoris`, `AWS_REGION=ap-south-1`) | `src/shared/config.ts` |
| **Node.js Runtime** | Node.js 20 (Alpine / Debian) | `Dockerfile.backend`, Render runtime |

---

## 2. Emergency Rollback Procedures

During an active production incident, choose **Method 1** for immediate mitigation (< 2 minutes). Use **Method 2** if source-control history must be reverted.

### Method 1: Render Dashboard Instant Rollback (Fastest — < 2 Minutes)
*Requires zero rebuild time; instantly redirects live traffic to a previously verified container artifact.*

1. Navigate to the [Render Dashboard](https://dashboard.render.com).
2. Select the **`zyoris-backend`** Web Service.
3. Click on the **Deploys** tab in the service navigation.
4. Locate the last known stable deployment in the history list (prior to the failing release).
5. Click the three dots menu (**`...`**) on that deployment entry and select **Rollback to this deploy**.
6. Render will immediately switch live traffic to that container.
7. Monitor deployment events until the status confirms active.
8. Run the post-rollback smoke test (Section 4).

---

### Method 2: Git Rollback via the Active Deployment Branch
*Use when an automated deploy must be triggered via Git commit history.*

#### Step 1: Identify the Render deployment branch
Check the configured branch in Render Dashboard (**Settings -> Branch**). Typical branches are `dev`, `main`, or `production`. Assign to `<DEPLOY_BRANCH>`.

#### Step 2: Sync and inspect branch history
```bash
git fetch origin
git checkout <DEPLOY_BRANCH>
git pull origin <DEPLOY_BRANCH>
git log -n 5 --oneline
```

#### Step 3: Revert the breaking commit(s)
```bash
# Revert the specific problematic commit without altering past history
git revert <COMMIT_SHA> --no-edit

# Or revert the most recent commit:
git revert HEAD --no-edit
```

#### Step 4: Verify the build locally
```bash
npm run build
```

#### Step 5: Push the revert to trigger automated deployment
```bash
git push origin <DEPLOY_BRANCH>
```
Render will automatically trigger the build pipeline (`npm install && npx prisma generate && npx prisma migrate deploy && npm run build`), apply migrations, and restart the service.

---

## 3. Database Safety & Migration Considerations

### A. Zero-Downtime Additive Migrations
All recent database migrations (`20260910000000_add_task_collaboration`, `20260913000000_add_project_container_features`, `20260914000000_add_attachment_layer`) are strictly **additive**:
- They add new tables (`TaskComment`, `TaskActivity`, `TaskDependency`, `ProjectMember`, `Attachment`) and optional (nullable) foreign keys (`parentTaskId`, `projectId`).
- Zero tables or columns were dropped or renamed.
- **Result:** Older application code running against the newer database schema will **not fail**. An application rollback does **not** require a database schema rollback.

### B. Prohibited Database Operations in Production
- ❌ **NEVER run `npx prisma migrate reset`**: Wipes all tables and causes permanent data loss.
- ❌ **NEVER run `npx prisma db push`**: Bypasses migration records and can desynchronize schema state.
- ❌ **DO NOT manually delete rows from `_prisma_migrations`**: Corrupts migration tracking.

### C. Emergency Database Disaster Recovery
If catastrophic data corruption occurred and requires a full database snapshot restore:
```bash
# The repository includes an interactive backup/restore utility:
bash scripts/db-backup-rollback.sh
# Select Option 2: Restore from backup (WARNING: pg_restore -c drops existing objects before restore)
```
*(Requires PostgreSQL client tools `pg_dump` and `pg_restore` configured with valid `DATABASE_URL`).*

---

## 4. Post-Rollback Health & Verification Checklist

Immediately following any rollback, execute both automated and manual verification:

### 1. Automated Production Smoke Tests
Run the project's live smoke test runner:
```bash
npx ts-node src/scripts/productionSmokeTest.ts
```
Expected result: **22/22 tests passed (100%)**.

### 2. Manual HTTP Health Probes
Verify core endpoints against `https://zyoris.onrender.com`:

| Probe / Action | Command / URL | Expected Response |
| :--- | :--- | :--- |
| **Health Check** | `GET https://zyoris.onrender.com/health` | `HTTP 200` `{"status":"ok","db":"reachable"}` |
| **Readiness Check** | `GET https://zyoris.onrender.com/health/ready` | `HTTP 200` `{"status":"ok","db":"ready"}` |
| **Liveness Check** | `GET https://zyoris.onrender.com/health/live` | `HTTP 200` `{"status":"ok","uptime":...}` |
| **OpenAPI Docs** | `GET https://zyoris.onrender.com/docs.json` | `HTTP 200` with valid JSON specification |
| **Auth Guard** | `GET https://zyoris.onrender.com/workspace/my-tasks` | `HTTP 401 Unauthorized` |
| **Uploads Guard** | `GET https://zyoris.onrender.com/uploads/file.pdf` | `HTTP 401 Unauthorized` (Static download blocked) |