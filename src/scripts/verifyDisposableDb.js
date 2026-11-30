const fs = require('fs');
const dotenv = require('dotenv');
const { PrismaClient } = require('@prisma/client');

// Force read from .env.test
const envTest = dotenv.parse(fs.readFileSync('.env.test', 'utf8'));
const localUrl = envTest.DATABASE_URL;

if (!localUrl.includes('localhost:5433')) {
  console.error('SAFETY VIOLATION: URL is not localhost:5433');
  process.exit(1);
}

const disposableUrl = localUrl.replace('/zyoris_test', '/zyoris_test_stage9b_disposable');
console.log('Connecting to LOCAL DISPOSABLE DB:', disposableUrl.replace(/:[^:@]+@/, ':****@'));

const prisma = new PrismaClient({ datasources: { db: { url: disposableUrl } } });

async function verify() {
  const glTables = await prisma.$queryRaw`
    SELECT table_name 
    FROM information_schema.tables 
    WHERE table_schema = 'public' 
      AND table_name IN ('Account', 'FiscalYear', 'AccountingPeriod', 'GeneralLedgerSetting')
    ORDER BY table_name;
  `;
  console.log('GL_TABLES_FOUND:', glTables);

  const constraints = await prisma.$queryRaw`
    SELECT t.relname as table_name, c.conname, c.contype, pg_get_constraintdef(c.oid) as def
    FROM pg_constraint c
    JOIN pg_class t ON c.conrelid = t.oid
    WHERE t.relname IN ('Account', 'FiscalYear', 'AccountingPeriod', 'GeneralLedgerSetting')
    ORDER BY t.relname, conname;
  `;
  console.log('CONSTRAINTS_COUNT:', constraints.length);
  for (const c of constraints) {
    console.log(`[${c.table_name}] ${c.conname} (${c.contype}): ${c.def}`);
  }

  // Query Indexes
  const indexes = await prisma.$queryRaw`
    SELECT tablename, indexname, indexdef
    FROM pg_indexes
    WHERE schemaname = 'public' 
      AND tablename IN ('Account', 'FiscalYear', 'AccountingPeriod', 'GeneralLedgerSetting')
    ORDER BY tablename, indexname;
  `;
  console.log('\nINDEXES_COUNT:', indexes.length);
  for (const idx of indexes) {
    console.log(`[${idx.tablename}] ${idx.indexname}: ${idx.indexdef}`);
  }

  await prisma.$disconnect();
}

verify().catch((e) => {
  console.error('VERIFICATION_ERROR:', e);
  process.exit(1);
});
