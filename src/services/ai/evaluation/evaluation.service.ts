import { AppError, ErrorCode } from '../../../shared/error';

export interface EvaluationRequest {
  suiteId?: string;
  agentId?: string;
}

export class EvaluationService {
  static async runSuite(
    params: EvaluationRequest,
    context: { organizationId?: string | null }
  ) {
    if (!params.agentId && !params.suiteId) {
      throw new AppError(ErrorCode.BAD_REQUEST, 'Must provide agentId or suiteId to run evaluation.', 400);
    }

    // Mocking evaluation run
    const mockOutput = {
      status: 'COMPLETED',
      totalCases: 10,
      passed: 9,
      failed: 1,
      regressionDetected: false,
      details: [
        { caseId: 'tc-01', status: 'PASS', score: 0.95 },
        { caseId: 'tc-02', status: 'FAIL', reason: 'Output schema mismatch', score: 0.40 }
      ],
      goldenDatasetVersion: 'v1.2.0',
      timestamp: new Date().toISOString()
    };

    return mockOutput;
  }
}
