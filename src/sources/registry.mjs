/** @typedef {{sourceId?: string, publisher: string, domain: string, allowedPathPrefix: string, topic: string, sourceType: string, urls: string[]}} RegisteredSource */

/** @param {string} rawUrl @param {RegisteredSource[]} registry */
export function resolveRegisteredUrl(rawUrl, registry) {
  let parsed;
  try { parsed = new URL(rawUrl); } catch { return null; }
  const loopbackTestHttp = process.env.NODE_TEST_CONTEXT !== undefined && parsed.protocol === 'http:'
    && ['127.0.0.1', '::1', 'localhost'].includes(parsed.hostname.toLowerCase());
  if ((parsed.protocol !== 'https:' && !loopbackTestHttp) || parsed.username || parsed.password || parsed.search || parsed.hash) return null;
  const host = parsed.hostname.toLowerCase();
  const path = normalizePath(parsed.pathname);
  return registry.find((entry) => entry.domain.toLowerCase() === host
    && pathWithin(path, normalizePath(entry.allowedPathPrefix))
    && entry.urls.some((url) => {
      try {
        const candidate = new URL(url);
        const candidateLoopbackTestHttp = process.env.NODE_TEST_CONTEXT !== undefined && candidate.protocol === 'http:'
          && ['127.0.0.1', '::1', 'localhost'].includes(candidate.hostname.toLowerCase());
        return (candidate.protocol === 'https:' || candidateLoopbackTestHttp) && candidate.hostname.toLowerCase() === host
          && normalizePath(candidate.pathname) === path && !candidate.search && !candidate.hash;
      } catch { return false; }
    })) ?? null;
}

/** @param {string} path */
function normalizePath(path) {
  let decoded;
  try { decoded = decodeURIComponent(path); } catch { return '\0'; }
  if (decoded.includes('\\') || decoded.split('/').some((part) => part === '.' || part === '..')) return '\0';
  const collapsed = decoded.replace(/\/{2,}/g, '/');
  return collapsed.endsWith('/') ? collapsed : `${collapsed}/`;
}

/** @param {string} path @param {string} prefix */
function pathWithin(path, prefix) { return prefix === '/' || path.startsWith(prefix); }
