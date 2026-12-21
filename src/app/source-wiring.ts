import { SourceRepository } from '../db/repositories/sources/repository.mjs';
import { SourceRetrievalProvider } from '../sources/provider.mjs';

/** @param {import('pg').Pool} pool */
export function createSourceWiring(pool) {
  return new SourceRetrievalProvider({ repository: new SourceRepository(pool) });
}
