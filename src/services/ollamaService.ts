// src/services/ollamaService.ts
// Dedicated wrapper around Ollama's local inference API surface.
// Complements aiProviderService.ts (which handles chat via the AIProvider interface)
// by exposing Ollama-specific capabilities: model listing, raw generation, embeddings.

const OLLAMA_BASE_URL = process.env.OLLAMA_BASE_URL ?? "http://localhost:11434";

export interface OllamaModel {
  name: string;
  model: string;
  modified_at: string;
  size: number;
  digest: string;
}

export interface GenerateOptions {
  model?: string;
  prompt: string;
  systemPrompt?: string;
  temperature?: number;
}

export interface EmbeddingsOptions {
  model?: string;
  input: string;
}

// ─── List locally available models ────────
export async function listModels(): Promise<OllamaModel[]> {
  const res = await fetch(`${OLLAMA_BASE_URL}/api/tags`);
  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Ollama listModels error: ${err}`);
  }
  const data = await res.json() as { models?: OllamaModel[] };
  return data.models ?? [];
}

// ─── Raw text completion (single prompt, no chat history) ────────
export async function generate(options: GenerateOptions): Promise<string> {
  const model = options.model ?? process.env.OLLAMA_MODEL ?? "llama3.1";

  const res = await fetch(`${OLLAMA_BASE_URL}/api/generate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model,
      prompt: options.prompt,
      system: options.systemPrompt,
      stream: false,
      options: { temperature: options.temperature ?? 0.7 },
    }),
  });

  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Ollama generate error: ${err}`);
  }

  const data = await res.json() as { response?: string };
  return data.response?.trim() ?? "";
}

// ─── Embeddings (for search / similarity / RAG use cases) ────────
export async function getEmbeddings(options: EmbeddingsOptions): Promise<number[]> {
  const model = options.model ?? process.env.OLLAMA_EMBED_MODEL ?? "llama3.1";

  const res = await fetch(`${OLLAMA_BASE_URL}/api/embeddings`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ model, prompt: options.input }),
  });

  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Ollama embeddings error: ${err}`);
  }

  const data = await res.json() as { embedding?: number[] };
  return data.embedding ?? [];
}

// ─── Check if Ollama is reachable at all ────────
export async function isOllamaAvailable(): Promise<boolean> {
  try {
    const res = await fetch(`${OLLAMA_BASE_URL}/api/tags`);
    return res.ok;
  } catch {
    return false;
  }
}