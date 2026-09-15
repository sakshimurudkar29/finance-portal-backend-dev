import { Router } from 'express';
import { ApprovalsController } from '../../controllers/ai/approvals.controller';
import { requireAuth } from '../../middleware/auth';

const router = Router();

router.get('/', requireAuth, ApprovalsController.listApprovals);
router.get('/:id', requireAuth, ApprovalsController.getApproval);
router.post('/:id/decide', requireAuth, ApprovalsController.decideApproval);
router.post('/:id/execute', requireAuth, ApprovalsController.executeApproval);

export default router;
