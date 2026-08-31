import { Router } from 'express';
import { AIProposalsController } from '../../controllers/ai/proposals.controller';
// import { requireAuth } from '../../middleware/auth'; // Assuming standard auth middleware

const router = Router();

// Apply auth middleware if necessary, but leaving open for internal AI worker if needed, 
// or require custom internal token. For now, just routes:

router.post('/', AIProposalsController.createProposal);
router.get('/', AIProposalsController.listProposals);
router.post('/generate', AIProposalsController.generateProposals);
router.post('/:id/approve', AIProposalsController.approveProposal);
router.post('/:id/reject', AIProposalsController.rejectProposal);

export default router;
