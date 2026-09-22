import { AIQualificationSchema } from '../validators/qualification.validator';
import { logger } from '../shared/logger';
import { AppError, ErrorCode } from '../shared/error';

export class AIQualificationService {
  private provider: any; // Using any for mock provider

  constructor(provider: any) {
    this.provider = provider;
  }

  async qualifyLead(leadData: any) {
    try {
      const rawResult = await this.provider.qualify(leadData);
      const validated = AIQualificationSchema.parse(rawResult);
      logger.info(`AI Qualification successful for lead: ${leadData.id}`);
      return validated;
    } catch (error: any) {
      logger.error(`AI Qualification failed: ${error.message}`);
      throw new AppError(ErrorCode.BAD_GATEWAY, 'AI Qualification provider failed', 502);
    }
  }
}
