import { prisma } from '../../lib/prisma';
import { AgentOutcomeType } from '@prisma/client';
import { AppError, ErrorCode } from '../../shared/error';

export interface RecordOutcomeInput {
  executionLedgerId: string;
  outcomeType: AgentOutcomeType;
  metadata?: any;
}

export class AgentOutcomeService {
  static async recordOutcomeEvent(input: RecordOutcomeInput) {
    const ledger = await prisma.agentExecutionLedger.findUnique({
      where: { id: input.executionLedgerId },
    });

    if (!ledger) {
      throw new AppError(ErrorCode.NOT_FOUND, `Execution ledger '${input.executionLedgerId}' not found.`, 404);
    }

    const outcomeEvent = await prisma.agentOutcomeEvent.create({
      data: {
        executionLedgerId: ledger.id,
        agentId: ledger.agentId,
        outcomeType: input.outcomeType,
        metadata: input.metadata || {},
      },
    });

    return outcomeEvent;
  }
}
