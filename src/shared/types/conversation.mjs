/** @typedef {'user' | 'assistant'} MessageRole */

/** @typedef {{id: string, userId: string, title: string, createdAt: string, updatedAt: string}} Conversation */

/** @typedef {{id: string, role: MessageRole, content: string, createdAt: string, citations: Array<{id: string, title: string, publisher: string, url: string, publishedAt: string | null, dataPeriod: string | null, retrievedAt: string}>}} ConversationMessage */
