import request from 'supertest';
import { app } from '../app';
import { prisma } from '../lib/prisma';
import { signAccessToken } from '../middleware/auth';
import { AgentStatus, AgentPermissionLevel, AgentRiskTier } from '@prisma/client';

describe('Day 3 Audit Tests (Issues 22 & 23)', () => {
  const orgId = 'day3-org-123';
  let adminToken: string;
  let userToken: string;
  let agentId: string;
  let versionId: string;

  beforeAll(async () => {
    adminToken = signAccessToken({ userId: 'day3-admin', organizationId: orgId, role: 'ADMIN' });
    userToken = signAccessToken({ userId: 'day3-user', organizationId: orgId, role: 'USER' });

    const org = await prisma.organization.create({
      data: { id: orgId, name: 'Day 3 Org', slug: 'day3-org' }
    });

    const adminRole = await prisma.role.upsert({
      where: { name: 'ADMIN' },
      update: {},
      create: { name: 'ADMIN' }
    });

    const userRole = await prisma.role.upsert({
      where: { name: 'USER' },
      update: {},
      create: { name: 'USER' }
    });

    await prisma.user.create({
      data: { id: 'day3-admin', email: 'admin@day3.com', name: 'Admin', organizationId: orgId, roleId: adminRole.id, isActive: true, isSuspended: false, password: 'test' }
    });

    await prisma.user.create({
      data: { id: 'day3-user', email: 'user@day3.com', name: 'User', organizationId: orgId, roleId: userRole.id, isActive: true, isSuspended: false, password: 'test' }
    });

    const agent = await prisma.agent.create({
      data: {
        organizationId: orgId,
        name: 'Day 3 Agent',
        slug: 'day3-agent',
        purpose: 'Test agent',
        riskTier: AgentRiskTier.LOW,
        permissionLevel: AgentPermissionLevel.READ_ONLY,
        status: AgentStatus.ACTIVE,
      }
    });
    agentId = agent.id;

    const version = await prisma.agentVersion.create({
      data: {
        agentId: agent.id,
        version: '1.0.0',
        changelog: 'Initial version',
        modelPolicy: { model: 'test-model' },
        memoryPolicy: { retain: true },
        allowedTools: ['tool1'],
        dataScope: { scope: 'all' },
        status: 'PUBLISHED'
      }
    });
    versionId = version.id;
  });

  afterAll(async () => {
    await prisma.agentVersion.deleteMany({ where: { agentId } });
    await prisma.agent.deleteMany({ where: { id: agentId } });
    await prisma.user.deleteMany({ where: { organizationId: orgId } });
    await prisma.organization.deleteMany({ where: { id: orgId } });
    await prisma.$disconnect();
  });

  describe('Angle 1: Execution API Error Handling (Issue 23)', () => {
    it('should return 404 for non-existent agent execution, not crash', async () => {
      const res = await request(app)
        .post('/api/agents/execute')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          agentId: 'non-existent',
          action: 'read'
        });
      
      expect(res.status).toBe(404);
      expect(res.body).toHaveProperty('error');
    });

    it('should return 403 when execute returns blocked (invalid action), not crash', async () => {
      const res = await request(app)
        .post('/api/agents/execute')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          agentId,
          action: 'unknown_unmapped_action_that_returns_null'
        });
      
      expect(res.status).toBe(403);
      expect(res.body).toHaveProperty('success', false);
    });

    it('should handle malformed execution ID gracefully in ledger get', async () => {
      const res = await request(app)
        .get('/api/agent-ledger/malformed_id_123')
        .set('Authorization', `Bearer ${adminToken}`);
      
      expect(res.status).toBe(404);
    });
  });

  describe('Angle 2: Model Versions API Enforcement (Issue 22)', () => {
    it('USER should get 403 on createVersion', async () => {
      const res = await request(app)
        .post(`/api/agents/${agentId}/versions`)
        .set('Authorization', `Bearer ${userToken}`)
        .send({ version: '1.1.0' });
      
      expect(res.status).toBe(403);
    });

    it('USER should get 403 on promoteVersion', async () => {
      const res = await request(app)
        .post(`/api/agents/${agentId}/versions/${versionId}/promote`)
        .set('Authorization', `Bearer ${userToken}`);
      
      expect(res.status).toBe(403);
    });
  });

  describe('Angle 3: Model Versions API Data Masking (Issue 22)', () => {
    it('USER should get 200 on listVersions but without technical metadata', async () => {
      const res = await request(app)
        .get(`/api/agents/${agentId}/versions`)
        .set('Authorization', `Bearer ${userToken}`);
      
      expect(res.status).toBe(200);
      expect(res.body.data.length).toBeGreaterThan(0);
      
      const v = res.body.data[0];
      expect(v).toHaveProperty('version');
      expect(v).not.toHaveProperty('modelPolicy');
      expect(v).not.toHaveProperty('memoryPolicy');
      expect(v).not.toHaveProperty('allowedTools');
      expect(v).not.toHaveProperty('dataScope');
    });
  });

  describe('Angle 4: Admin Bypass', () => {
    it('ADMIN should see full technical metadata in listVersions', async () => {
      const res = await request(app)
        .get(`/api/agents/${agentId}/versions`)
        .set('Authorization', `Bearer ${adminToken}`);
      
      expect(res.status).toBe(200);
      expect(res.body.data.length).toBeGreaterThan(0);
      
      const v = res.body.data[0];
      expect(v).toHaveProperty('version');
      expect(v).toHaveProperty('modelPolicy');
      expect(v).toHaveProperty('memoryPolicy');
      expect(v).toHaveProperty('allowedTools');
      expect(v).toHaveProperty('dataScope');
    });
  });
});
