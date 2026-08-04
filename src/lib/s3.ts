import * as nodeCrypto from "node:crypto";
import * as path from "path";

const nodeCryptoCjs = require("node:crypto") as typeof import("node:crypto") & { getRandomValues?: unknown };

if (typeof nodeCryptoCjs.getRandomValues !== "function") {
  (nodeCryptoCjs as any).getRandomValues = (array: Uint8Array) => nodeCrypto.randomFillSync(array);
}

const globalCrypto = (globalThis as typeof globalThis & { crypto?: any }).crypto;

if (!globalCrypto || typeof globalCrypto.getRandomValues !== "function" || typeof globalCrypto.randomUUID !== "function") {
  const webCrypto = nodeCrypto.webcrypto as any;
  const cryptoShim: {
    getRandomValues: <T extends Uint8Array>(array: T) => T;
    randomUUID: () => string;
  } = {
    getRandomValues: (array) => nodeCrypto.randomFillSync(array) as typeof array,
    randomUUID: () => nodeCrypto.randomUUID(),
  };

  (globalThis as typeof globalThis & { crypto: any }).crypto = {
    ...(webCrypto ?? {}),
    ...(globalCrypto ?? {}),
    getRandomValues:
      (globalCrypto && typeof globalCrypto.getRandomValues === "function")
        ? globalCrypto.getRandomValues.bind(globalCrypto)
        : (webCrypto && typeof webCrypto.getRandomValues === "function")
          ? webCrypto.getRandomValues.bind(webCrypto)
          : cryptoShim.getRandomValues,
    randomUUID:
      (globalCrypto && typeof globalCrypto.randomUUID === "function")
        ? globalCrypto.randomUUID.bind(globalCrypto)
        : (webCrypto && typeof webCrypto.randomUUID === "function")
          ? webCrypto.randomUUID.bind(webCrypto)
          : cryptoShim.randomUUID,
  };
}

const { S3Client, PutObjectCommand, GetObjectCommand } = require("@aws-sdk/client-s3") as typeof import("@aws-sdk/client-s3");
const { getSignedUrl } = require("@aws-sdk/s3-request-presigner") as typeof import("@aws-sdk/s3-request-presigner");
const { randomUUID } = nodeCrypto;

export const s3Client = new S3Client({
  region: process.env.AWS_REGION ?? "ap-south-1",
  credentials: {
    accessKeyId:     process.env.AWS_ACCESS_KEY_ID!,
    secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY!,
  },
});

const BUCKET = process.env.AWS_S3_BUCKET ?? "zyoris";

export interface S3UploadResult {
  s3Key: string;
  s3Url: string;
}

export async function getS3SignedDownloadUrl(
  s3Key: string,
  expiresInSeconds = 15 * 60,
): Promise<string> {
  return getSignedUrl(
    s3Client,
    new GetObjectCommand({
      Bucket: BUCKET,
      Key:    s3Key,
    }),
    { expiresIn: expiresInSeconds },
  );
}

/**
 * Uploads a file buffer to S3 under a structured key:
 *   uploads/{organizationId}/{YYYY-MM-DD}/{uuid}-{originalFileName}
 *
 * Returns the S3 key and the public HTTPS URL.
 */
export async function uploadFileToS3(
  buffer: Buffer,
  originalName: string,
  mimeType: string,
  organizationId: string,
): Promise<S3UploadResult> {
  const today   = new Date().toISOString().slice(0, 10); // YYYY-MM-DD
  const safeName = path.basename(originalName).replace(/[^a-zA-Z0-9._-]/g, "_");
  const s3Key   = `uploads/${organizationId}/${today}/${randomUUID()}-${safeName}`;

  await s3Client.send(
    new PutObjectCommand({
      Bucket:      BUCKET,
      Key:         s3Key,
      Body:        buffer,
      ContentType: mimeType,
    }),
  );

  const s3Url = `https://${BUCKET}.s3.${process.env.AWS_REGION ?? "ap-south-1"}.amazonaws.com/${s3Key}`;

  return { s3Key, s3Url };
}
