const { execSync } = require('child_process');
require('dotenv').config({ path: '.env.test' });

const disposableUrl = process.env.DATABASE_URL.replace('/zyoris_test', '/zyoris_test_stage9b_disposable');
console.log('Targeting disposable database for Gate A:', disposableUrl.replace(/:[^:@]+@/, ':****@'));

try {
  const output = execSync('node ./node_modules/prisma/build/index.js migrate deploy', {
    env: { ...process.env, DATABASE_URL: disposableUrl },
    stdio: 'pipe',
  });
  console.log('MIGRATION_DEPLOY_OUTPUT:\n', output.toString());
} catch (err) {
  console.error('MIGRATION_DEPLOY_FAILED:\n', err.stdout ? err.stdout.toString() : err.message);
  process.exit(1);
}
