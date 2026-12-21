import { SourceRepository } from '../db/repositories/sources/repository.mjs';
import { SourceRetrievalProvider } from '../sources/provider.mjs';

export function createSourceWiring(pool: import('pg').Pool) {
  return new SourceRetrievalProvider({ repository: new SourceRepository(pool) });
}
