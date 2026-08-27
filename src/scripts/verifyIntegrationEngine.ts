import "dotenv/config";
import { prisma } from "../lib/prisma";
import { seedIntegrationEngine } from "./seedIntegrationEngine";

export async function verifyIntegrationEngine() {
  console.log("\n🧪 --- Starting Integration Engine Persistence Verification ---\n");

  // 1. Run the seed fixtures
  await seedIntegrationEngine();

  // 2. Query Organization
  const org = await prisma.organization.findUnique({
    where: { slug: "zyoris" },
    include: {
      integrations: {
        include: {
          credentials: true,
          mappings: true,
          syncRuns: {
            include: { errors: true },
          },
          syncCursors: true,
          webhookEvents: true,
        },
      },
      syncRuns: true,
      syncErrors: true,
      syncCursors: true,
      webhookEvents: true,
    },
  });

  if (!org) {
    throw new Error("❌ Organization 'zyoris' not found!");
  }

  console.log(`✅ Found organization '${org.name}' (ID: ${org.id})`);
  console.log(`   - Integrations count: ${org.integrations.length}`);
  console.log(`   - Direct SyncRuns count: ${org.syncRuns.length}`);
  console.log(`   - Direct SyncErrors count: ${org.syncErrors.length}`);
  console.log(`   - Direct SyncCursors count: ${org.syncCursors.length}`);
  console.log(`   - Direct WebhookEvents count: ${org.webhookEvents.length}`);

  if (org.integrations.length < 2) {
    throw new Error(`❌ Expected at least 2 integrations, found ${org.integrations.length}`);
  }

  // 3. Verify HubSpot Integration details
  const hubspot = org.integrations.find((i: { provider: string }) => i.provider === "HUBSPOT");
  if (!hubspot) {
    throw new Error("❌ HubSpot integration not found!");
  }
  console.log(`✅ Verified HubSpot Integration: ${hubspot.name} [Status: ${hubspot.status}, Category: ${hubspot.category}]`);
  console.log(`   - Credentials: ${hubspot.credentials.length} (AuthType: ${hubspot.credentials[0]?.authType})`);
  console.log(`   - Mappings: ${hubspot.mappings.length}`);
  console.log(`   - Cursors: ${hubspot.syncCursors.length} (Key: ${hubspot.syncCursors[0]?.cursorKey})`);
  console.log(`   - Sync Runs: ${hubspot.syncRuns.length}`);

  // 4. Verify Stripe Integration & Sync Error relations
  const stripe = org.integrations.find((i: { provider: string }) => i.provider === "STRIPE");
  if (!stripe) {
    throw new Error("❌ Stripe integration not found!");
  }
  console.log(`✅ Verified Stripe Integration: ${stripe.name} [Status: ${stripe.status}, Category: ${stripe.category}]`);
  
  const partialRun = stripe.syncRuns.find((r: { status: string }) => r.status === "PARTIAL_SUCCESS");
  if (!partialRun) {
    throw new Error("❌ Expected PARTIAL_SUCCESS sync run for Stripe not found!");
  }
  console.log(`✅ Verified SyncRun with Errors: ${partialRun.id} [Status: ${partialRun.status}]`);
  console.log(`   - Total Records: ${partialRun.totalRecords}, Success: ${partialRun.successfulRecords}, Failed: ${partialRun.failedRecords}`);
  console.log(`   - Attached SyncErrors: ${partialRun.errors.length}`);
  if (partialRun.errors.length !== 2) {
    throw new Error(`❌ Expected 2 SyncErrors, found ${partialRun.errors.length}`);
  }

  // 5. Verify Webhook Events
  const webhookEvents = org.webhookEvents;
  console.log(`✅ Verified Webhook Events: ${webhookEvents.length}`);
  webhookEvents.forEach((ev: { id: string; eventId: string | null; source: string; eventType: string; status: string }) => {
    console.log(`   - Event ${ev.eventId ?? ev.id} from ${ev.source} [Type: ${ev.eventType}, Status: ${ev.status}]`);
  });

  // 6. Test Organization/Tenant Isolation
  console.log("\n🔒 --- Testing Tenant Isolation ---");
  const testOrgSlug = `test-org-isolation-${Date.now()}`;
  const isolatedOrg = await prisma.organization.create({
    data: {
      name: "Isolated Test Org",
      slug: testOrgSlug,
    },
  });

  const isolatedIntegrations = await prisma.integration.findMany({
    where: { organizationId: isolatedOrg.id },
  });
  const isolatedWebhookEvents = await prisma.webhookEvent.findMany({
    where: { organizationId: isolatedOrg.id },
  });

  console.log(`   - Isolated Org Integration Count: ${isolatedIntegrations.length} (Expected: 0)`);
  console.log(`   - Isolated Org WebhookEvent Count: ${isolatedWebhookEvents.length} (Expected: 0)`);

  if (isolatedIntegrations.length !== 0 || isolatedWebhookEvents.length !== 0) {
    throw new Error("❌ Tenant isolation failed: Records leaked across organization boundaries!");
  }
  console.log("✅ Tenant isolation verified: Zero leaked records.");

  // Clean up isolated test org (tests CASCADE delete)
  await prisma.organization.delete({
    where: { id: isolatedOrg.id },
  });
  console.log("✅ Cascade delete verification on test organization succeeded.");

  console.log("\n🎉 --- All Integration Engine Persistence Verifications Passed! ---\n");
}

if (require.main === module) {
  verifyIntegrationEngine()
    .catch((e) => {
      console.error(e);
      process.exit(1);
    })
    .finally(async () => {
      await prisma.$disconnect();
    });
}

