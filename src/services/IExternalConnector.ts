export interface IExternalConnector {
  ingestSignal(leadId: string, sourceText: string, sourceType: string, score: number): Promise<void>;
  validateSource(source: string): boolean;
}
