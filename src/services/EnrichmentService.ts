import { IEnrichmentProvider } from '../types/IEnrichmentProvider';
import { AppError, ErrorCode } from '../shared/error';
import { logger } from '../shared/logger';

export class EnrichmentService {
  private provider: IEnrichmentProvider;

  constructor(provider: IEnrichmentProvider) {
    this.provider = provider;
  }

  async enrichLead(leadData: any) {
    const maxRetries = 3;
    let attempts = 0;
    while (attempts < maxRetries) {
      try {
        const result = await this.provider.enrich(leadData);
        logger.info(`Enrichment successful for lead: ${leadData.id}`);
        return result;
      } catch (error: any) {
        attempts++;
        logger.warn(`Enrichment attempt ${attempts} failed: ${error.message}`);
        if (attempts >= maxRetries) {
          throw new AppError(ErrorCode.BAD_GATEWAY, 'Enrichment provider failed after retries', 502);
        }
      }
    }
  }
}
