import express from 'express';
import { workspaceRouter } from './src/routes/workspace';
import { errorHandler } from './src/middleware/errorHandler';
import { prisma } from './src/lib/prisma';
import { randomUUID } from 'crypto';
import { signAccessToken } from './src/middleware/auth';

async function runTests() {
  let org = await prisma.organization.findFirst();
  if (!org) {
    org = await prisma.organization.create({
      data: {
        name: 'Test Org',
        slug: 'test-org-' + randomUUID().slice(0, 8)
      }
    });
  }

  let user = await prisma.user.findFirst({ where: { organizationId: org.id } });
  if (!user) {
    user = await prisma.user.create({
      data: {
        email: `test-${randomUUID()}@example.com`,
        name: 'Test User',
        organizationId: org.id,
        role: 'ADMIN',
        authProvider: 'LOCAL'
      }
    });
  }

  const validToken = signAccessToken({
    userId: user.id,
    role: user.role,
    organizationId: user.organizationId
  });

  const app = express();
  app.use(express.json());
  
  // Note: we no longer need the mock auth middleware because workspaceRouter uses requireAuth directly now.
  // But wait, requireAuth relies on requireOrganization for the organization context in the original app.ts.
  // Wait, no! requireAuth fetches the user from the DB and sets req.user.organizationId inside auth.ts.
  
  app.use('/workspace', workspaceRouter);
  app.use(errorHandler);

  const server = app.listen(0, async () => {
    const port = (server.address() as any).port;
    const baseUrl = `http://localhost:${port}/workspace/pages`;

    try {
      console.log('--- 4-CASE SIMULATION LOOP ---');

      // 1. No Auth Token Sent
      const res1 = await fetch(baseUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: 'Test 1' })
      });
      console.log(`Test 1 (No Auth Token): ${res1.status}`);

      // 2. Valid Auth Token, but missing "title"
      const res2 = await fetch(baseUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${validToken}` },
        body: JSON.stringify({ icon: '📄' })
      });
      console.log(`Test 2 (Missing title): ${res2.status}`);

      // 3. Valid Auth Token + Exact Payload
      const res3 = await fetch(baseUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${validToken}` },
        body: JSON.stringify({ title: "page1", icon: "📄" })
      });
      console.log(`Test 3 (Exact Payload): ${res3.status}`);

      // 4. Valid Auth Token + Malicious Injected organizationId
      const res4 = await fetch(baseUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${validToken}` },
        body: JSON.stringify({ title: "page2", icon: "📄", organizationId: "malicious-org-id" })
      });
      console.log(`Test 4 (Malicious Injected organizationId): ${res4.status}`);

    } catch (err) {
      console.error('Error during tests:', err);
    } finally {
      server.close();
      await prisma.$disconnect();
    }
  });
}

runTests().catch(console.error);
