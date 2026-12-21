/** @typedef {{question: string, evidence: Array<{id: string, title: string, publisher: string, url: string, content: string}>}} ModelRequest */
/** @typedef {{text: string, claims: Array<{text: string, sourceIds: string[]}>}} ModelResponse */
/** @typedef {{generate(request: ModelRequest): Promise<ModelResponse>}} ModelProvider */
