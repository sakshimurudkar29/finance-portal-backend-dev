import { Request, Response } from 'express';
import { AIProposalsService } from '../../services/ai/proposals.service';
import { CrmUpdateProposalExtractionService } from '../../services/ai/crmUpdateProposalExtraction.service';
import { ProposalStatus, ProposalRiskLevel } from '@prisma/client';

export class AIProposalsController {
  static async createProposal(req: Request, res: Response) {
    try {
      // organizationId should ideally come from auth context or middleware if it's an internal call
      const { organizationId, targetEntityType, targetEntityId, fieldChanges, evidenceIds, riskLevel, rationale } = req.body;

      if (!organizationId || !targetEntityType || !targetEntityId || !fieldChanges || !riskLevel || !rationale) {
        return res.status(400).json({ error: 'Missing required fields' });
      }

      const proposal = await AIProposalsService.createProposal({
        organizationId,
        targetEntityType,
        targetEntityId,
        fieldChanges,
        evidenceIds: evidenceIds || [],
        riskLevel,
        rationale
      });

      return res.status(201).json(proposal);
    } catch (error: any) {
      console.error('Error creating AI proposal:', error);
      return res.status(500).json({ error: error.message });
    }
  }

  static async generateProposals(req: Request, res: Response) {
    try {
      const organizationId = (req as any).user?.organizationId ?? req.body.organizationId;
      const { transcript, currentEntitiesContext } = req.body;

      if (!organizationId || !transcript || !currentEntitiesContext) {
        return res.status(400).json({ error: 'Missing organizationId, transcript, or currentEntitiesContext' });
      }

      const extractionService = new CrmUpdateProposalExtractionService();
      const extracted = await extractionService.extractProposals(transcript, currentEntitiesContext);

      const createdProposals = [];
      for (const p of extracted.proposals) {
        // Map the extracted JSON changes into the expected format
        // In a real app we might diff against the current data to get { oldValue, newValue }
        // For simplicity here, we'll store the fieldChanges directly or wrap them.
        
        const fieldChangesWithDiff = Object.entries(p.fieldChanges).reduce((acc: any, [key, value]) => {
            acc[key] = { newValue: value }; // We could lookup oldValue from context if needed
            return acc;
        }, {});

        const created = await AIProposalsService.createProposal({
          organizationId,
          targetEntityType: p.targetEntityType,
          targetEntityId: p.targetEntityId,
          fieldChanges: fieldChangesWithDiff,
          evidenceIds: p.evidenceExtracts, // Using extracted text as "evidence" for now
          riskLevel: p.riskLevel as ProposalRiskLevel,
          rationale: p.rationale
        });
        createdProposals.push(created);
      }

      return res.status(201).json({
        message: `Generated ${createdProposals.length} proposals.`,
        proposals: createdProposals
      });
    } catch (error: any) {
      console.error('Error generating AI proposals:', error);
      return res.status(500).json({ error: error.message });
    }
  }

  static async listProposals(req: Request, res: Response) {
    try {
      // In a real app, orgId comes from req.user
      const organizationId = (req as any).user?.organizationId ?? (req.query.organizationId as string);
      const status = req.query.status as ProposalStatus;

      if (!organizationId) {
        return res.status(400).json({ error: 'organizationId is required' });
      }

      const proposals = await AIProposalsService.listProposals(organizationId, status);
      return res.status(200).json(proposals);
    } catch (error: any) {
      console.error('Error listing AI proposals:', error);
      return res.status(500).json({ error: error.message });
    }
  }

  static async approveProposal(req: Request, res: Response) {
    try {
      const proposalId = req.params.id;
      const userId = (req as any).user?.id || 'system';
      const organizationId = (req as any).user?.organizationId ?? req.body.organizationId;

      if (!organizationId) {
        return res.status(400).json({ error: 'organizationId is required' });
      }

      const result = await AIProposalsService.approveProposal(proposalId, userId, organizationId);
      return res.status(200).json(result);
    } catch (error: any) {
      console.error('Error approving AI proposal:', error);
      return res.status(500).json({ error: error.message });
    }
  }

  static async rejectProposal(req: Request, res: Response) {
    try {
      const proposalId = req.params.id;
      const userId = (req as any).user?.id || 'system';
      const organizationId = (req as any).user?.organizationId ?? req.body.organizationId;

      if (!organizationId) {
        return res.status(400).json({ error: 'organizationId is required' });
      }

      const result = await AIProposalsService.rejectProposal(proposalId, userId, organizationId);
      return res.status(200).json(result);
    } catch (error: any) {
      console.error('Error rejecting AI proposal:', error);
      return res.status(500).json({ error: error.message });
    }
  }
}
