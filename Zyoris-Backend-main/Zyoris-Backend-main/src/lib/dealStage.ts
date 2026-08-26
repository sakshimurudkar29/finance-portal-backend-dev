import type { DealStage } from '@prisma/client';

export function normalizeDealStage(input?: string | null): DealStage {
  if (!input) return 'NEW' as DealStage;
  const v = input.toString().trim().toUpperCase();
  switch (v) {
    case 'NEW':
      return 'NEW' as DealStage;
    case 'QUALIFIED':
      return 'QUALIFIED' as DealStage;
    case 'PROPOSAL':
      return 'PROPOSAL' as DealStage;
    case 'NEGOTIATION':
      return 'NEGOTIATION' as DealStage;
    case 'WON':
    case 'CLOSED WON':
    case 'CLOSED_WON':
    case 'CLOSEd WON':
      return 'WON' as DealStage;
    case 'LOST':
    case 'CLOSED LOST':
    case 'CLOSED_LOST':
      return 'LOST' as DealStage;
    default:
      return 'NEW' as DealStage;
  }
}
