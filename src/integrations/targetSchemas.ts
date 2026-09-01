/**
 * Canonical Zyoris Target Entity & Field Schema Definitions.
 * Authoritative source of truth for target field requirements and mapping validation.
 */

export interface TargetFieldDefinition {
  name: string;
  label: string;
  dataType: "string" | "number" | "boolean" | "date" | "lookup" | "object" | "array";
  isRequired: boolean;
  description?: string;
}

export interface TargetEntityDefinition {
  name: string;
  label: string;
  description: string;
  fields: TargetFieldDefinition[];
}

export const TARGET_SCHEMAS: Record<string, TargetEntityDefinition> = {
  Lead: {
    name: "Lead",
    label: "Leads",
    description: "Zyoris CRM Lead records",
    fields: [
      { name: "name", label: "Lead Name / Full Name", dataType: "string", isRequired: true },
      { name: "email", label: "Email Address", dataType: "string", isRequired: true },
      { name: "phone", label: "Phone Number", dataType: "string", isRequired: false },
      { name: "company", label: "Company Name", dataType: "string", isRequired: false },
      { name: "status", label: "Lead Status", dataType: "lookup", isRequired: false },
      { name: "source", label: "Lead Source", dataType: "string", isRequired: false },
      { name: "budget", label: "Estimated Budget", dataType: "number", isRequired: false },
      { name: "city", label: "City", dataType: "string", isRequired: false },
    ],
  },
  Contact: {
    name: "Contact",
    label: "Contacts",
    description: "Zyoris CRM Contact records",
    fields: [
      { name: "name", label: "Contact Name", dataType: "string", isRequired: true },
      { name: "email", label: "Email Address", dataType: "string", isRequired: true },
      { name: "phone", label: "Phone Number", dataType: "string", isRequired: false },
      { name: "company", label: "Company Name", dataType: "string", isRequired: false },
      { name: "title", label: "Job Title", dataType: "string", isRequired: false },
    ],
  },
  Company: {
    name: "Company",
    label: "Companies",
    description: "Zyoris CRM Company / Account records",
    fields: [
      { name: "name", label: "Company Name", dataType: "string", isRequired: true },
      { name: "industry", label: "Industry", dataType: "lookup", isRequired: false },
      { name: "website", label: "Website URL", dataType: "string", isRequired: false },
      { name: "city", label: "City", dataType: "string", isRequired: false },
      { name: "phone", label: "Phone Number", dataType: "string", isRequired: false },
    ],
  },
  Deal: {
    name: "Deal",
    label: "Deals",
    description: "Zyoris CRM Deal / Opportunity records",
    fields: [
      { name: "name", label: "Deal Name", dataType: "string", isRequired: true },
      { name: "stage", label: "Deal Stage", dataType: "lookup", isRequired: true },
      { name: "amount", label: "Deal Amount", dataType: "number", isRequired: false },
      { name: "currency", label: "Currency Code", dataType: "string", isRequired: false },
      { name: "closeDate", label: "Expected Close Date", dataType: "date", isRequired: false },
    ],
  },
  Customer: {
    name: "Customer",
    label: "Customers",
    description: "Canonical Customer Identity records",
    fields: [
      { name: "name", label: "Customer Name", dataType: "string", isRequired: true },
      { name: "email", label: "Email Address", dataType: "string", isRequired: false },
      { name: "phone", label: "Phone Number", dataType: "string", isRequired: false },
      { name: "canonicalType", label: "Canonical Type", dataType: "lookup", isRequired: false },
      { name: "lifecycleState", label: "Lifecycle State", dataType: "lookup", isRequired: false },
    ],
  },
  Invoice: {
    name: "Invoice",
    label: "Invoices",
    description: "Zyoris Finance Invoice records",
    fields: [
      { name: "invoiceNumber", label: "Invoice Number", dataType: "string", isRequired: true },
      { name: "total", label: "Total Amount", dataType: "number", isRequired: true },
      { name: "status", label: "Invoice Status", dataType: "lookup", isRequired: false },
      { name: "dueDate", label: "Due Date", dataType: "date", isRequired: false },
    ],
  },
};

/**
 * Finds a target entity definition case-insensitively.
 */
export function findTargetEntity(entityName: string): TargetEntityDefinition | undefined {
  const normalized = entityName.trim().toLowerCase();
  for (const key of Object.keys(TARGET_SCHEMAS)) {
    if (key.toLowerCase() === normalized) {
      return TARGET_SCHEMAS[key];
    }
  }
  return undefined;
}

/**
 * Finds a target field definition within an entity case-insensitively.
 */
export function findTargetField(
  entityDef: TargetEntityDefinition,
  fieldName: string
): TargetFieldDefinition | undefined {
  const normalized = fieldName.trim().toLowerCase();
  return entityDef.fields.find((f) => f.name.toLowerCase() === normalized);
}

/**
 * Returns list of required field names for a given target entity.
 */
export function getRequiredTargetFields(entityName: string): string[] {
  const entity = findTargetEntity(entityName);
  if (!entity) return [];
  return entity.fields.filter((f) => f.isRequired).map((f) => f.name);
}

