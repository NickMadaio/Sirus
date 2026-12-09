/**
 * Hook for the embeddings index (`sqlite-vec`), deliberately NOT implemented.
 *
 * Loading an embedding model (for example `nomic-embed-text`) in Ollama evicts another app's
 * models on a machine with a small `OLLAMA_MAX_LOADED_MODELS`, and ORION shares that machine.
 * Until the owner raises the limit, SIRUS searches by full text only (`BrainIndex`) and says so.
 * An implementation of this interface can later be merged with the FTS ranking by rank.
 */
export interface VectorHit {
  readonly path: string
  readonly score: number
}

export interface EmbeddingProvider {
  readonly model: string
  readonly dimensions: number
  embed(texts: readonly string[]): Promise<readonly (readonly number[])[]>
}

export interface VectorIndex {
  readonly dimensions: number
  upsert(path: string, vector: readonly number[]): Promise<void>
  remove(path: string): Promise<void>
  query(vector: readonly number[], limit: number): Promise<readonly VectorHit[]>
}
