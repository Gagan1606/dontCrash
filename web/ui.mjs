/** @param {unknown} value */
function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character] ?? character);
}

/** @param {string} value */
export function validateQuestion(value) {
  if (typeof value !== 'string' || !value.trim()) return { ok: false, message: 'Enter a question.' };
  if (value.length > 4000) return { ok: false, message: 'Questions can be up to 4,000 characters.' };
  return { ok: true, value: value.trim() };
}

/** @param {{id: string, title: string, publisher: string, url: string, publishedAt: string | null, dataPeriod: string | null, retrievedAt: string}} citation */
export function renderCitation(citation) {
  let safeUrl;
  try {
    const parsed = new URL(citation.url);
    if (parsed.protocol === 'https:' && !parsed.username && !parsed.password) safeUrl = parsed.href;
  } catch {}
  const title = escapeHtml(citation.title);
  const destination = safeUrl
    ? `<a href="${escapeHtml(safeUrl)}" target="_blank" rel="noopener noreferrer">${title}</a>`
    : `<span>${title}</span>`;
  const dates = [
    citation.publishedAt ? `Published: ${escapeHtml(formatDate(citation.publishedAt))}` : '',
    citation.dataPeriod ? `Data period: ${escapeHtml(citation.dataPeriod)}` : '',
    citation.retrievedAt ? `Retrieved: ${escapeHtml(formatDate(citation.retrievedAt))}` : '',
  ].filter(Boolean);
  return `<li class="citation">${destination}<span class="citation-publisher">${escapeHtml(citation.publisher)}</span>${dates.map((date) => `<span class="citation-date">${date}</span>`).join('')}</li>`;
}

/** @param {string} value */
function formatDate(value) {
  const date = new Date(value);
  return Number.isNaN(date.valueOf()) ? value : date.toISOString().slice(0, 10);
}

/** @param {Array<{id: string, role: string, content: string, createdAt: string, citations?: Array<Parameters<typeof renderCitation>[0]>}>} messages */
export function renderMessages(messages) {
  if (!messages.length) return '<p class="empty-state">Ask a question to begin this conversation.</p>';
  return `<ol class="message-list" aria-live="polite">${messages.map((message) => {
    const citations = message.citations?.length ? `<ul class="citation-list" aria-label="Sources">${message.citations.map(renderCitation).join('')}</ul>` : '';
    const role = message.role === 'assistant' ? 'dontCrash' : 'You';
    return `<li class="message message-${message.role}" data-message-id="${escapeHtml(message.id)}"><span class="message-author">${role}</span><p>${escapeHtml(message.content)}</p>${citations}</li>`;
  }).join('')}</ol>`;
}

/** @param {Array<{id: string, title: string, updatedAt: string}>} conversations @param {string | undefined} selectedId */
export function renderConversationList(conversations, selectedId) {
  if (!conversations.length) return '<p class="empty-state">No conversations yet.</p>';
  return `<ul class="conversation-list">${conversations.map((conversation) => `<li><button class="conversation-link" type="button" data-action="select-conversation" data-id="${escapeHtml(conversation.id)}"${conversation.id === selectedId ? ' aria-current="page"' : ''}>${escapeHtml(conversation.title)}</button></li>`).join('')}</ul>`;
}

/** @param {string} message */
export function renderError(message) {
  return message ? `<p class="notice notice-error" role="alert">${escapeHtml(message)}</p>` : '';
}

/** @param {{status?: number, message?: string} | null | undefined} error @param {'login' | 'request'} [context] */
export function formatUiError(error, context = 'request') {
  if (error?.status === 401) {
    return context === 'login'
      ? error.message || 'Email or password is incorrect.'
      : 'Your session ended. Sign in again to continue.';
  }
  return error?.message || 'The request could not be completed. Check your connection and try again.';
}
