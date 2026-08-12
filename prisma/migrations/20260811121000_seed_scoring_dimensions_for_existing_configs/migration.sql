-- Version 1 configurations migrated from LeadScoreConfig predate dimensions.
-- Seed the canonical dimensions once so historical snapshots remain explainable.
INSERT INTO "ScoreDimension" ("id", "organizationId", "configId", "key", "label", "weight", "createdAt")
SELECT
  md5(config."id" || ':' || dimensions."key"),
  config."organizationId",
  config."id",
  dimensions."key",
  dimensions."label",
  1,
  CURRENT_TIMESTAMP
FROM "OrgScoringConfig" AS config
CROSS JOIN (
  VALUES
    ('source', 'Lead source'),
    ('engagement', 'Engagement'),
    ('age', 'Lead freshness'),
    ('status', 'Lead status'),
    ('assigned', 'Ownership')
) AS dimensions("key", "label")
ON CONFLICT ("configId", "key") DO NOTHING;
