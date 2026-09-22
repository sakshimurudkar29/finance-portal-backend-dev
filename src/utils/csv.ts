import { Parser } from "json2csv";

/**
 * Sanitize strings starting with formula injection characters:
 * '=', '+', '-', '@', '\t', '\r'.
 * Prepends a single quote "'" to prevent code/formula execution in Excel/Google Sheets (CWE-1236).
 */
export function sanitizeCsvFormula(value: any): any {
  if (typeof value === "string") {
    if (/^[\=\+\-\@\t\r]/.test(value)) {
      return `'${value}`;
    }
    return value;
  }
  return value;
}

export const generateCSV = (data: any[], fields?: string[]) => {
  const sanitizedData = data.map((row) => {
    if (row && typeof row === "object" && !Array.isArray(row)) {
      const sanitizedRow: Record<string, any> = {};
      for (const [k, v] of Object.entries(row)) {
        sanitizedRow[k] = sanitizeCsvFormula(v);
      }
      return sanitizedRow;
    }
    return sanitizeCsvFormula(row);
  });

  const parser = new Parser({ fields });
  return parser.parse(sanitizedData);
};