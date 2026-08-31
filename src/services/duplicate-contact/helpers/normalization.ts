export function isBlank(
  value: string | null | undefined
): boolean {
  return (
    value === null ||
    value === undefined ||
    value.trim().length === 0
  );
}

export function normalizeString(
  value: string | null | undefined
): string | null {
  if (isBlank(value)) {
    return null;
  }

  return value!
    .trim()
    .replace(/\s+/g, " ");
}

export function normalizeEmail(
  email: string | null | undefined
): string | null {
  const normalized =
    normalizeString(email);

  if (!normalized) {
    return null;
  }

  return normalized.toLowerCase();
}

export function normalizePhone(
  phone: string | null | undefined
): string | null {
  if (isBlank(phone)) {
    return null;
  }

  const normalized = phone!
    .trim()
    .replace(/[^\d]/g, "");

  return normalized.length > 0
    ? normalized
    : null;
}