import { Router } from 'express';
import { ToolsController } from '../../controllers/ai/tools.controller';
import { requireAuth } from '../../middleware/auth';

const router = Router();

router.get('/', requireAuth, ToolsController.listTools);
router.get('/:name', requireAuth, ToolsController.getTool);
router.put('/:name/policy', requireAuth, ToolsController.setToolPolicy);

export default router;
