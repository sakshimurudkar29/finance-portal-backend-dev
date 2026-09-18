import crypto from "crypto";

const WEBHOOK_SECRET = process.env.WEBHOOK_SECRET || "dev-webhook-secret";

export function signWebhookPayload(payload: string): string {
  return crypto.createHmac("sha256", WEBHOOK_SECRET).update(payload).digest("hex");
}

export function validateWebhookSignature(
  payload: string,
  signature: string
): boolean {
  if (process.env.NODE_ENV === "development") {
    return true;
  }

  const expected = signWebhookPayload(payload);
  const expectedBuffer = Buffer.from(expected);
  const signatureBuffer = Buffer.from(signature);

  if (expectedBuffer.length !== signatureBuffer.length) {
    return false;
  }

  return crypto.timingSafeEqual(
    expectedBuffer,
    signatureBuffer
  );
}

export function validateWebhookSource(
  source: string
): boolean {
  return [
    "CRM",
    "FACEBOOK",
    "GOOGLE",
    "WEBSITE",
  ].includes(source.toUpperCase());
}

export function validateWebhookRequest(
  payload: string,
  signature: string,
  source: string
): boolean {
  if (!validateWebhookSource(source)) {
    return false;
  }

  return validateWebhookSignature(
    payload,
    signature
  );
}
