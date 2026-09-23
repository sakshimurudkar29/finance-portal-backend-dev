export interface IEnrichmentProvider {
  enrich(leadData: any): Promise<any>;
}
