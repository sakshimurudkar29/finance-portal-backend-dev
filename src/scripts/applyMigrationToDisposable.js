const fs = require('fs');
const { execFileSync } = require('child_process');
const dotenv = require('dotenv');

// 1. Safety verification
const envTest = dotenv.parse(fs.readFileSync('.env.test', 'utf8'));
const localUrl = envTest.DATABASE_URL;
if (!localUrl.includes('localhost:5433') || !localUrl.includes('zyoris_test')) {
  console.error('SAFETY VIOLATION: URL is not isolated localhost:5433 test database!');
  process.exit(1);
}

const targetDb = 'zyoris_test_stage9b_disposable';
console.log(`[SAFETY CONFIRMED] Target host: localhost:5433 | Target DB: ${targetDb}`);

const psqlPath = 'C:\\Program Files\\PostgreSQL\\16\\bin\\psql.exe';
const migrationFile = 'prisma/migrations/20261130000000_stage_9b_general_ledger_foundation/migration.sql';

console.log(`Executing ${migrationFile} against ${targetDb}...`);
const output = execFileSync(psqlPath, [
  '-h', 'localhost',
  '-p', '5433',
  '-U', 'test',
  '-d', targetDb,
  '-f', migrationFile
], {
  env: {
    PGPASSWORD: 'postgresql',
    SystemRoot: process.env.SystemRoot,
    PATH: process.env.PATH
  }
});

console.log('PSQL OUTPUT:\n', output.toString());
console.log('Migration successfully applied to disposable database!');
