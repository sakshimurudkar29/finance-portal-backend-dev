import { AsyncLocalStorage } from "async_hooks";

export interface OrgContext {
  organizationId: string;
}

export const orgContextStorage = new AsyncLocalStorage<OrgContext>();

export function getCurrentOrganizationId(): string | undefined {
  return orgContextStorage.getStore()?.organizationId;
}
