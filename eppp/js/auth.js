import { CONFIG } from './config.js';
import { h, clear, sha256, DAY } from './util.js';

const SESSION_KEY = 'eppp:session';
const isLocal = ['localhost', '127.0.0.1'].includes(location.hostname);

function readSession() {
  try {
    const s = JSON.parse(localStorage.getItem(SESSION_KEY) || 'null');
    if (!s || s.exp < Date.now()) return null;
    if (s.key === 'preview') return isLocal ? s : null;
    return CONFIG.allowedEmailHashes.includes(s.hash) ? s : null;
  } catch {
    return null;
  }
}

function decodeJwt(token) {
  const part = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
  const bytes = Uint8Array.from(atob(part), (c) => c.charCodeAt(0));
  return JSON.parse(new TextDecoder().decode(bytes));
}

function loadGoogle() {
  return new Promise((resolve, reject) => {
    if (window.google?.accounts?.id) return resolve();
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error('Could not reach Google sign-in.'));
    document.head.append(s);
  });
}

export function signOut() {
  localStorage.removeItem(SESSION_KEY);
  try { window.google?.accounts?.id?.disableAutoSelect(); } catch { /* not loaded */ }
  location.hash = '';
  location.reload();
}

/**
 * Show the sign-in gate unless a valid session exists, then call onUser({ key, name }).
 * This gate runs in the browser. It keeps the app closed to anyone who is not on the
 * allow-list, but files in a public repo can still be fetched directly by URL.
 */
export async function initAuth(root, onUser) {
  window.epppHash = (email) => sha256(String(email).trim().toLowerCase());

  const existing = readSession();
  if (existing) return onUser(existing);

  const msg = h('p', { class: 'gate-msg', role: 'status' });
  const slot = h('div', { class: 'gate-btn' });
  clear(root).append(
    h('div', { class: 'gate' },
      h('div', { class: 'gate-card' },
        h('p', { class: 'eyebrow' }, 'Stevie Schapiro, Ph.D.'),
        h('h1', null, 'EPPP Study Guide'),
        h('p', { class: 'muted' }, 'Sign in with your Google account to continue.'),
        slot, msg)));

  const start = (session) => {
    localStorage.setItem(SESSION_KEY, JSON.stringify(session));
    onUser(session);
  };

  if (isLocal) {
    slot.append(h('button', {
      class: 'btn', type: 'button',
      onclick: () => start({ key: 'preview', name: 'Preview', exp: Date.now() + DAY }),
    }, 'Open local preview'));
  }

  if (!CONFIG.googleClientId) {
    msg.textContent = 'Google sign-in has not been set up yet.';
    return;
  }

  try {
    await loadGoogle();
  } catch (e) {
    msg.textContent = e.message;
    return;
  }

  window.google.accounts.id.initialize({
    client_id: CONFIG.googleClientId,
    auto_select: true,
    callback: async ({ credential }) => {
      let claims;
      try { claims = decodeJwt(credential); } catch { claims = null; }
      if (!claims || claims.aud !== CONFIG.googleClientId || !claims.email_verified) {
        msg.textContent = 'That sign-in could not be verified. Please try again.';
        return;
      }
      const hash = await sha256(claims.email.trim().toLowerCase());
      if (!CONFIG.allowedEmailHashes.includes(hash)) {
        msg.textContent = 'This Google account does not have access.';
        window.google.accounts.id.disableAutoSelect();
        return;
      }
      start({
        key: hash.slice(0, 16),
        hash,
        name: claims.given_name || claims.name || '',
        exp: Date.now() + CONFIG.sessionDays * DAY,
      });
    },
  });
  const g = h('div');
  slot.prepend(g);
  window.google.accounts.id.renderButton(g, { theme: 'outline', size: 'large', text: 'signin_with', shape: 'rectangular' });
  window.google.accounts.id.prompt();
}
