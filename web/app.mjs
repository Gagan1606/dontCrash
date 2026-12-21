import { createApiClient } from './api-client.mjs';
import { formatUiError, renderConversationList, renderError, renderMessages, validateQuestion } from './ui.mjs';

/** @param {HTMLElement} root @param {ReturnType<typeof createApiClient>} [api] */
export function startApp(root, api = createApiClient()) {
  const state = { user: null, conversations: [], selectedId: undefined, messages: [], busy: false, error: '', authError: false };

  function render() {
    if (state.busy && !state.user) {
      root.innerHTML = '<main class="loading" aria-live="polite">Loading your account…</main>';
      return;
    }
    if (!state.user) {
      root.innerHTML = `<main class="auth-shell"><section class="auth-card" aria-labelledby="login-title"><p class="eyebrow">Indian vehicle safety information</p><h1 id="login-title">Sign in to dontCrash</h1><p>Get answers grounded in original sources and revisit your conversations.</p>${renderError(state.error)}<form id="login-form"><label for="email">Email</label><input id="email" name="email" type="email" autocomplete="username" required maxlength="254"><label for="password">Password</label><input id="password" name="password" type="password" autocomplete="current-password" required minlength="8" maxlength="1024"><button class="primary-button" type="submit"${state.busy ? ' disabled' : ''}>${state.busy ? 'Signing in…' : 'Sign in'}</button></form></section></main>`;
      return;
    }
    const selected = state.conversations.find((item) => item.id === state.selectedId);
    root.innerHTML = `<div class="app-shell"><header class="topbar"><a class="brand" href="#main" aria-label="dontCrash home">dontCrash</a><div class="account"><span>${state.user.role === 'producer' ? 'Producer' : 'Consumer'} · ${escapeText(state.user.email)}</span><button class="secondary-button" type="button" data-action="logout"${state.busy ? ' disabled' : ''}>Sign out</button></div></header><div class="workspace"><aside class="sidebar" aria-label="Your conversations"><div class="sidebar-heading"><h2>Conversations</h2><button class="primary-button small-button" type="button" data-action="create-conversation"${state.busy ? ' disabled' : ''}>New</button></div>${renderConversationList(state.conversations, state.selectedId)}</aside><main id="main" class="chat-panel"><h1>${selected ? escapeText(selected.title) : 'Your safety information assistant'}</h1>${renderError(state.error)}${selected ? `${renderMessages(state.messages)}<form id="question-form" class="question-form"><label for="question">Your question</label><textarea id="question" name="content" rows="3" maxlength="4000" required placeholder="Ask about Indian vehicle safety or regulations"></textarea><div class="question-actions"><span>Answers use available sourced information.</span><button class="primary-button" type="submit"${state.busy ? ' disabled' : ''}>${state.busy ? 'Thinking…' : 'Ask question'}</button></div></form>` : '<p class="empty-state">Choose a conversation or start a new one.</p>'}</main></div></div>`;
  }

  async function loadConversations(selectFirst = false) {
    const result = await api.listConversations();
    state.conversations = result.items;
    if (selectFirst && state.conversations[0]) await selectConversation(state.conversations[0].id);
    else if (state.selectedId && !state.conversations.some((item) => item.id === state.selectedId)) state.selectedId = undefined;
  }

  async function selectConversation(id) {
    state.error = '';
    const result = await api.listMessages(id);
    state.selectedId = id;
    state.messages = result.items;
    render();
  }

  /** @param {{status?: number, message?: string} | null | undefined} error @param {'login' | 'request'} [context] */
  function fail(error, context = 'request') {
    if (error?.status === 401) {
      state.user = null;
      state.authError = true;
    }
    state.error = formatUiError(error, context);
  }

  root.addEventListener('submit', async (event) => {
    const form = event.target;
    if (!(form instanceof HTMLFormElement)) return;
    event.preventDefault();
    state.error = '';
    if (form.id === 'login-form') {
      const data = new FormData(form);
      state.busy = true;
      render();
      try {
        const result = await api.login(String(data.get('email') || ''), String(data.get('password') || ''));
        state.user = result.user;
        await loadConversations(true);
      } catch (error) { fail(error, state.user ? 'request' : 'login'); }
      finally { state.busy = false; render(); }
      return;
    }
    if (form.id === 'question-form' && state.selectedId) {
      const data = new FormData(form);
      const validated = validateQuestion(String(data.get('content') || ''));
      if (!validated.ok) { state.error = validated.message; render(); return; }
      state.busy = true;
      render();
      try {
        const result = await api.submitQuestion(state.selectedId, validated.value);
        const saved = await api.listMessages(state.selectedId);
        state.messages = saved.items;
        await loadConversations();
        if (!saved.items.length) state.messages = result.messages;
      } catch (error) { fail(error); }
      finally { state.busy = false; render(); }
    }
  });

  root.addEventListener('click', async (event) => {
    const button = event.target instanceof Element ? event.target.closest('[data-action]') : null;
    if (!(button instanceof HTMLButtonElement)) return;
    state.error = '';
    try {
      if (button.dataset.action === 'logout') {
        state.busy = true; render();
        await api.logout();
        state.user = null; state.conversations = []; state.selectedId = undefined; state.messages = [];
      } else if (button.dataset.action === 'create-conversation') {
        state.busy = true; render();
        const result = await api.createConversation();
        await loadConversations();
        await selectConversation(result.conversation.id);
      } else if (button.dataset.action === 'select-conversation' && button.dataset.id) {
        state.busy = true; render();
        await selectConversation(button.dataset.id);
      }
    } catch (error) { fail(error); }
    finally { state.busy = false; render(); }
  });

  render();
  state.busy = true;
  api.currentUser().then(async ({ user }) => {
    state.user = user;
    await loadConversations(true);
  }).catch((error) => {
    if (error?.status !== 401) fail(error);
  }).finally(() => { state.busy = false; render(); });
  return { state };
}

/** @param {unknown} value */
function escapeText(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character] ?? character);
}

if (typeof document !== 'undefined') {
  const root = document.querySelector('#app');
  if (root) startApp(root);
}
