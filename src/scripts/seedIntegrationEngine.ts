import { prisma } from "../lib/prisma";

export async function seedIntegrationEngine() {
  console.log("🌱 Seeding Integration Engine persistence fixtures...");

  // 1. Resolve or create target organization
  const organization = await prisma.organization.upsert({
    where: { slug: "zyoris" },
    create: {
      name: "Zyoris",
      slug: "zyoris",
      isActive: true,
    },
    update: {},
  });

  const organizationId = organization.id;

  // 2. Seed HubSpot CRM Integration
  const hubspotIntegration = await prisma.integration.upsert({
    where: {
      organizationId_provider_name: {
        organizationId,
        provider: "HUBSPOT",
        name: "HubSpot Production CRM",
      },
    },
    create: {
      organizationId,
      name: "HubSpot Production CRM",
      provider: "HUBSPOT",
      category: "CRM",
      status: "ACTIVE",
      description: "Primary HubSpot CRM connector for contact and deal synchronization.",
      config: {
        portalId: "19827364",
        syncIntervalMinutes: 15,
        syncDeals: true,
        syncContacts: true,
        webhookUrl: "https://api.zyoris.local/webhooks/hubspot",
      },
      metadata: {
        hubspotTier: "Enterprise",
        installedBy: "admin@zyoris.local",
        region: "na1",
      },
      enabled: true,
      lastSyncedAt: new Date(),
    },
    update: {
      status: "ACTIVE",
      lastSyncedAt: new Date(),
    },
  });

  // 3. Seed Stripe Payment Integration
  const stripeIntegration = await prisma.integration.upsert({
    where: {
      organizationId_provider_name: {
        organizationId,
        provider: "STRIPE",
        name: "Stripe Billing & Invoicing",
      },
    },
    create: {
      organizationId,
      name: "Stripe Billing & Invoicing",
      provider: "STRIPE",
      category: "PAYMENT",
      status: "ACTIVE",
      description: "Payment and invoice synchronization with Stripe live mode account.",
      config: {
        accountId: "acct_1N0982ZyorisProd",
        syncInvoices: true,
        syncCustomers: true,
        currency: "USD",
      },
      metadata: {
        apiVersion: "2023-10-16",
        mode: "live",
      },
      enabled: true,
      lastSyncedAt: new Date(),
    },
    update: {
      status: "ACTIVE",
      lastSyncedAt: new Date(),
    },
  });

  // 4. Seed Credentials for HubSpot (OAuth2)
  const existingHubspotCred = await prisma.integrationCredential.findFirst({
    where: {
      organizationId,
      integrationId: hubspotIntegration.id,
    },
  });

  if (!existingHubspotCred) {
    await prisma.integrationCredential.create({
      data: {
        organizationId,
        integrationId: hubspotIntegration.id,
        authType: "OAUTH2",
        encryptedAccessToken: "enc_oauth_access_token_mock_hb_1234567890",
        encryptedRefreshToken: "enc_oauth_refresh_token_mock_hb_0987654321",
        tokenExpiresAt: new Date(Date.now() + 8 * 60 * 60 * 1000),
        clientId: "hb_client_id_zyoris_prod",
        clientSecret: "enc_client_secret_zyoris_prod",
        metadata: {
          scopes: ["crm.objects.contacts.read", "crm.objects.deals.read", "crm.schemas.contacts.read"],
          tokenType: "Bearer",
        },
        isActive: true,
        lastUsedAt: new Date(),
      },
    });
  }

  // 5. Seed Credentials for Stripe (API Key & Webhook Secret)
  const existingStripeCred = await prisma.integrationCredential.findFirst({
    where: {
      organizationId,
      integrationId: stripeIntegration.id,
    },
  });

  if (!existingStripeCred) {
    await prisma.integrationCredential.create({
      data: {
        organizationId,
        integrationId: stripeIntegration.id,
        authType: "API_KEY",
        encryptedApiKey: "enc_rk_live_mock_51N9382StripeZyorisKey",
        webhookSecret: "whsec_mock_zyoris_stripe_signing_key_4432",
        metadata: {
          keyType: "restricted",
          allowedResources: ["invoices", "customers", "charges"],
        },
        isActive: true,
        lastUsedAt: new Date(),
      },
    });
  }

  // 6. Seed Mappings for HubSpot
  await prisma.integrationMapping.upsert({
    where: {
      organizationId_integrationId_sourceEntity_targetEntity_direction: {
        organizationId,
        integrationId: hubspotIntegration.id,
        sourceEntity: "contacts",
        targetEntity: "Lead",
        direction: "INBOUND",
      },
    },
    create: {
      organizationId,
      integrationId: hubspotIntegration.id,
      sourceEntity: "contacts",
      targetEntity: "Lead",
      direction: "INBOUND",
      fieldMappings: [
        { sourceField: "email", targetField: "email", required: true, isKey: true },
        { sourceField: "firstname", targetField: "name", transform: "concat_fullname" },
        { sourceField: "phone", targetField: "phone" },
        { sourceField: "company", targetField: "company" },
        { sourceField: "lifecyclestage", targetField: "status", defaultValue: "NEW" },
      ],
      transformRules: {
        nameStrategy: "firstname + ' ' + lastname",
        normalizePhone: true,
      },
      filterConfig: {
        excludeLifecycleStages: ["subscriber", "other"],
      },
      isActive: true,
    },
    update: {
      isActive: true,
    },
  });

  await prisma.integrationMapping.upsert({
    where: {
      organizationId_integrationId_sourceEntity_targetEntity_direction: {
        organizationId,
        integrationId: hubspotIntegration.id,
        sourceEntity: "deals",
        targetEntity: "Deal",
        direction: "INBOUND",
      },
    },
    create: {
      organizationId,
      integrationId: hubspotIntegration.id,
      sourceEntity: "deals",
      targetEntity: "Deal",
      direction: "INBOUND",
      fieldMappings: [
        { sourceField: "hs_object_id", targetField: "externalId", required: true, isKey: true },
        { sourceField: "dealname", targetField: "name", required: true },
        { sourceField: "amount", targetField: "amount", defaultValue: 0 },
        { sourceField: "dealstage", targetField: "stage", defaultValue: "PROSPECT" },
        { sourceField: "closedate", targetField: "closeDate" },
      ],
      isActive: true,
    },
    update: {
      isActive: true,
    },
  });

  // 7. Seed Mappings for Stripe
  await prisma.integrationMapping.upsert({
    where: {
      organizationId_integrationId_sourceEntity_targetEntity_direction: {
        organizationId,
        integrationId: stripeIntegration.id,
        sourceEntity: "invoices",
        targetEntity: "Invoice",
        direction: "INBOUND",
      },
    },
    create: {
      organizationId,
      integrationId: stripeIntegration.id,
      sourceEntity: "invoices",
      targetEntity: "Invoice",
      direction: "INBOUND",
      fieldMappings: [
        { sourceField: "id", targetField: "invoiceNumber", required: true, isKey: true },
        { sourceField: "amount_due", targetField: "total", transform: "divide_by_100" },
        { sourceField: "status", targetField: "status" },
        { sourceField: "due_date", targetField: "dueDate" },
      ],
      isActive: true,
    },
    update: {
      isActive: true,
    },
  });

  // 8. Seed SyncCursors
  await prisma.syncCursor.upsert({
    where: {
      organizationId_integrationId_entityType_cursorKey: {
        organizationId,
        integrationId: hubspotIntegration.id,
        entityType: "contacts",
        cursorKey: "last_modified_date",
      },
    },
    create: {
      organizationId,
      integrationId: hubspotIntegration.id,
      entityType: "contacts",
      cursorKey: "last_modified_date",
      cursorValue: new Date(Date.now() - 3600 * 1000).toISOString(),
      metadata: {
        pageSize: 100,
        lastBatchCount: 150,
      },
      lastSyncedAt: new Date(),
    },
    update: {
      lastSyncedAt: new Date(),
    },
  });

  await prisma.syncCursor.upsert({
    where: {
      organizationId_integrationId_entityType_cursorKey: {
        organizationId,
        integrationId: stripeIntegration.id,
        entityType: "invoices",
        cursorKey: "starting_after",
      },
    },
    create: {
      organizationId,
      integrationId: stripeIntegration.id,
      entityType: "invoices",
      cursorKey: "starting_after",
      cursorValue: "in_1Q2w3e4r5t6y7u8i",
      metadata: {
        limit: 50,
        hasMore: false,
      },
      lastSyncedAt: new Date(),
    },
    update: {
      lastSyncedAt: new Date(),
    },
  });

  // 9. Seed Successful SyncRun for HubSpot
  const hubspotSyncRun = await prisma.syncRun.create({
    data: {
      organizationId,
      integrationId: hubspotIntegration.id,
      entityType: "contacts",
      direction: "INBOUND",
      trigger: "SCHEDULED",
      status: "SUCCESS",
      startedAt: new Date(Date.now() - 30 * 60 * 1000),
      completedAt: new Date(Date.now() - 28 * 60 * 1000),
      totalRecords: 150,
      processedRecords: 150,
      successfulRecords: 150,
      failedRecords: 0,
      skippedRecords: 0,
      metadata: {
        durationMs: 120000,
        batchSize: 100,
        syncMode: "INCREMENTAL",
      },
    },
  });

  // 10. Seed Partial Failure SyncRun for Stripe with SyncErrors
  const stripeSyncRun = await prisma.syncRun.create({
    data: {
      organizationId,
      integrationId: stripeIntegration.id,
      entityType: "invoices",
      direction: "INBOUND",
      trigger: "MANUAL",
      status: "PARTIAL_SUCCESS",
      startedAt: new Date(Date.now() - 15 * 60 * 1000),
      completedAt: new Date(Date.now() - 14 * 60 * 1000),
      totalRecords: 50,
      processedRecords: 50,
      successfulRecords: 48,
      failedRecords: 2,
      skippedRecords: 0,
      errorMessage: "2 records failed validation or customer reference checks.",
      metadata: {
        durationMs: 60000,
        triggeredBy: "admin@zyoris.local",
      },
    },
  });

  // Seed SyncErrors for the Stripe sync run
  await prisma.syncError.createMany({
    data: [
      {
        organizationId,
        syncRunId: stripeSyncRun.id,
        externalId: "in_err_stripe_9901",
        entityType: "Invoice",
        errorCode: "INVALID_CUSTOMER_REFERENCE",
        errorMessage: "Customer 'cus_unknown_404' could not be resolved to a local Contact or Company.",
        rawPayload: {
          id: "in_err_stripe_9901",
          customer: "cus_unknown_404",
          amount_due: 12000,
          currency: "usd",
        },
        retryable: true,
        retryCount: 1,
        resolved: false,
      },
      {
        organizationId,
        syncRunId: stripeSyncRun.id,
        externalId: "in_err_stripe_9902",
        entityType: "Invoice",
        errorCode: "CURRENCY_MISMATCH",
        errorMessage: "Line item currency 'JPY' does not match organization primary base currency.",
        rawPayload: {
          id: "in_err_stripe_9902",
          customer: "cus_valid_101",
          amount_due: 500000,
          currency: "jpy",
        },
        retryable: false,
        retryCount: 0,
        resolved: false,
      },
    ],
  });

  // 11. Seed WebhookEvents
  await prisma.webhookEvent.upsert({
    where: {
      organizationId_source_eventId: {
        organizationId,
        source: "HUBSPOT",
        eventId: "evt_hubspot_mock_771029",
      },
    },
    create: {
      organizationId,
      integrationId: hubspotIntegration.id,
      eventId: "evt_hubspot_mock_771029",
      source: "HUBSPOT",
      eventType: "contact.creation",
      status: "PROCESSED",
      payload: {
        portalId: 19827364,
        objectId: 8847291,
        propertyName: "email",
        propertyValue: "carter.growth@techpulse.io",
        changeSource: "CRM_UI",
        eventId: "evt_hubspot_mock_771029",
      },
      headers: {
        "x-hubspot-signature-v3": "mock_signature_sha256_hubspot_valid",
        "user-agent": "HubSpot-Webhooks/1.0",
      },
      receivedAt: new Date(Date.now() - 45 * 60 * 1000),
      processedAt: new Date(Date.now() - 44 * 60 * 1000),
    },
    update: {
      status: "PROCESSED",
    },
  });

  await prisma.webhookEvent.upsert({
    where: {
      organizationId_source_eventId: {
        organizationId,
        source: "STRIPE",
        eventId: "evt_stripe_mock_9928172",
      },
    },
    create: {
      organizationId,
      integrationId: stripeIntegration.id,
      eventId: "evt_stripe_mock_9928172",
      source: "STRIPE",
      eventType: "invoice.payment_succeeded",
      status: "PENDING",
      payload: {
        id: "evt_stripe_mock_9928172",
        type: "invoice.payment_succeeded",
        data: {
          object: {
            id: "in_1N9382ZyorisLive",
            customer: "cus_N8372918",
            amount_paid: 250000,
            currency: "usd",
            status: "paid",
          },
        },
      },
      headers: {
        "stripe-signature": "t=1756029182,v1=mock_stripe_signature_hash_valid",
        "content-type": "application/json",
      },
      receivedAt: new Date(),
    },
    update: {
      status: "PENDING",
    },
  });

  console.log("✅ Integration Engine persistence fixtures seeded successfully for organization 'Zyoris'.");
}

