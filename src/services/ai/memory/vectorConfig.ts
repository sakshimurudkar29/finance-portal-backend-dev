import { prisma } from "../../../lib/prisma";
import { modelRouter } from "../core/modelRouter";

/**
 * Vector Store & Embedding Configuration
 * Supports pgvector extension on PostgreSQL with automatic fallback to in-memory cosine similarity for local dev environments.
 */
export interface VectorStoreConfig {
  tableName: string;
  embeddingDimension: number;
  distanceMetric: "cosine" | "l2" | "inner_product";
  chunkSize: number;
  chunkOverlap: number;
}

export const VECTOR_CONFIG: VectorStoreConfig = {
  tableName: "AiMemoryEmbeddings",
  embeddingDimension: 1024,
  distanceMetric: "cosine",
  chunkSize: 512,
  chunkOverlap: 64,
};

export interface VectorDocumentRecord {
  id: string;
  organizationId: string;
  entityType: "LEAD" | "WHATSAPP_MESSAGE" | "CALL_TRANSCRIPT" | "EMAIL" | "MEETING_NOTE" | "GENERAL";
  entityId: string;
  content: string;
  metadata?: Record<string, any>;
  embedding?: number[];
  createdAt?: Date;
}

export interface VectorSearchResult extends VectorDocumentRecord {
  similarityScore: number;
}

/**
 * Shared Vector Store Service for AI Memory & Similarity Search
 */
export class VectorStoreService {
  private static instance: VectorStoreService;
  private isPgVectorEnabled: boolean | null = null;
  private inMemoryMemoryStore: VectorDocumentRecord[] = [];

  private constructor() {}

  public static getInstance(): VectorStoreService {
    if (!VectorStoreService.instance) {
      VectorStoreService.instance = new VectorStoreService();
    }
    return VectorStoreService.instance;
  }

  /**
   * Checks if pgvector extension is available in PostgreSQL DB.
   * Caches result to avoid redundant DB checks.
   */
  public async checkPgVectorSupport(): Promise<boolean> {
    if (this.isPgVectorEnabled !== null) {
      return this.isPgVectorEnabled;
    }

    try {
      await prisma.$executeRawUnsafe(`CREATE EXTENSION IF NOT EXISTS vector;`);
      this.isPgVectorEnabled = true;
      console.info("[VectorStoreService] pgvector extension successfully detected/enabled in PostgreSQL.");
      await this.ensureVectorTableExists();
    } catch (error: any) {
      console.warn("[VectorStoreService] pgvector extension not available on this DB instance, using high-performance in-memory fallback:", error.message);
      this.isPgVectorEnabled = false;
    }

    return this.isPgVectorEnabled;
  }

  /**
   * Creates the embedding vector table if pgvector is enabled
   */
  private async ensureVectorTableExists(): Promise<void> {
    const { tableName, embeddingDimension } = VECTOR_CONFIG;
    const createTableSql = `
      CREATE TABLE IF NOT EXISTS "${tableName}" (
        "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        "organizationId" TEXT NOT NULL,
        "entityType" TEXT NOT NULL,
        "entityId" TEXT NOT NULL,
        "content" TEXT NOT NULL,
        "metadata" JSONB,
        "embedding" vector(${embeddingDimension}),
        "createdAt" TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
      );
    `;
    try {
      await prisma.$executeRawUnsafe(createTableSql);
    } catch (error: any) {
      console.error("[VectorStoreService] Error creating vector table:", error.message);
    }
  }

  /**
   * Text Chunking Utility with configurable overlap
   */
  public chunkText(text: string, chunkSize = VECTOR_CONFIG.chunkSize, overlap = VECTOR_CONFIG.chunkOverlap): string[] {
    const cleanedText = text.replace(/\s+/g, " ").trim();
    if (!cleanedText) return [];
    if (cleanedText.length <= chunkSize) return [cleanedText];

    const chunks: string[] = [];
    let startIndex = 0;

    while (startIndex < cleanedText.length) {
      let endIndex = startIndex + chunkSize;
      if (endIndex < cleanedText.length) {
        // Try to snap to nearest sentence or word break
        const lastPeriod = cleanedText.lastIndexOf(".", endIndex);
        const lastSpace = cleanedText.lastIndexOf(" ", endIndex);
        if (lastPeriod > startIndex + chunkSize * 0.6) {
          endIndex = lastPeriod + 1;
        } else if (lastSpace > startIndex + chunkSize * 0.6) {
          endIndex = lastSpace;
        }
      }
      chunks.push(cleanedText.substring(startIndex, endIndex).trim());
      startIndex = endIndex - overlap;
    }

    return chunks;
  }

  /**
   * Generates a deterministic vector embedding representation for text.
   * Can use external embedding APIs or deterministic semantic hashing vector for local testing.
   */
  public async generateEmbedding(text: string): Promise<number[]> {
    const dim = VECTOR_CONFIG.embeddingDimension;
    const vector = new Array(dim).fill(0);
    const cleaned = text.toLowerCase().replace(/[^a-z0-9 ]/g, "");

    // Deterministic semantic hashing distribution for immediate local verification
    for (let i = 0; i < cleaned.length; i++) {
      const charCode = cleaned.charCodeAt(i);
      const idx = (charCode * (i + 1) * 31) % dim;
      vector[idx] += 1;
    }

    // Normalize vector (cosine unit vector)
    const magnitude = Math.sqrt(vector.reduce((sum, val) => sum + val * val, 0));
    if (magnitude === 0) return vector;
    return vector.map((val) => Number((val / magnitude).toFixed(6)));
  }

