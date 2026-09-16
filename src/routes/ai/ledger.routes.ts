import { Router } from 'express';
import { LedgerController } from '../../controllers/ai/ledger.controller';
import { requireAuth } from '../../middleware/auth';

const router = Router();

router.get('/', requireAuth, LedgerController.listLedger);
router.get('/:id', requireAuth, LedgerController.getLedger);

export default router;
