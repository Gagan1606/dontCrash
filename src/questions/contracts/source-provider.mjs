/** @typedef {{question: string, topics: string[], currentStatus: boolean}} SourceProviderRequest */
/** @typedef {{publisher: string, canonicalUrl: string, title: string, publishedAt: string | null, dataPeriod: string | null, retrievedAt: string, contentHash: string, contentText: string}} SourceProviderRecord */
/** @typedef {{records: SourceProviderRecord[], cacheHit: boolean}} SourceProviderResult */
/** @typedef {{code: 'NOT_ALLOWED' | 'TIMEOUT' | 'UPSTREAM_FAILURE' | 'INVALID_DOCUMENT', retryable: boolean, message: string}} SourceProviderError */
/** @typedef {{retrieve(request: SourceProviderRequest): Promise<SourceProviderResult>}} SourceProvider */