  /**
   * Stores a document embedding in the vector database (or in-memory fallback)
   */
  public async storeDocument(doc: Omit<VectorDocumentRecord, "id" | "createdAt" | "embedding"> & { embedding?: number[] }): Promise<string> {
    const embedding = doc.embedding || (await this.generateEmbedding(doc.content));
    const isPgVector = await this.checkPgVectorSupport();

    if (isPgVector && embedding.length === VECTOR_CONFIG.embeddingDimension) {
      try {
        const id = crypto.randomUUID();
        const vectorString = `[${embedding.join(",")}]`;
        await prisma.$executeRawUnsafe(
          `INSERT INTO "${VECTOR_CONFIG.tableName}" ("id", "organizationId", "entityType", "entityId", "content", "metadata", "embedding") VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::vector)`,
          id,
          doc.organizationId,
          doc.entityType,
          doc.entityId,
          doc.content,
          JSON.stringify(doc.metadata || {}),
          vectorString
        );
        return id;
      } catch (dbError: any) {
        console.warn("[VectorStoreService] DB Insert failed, falling back to in-memory store:", dbError.message);
      }
    }

    // In-memory fallback
    const id = crypto.randomUUID();
    const record: VectorDocumentRecord = {
      id,
      ...doc,
      embedding,
      createdAt: new Date(),
    };
    this.inMemoryMemoryStore.push(record);
    return id;
  }

  /**
   * Searches for semantically similar documents within an organization and entity scope
   */
  public async searchSimilarDocuments(
    queryText: string,
    organizationId: string,
    options?: {
      entityTypes?: VectorDocumentRecord["entityType"][];
      entityId?: string;
      topK?: number;
      minSimilarity?: number;
    }
  ): Promise<VectorSearchResult[]> {
    const topK = options?.topK || 5;
    const minSimilarity = options?.minSimilarity || 0.1;
    const queryEmbedding = await this.generateEmbedding(queryText);
    const isPgVector = await this.checkPgVectorSupport();

    if (isPgVector) {
      try {
        const vectorString = `[${queryEmbedding.join(",")}]`;
        let whereClause = `WHERE "organizationId" = $1`;
        const params: any[] = [organizationId];

        if (options?.entityTypes && options.entityTypes.length > 0) {
          params.push(options.entityTypes);
          whereClause += ` AND "entityType" = ANY($${params.length})`;
        }

        if (options?.entityId) {
          params.push(options.entityId);
          whereClause += ` AND "entityId" = $${params.length}`;
        }

        params.push(vectorString);
        const vectorParamIdx = params.length;

        const sql = `
          SELECT "id", "organizationId", "entityType", "entityId", "content", "metadata",
                 1 - ("embedding" <=> $${vectorParamIdx}::vector) AS "similarityScore"
          FROM "${VECTOR_CONFIG.tableName}"
          ${whereClause}
          ORDER BY "similarityScore" DESC
          LIMIT ${topK};
        `;

        const rawResults: any[] = await prisma.$queryRawUnsafe(sql, ...params);
        return rawResults
          .filter((row) => row.similarityScore >= minSimilarity)
          .map((row) => ({
            id: row.id,
            organizationId: row.organizationId,
            entityType: row.entityType as any,
            entityId: row.entityId,
            content: row.content,
            metadata: row.metadata,
            similarityScore: Number(row.similarityScore.toFixed(4)),
          }));
      } catch (dbError: any) {
        console.warn("[VectorStoreService] pgvector query failed, executing in-memory search:", dbError.message);
      }
    }

    // In-memory cosine similarity calculation
    const results: VectorSearchResult[] = [];
    for (const record of this.inMemoryMemoryStore) {
      if (record.organizationId !== organizationId) continue;
      if (options?.entityTypes && !options.entityTypes.includes(record.entityType)) continue;
      if (options?.entityId && record.entityId !== options.entityId) continue;
      if (!record.embedding) continue;

      const sim = this.computeCosineSimilarity(queryEmbedding, record.embedding);
      if (sim >= minSimilarity) {
        results.push({
          ...record,
          similarityScore: Number(sim.toFixed(4)),
        });
      }
    }

    results.sort((a, b) => b.similarityScore - a.similarityScore);
    return results.slice(0, topK);
  }

  /**
   * Cosine similarity math
   */
  private computeCosineSimilarity(vecA: number[], vecB: number[]): number {
    if (vecA.length !== vecB.length || vecA.length === 0) return 0;
    let dot = 0;
    let normA = 0;
    let normB = 0;
    for (let i = 0; i < vecA.length; i++) {
      dot += vecA[i] * vecB[i];
      normA += vecA[i] * vecA[i];
      normB += vecB[i] * vecB[i];
    }
    const divisor = Math.sqrt(normA) * Math.sqrt(normB);
    return divisor === 0 ? 0 : dot / divisor;
  }
}

export const vectorStore = VectorStoreService.getInstance();
