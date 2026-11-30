const { PrismaClient } = require('@prisma/client');
require('dotenv').config({ path: '.env.test' });

const prisma = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL } } });

async function check() {
  const migrations = await prisma.$queryRaw`
    SELECT migration_name FROM _prisma_migrations WHERE migration_name LIKE '%stage_9b%';
  `;
  console.log('MIGRATIONS_IN_ZYORIS_TEST:', migrations);

  const glTables = await prisma.$queryRaw`
    SELECT table_name 
    FROM information_schema.tables 
    WHERE table_schema = 'public' 
      AND table_name IN ('Account', 'FiscalYear', 'AccountingPeriod', 'GeneralLedgerSetting');
  `;
  console.log('GL_TABLES_IN_ZYORIS_TEST:', glTables);

  await prisma.$disconnect();
}

check().catch(console.error);
