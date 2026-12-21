// @ts-expect-error Node supports type-stripped TypeScript imports; this M4 wiring file stays unchanged.
import { createSourceWiring } from '../app/source-wiring.ts';
import { createAnswerOrchestrator } from './orchestration/answer-orchestrator.mjs';

/** @param {import('pg').Pool} pool @param {import('../model-port/model-provider.mjs').ModelProvider} modelProvider @param {import('./contracts/source-provider.mjs').SourceProvider & {topicsForQuestion?: (question: string) => Promise<string[]>}} [sourceProvider] */
export function createQuestionService(pool, modelProvider, sourceProvider = createSourceWiring(pool)) {
  return createAnswerOrchestrator({ pool, modelProvider, sourceProvider });
}
