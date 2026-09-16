import { Router } from 'express';
import { MemoryController } from '../../controllers/ai/memory.controller';
import { requireAuth } from '../../middleware/auth';

const router = Router();

router.get('/', requireAuth, MemoryController.listMemories);
router.post('/', requireAuth, MemoryController.createMemory);
router.delete('/:id', requireAuth, MemoryController.deleteMemory);
router.put('/retention', requireAuth, MemoryController.updateRetention);

export default router;
