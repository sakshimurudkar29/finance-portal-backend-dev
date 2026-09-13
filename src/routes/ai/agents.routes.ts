import { Router } from 'express';
import { AgentsController } from '../../controllers/ai/agents.controller';
import { requireAuth } from '../../middleware/auth';

const router = Router();

// Apply standard authentication middleware for user context if provided
router.get('/', requireAuth, AgentsController.listAgents);
router.get('/:id', requireAuth, AgentsController.getAgent);
router.post('/', requireAuth, AgentsController.createAgent);
router.put('/:id', requireAuth, AgentsController.updateAgent);

// Agent Versioning Endpoints
router.post('/:id/versions', requireAuth, AgentsController.createVersion);
router.get('/:id/versions', requireAuth, AgentsController.listVersions);

// Agent Execution Contract Endpoint
router.post('/execute', requireAuth, AgentsController.executeAgent);

export default router;
