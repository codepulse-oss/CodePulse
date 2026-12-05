import { escapeHtml, state } from './types';

let toastSeq = 0;

export function showToast(type: string, message: string, timeoutMs = 4200): string | null {
  const stack = document.getElementById('toastStack');
  if (!stack) return null;
  const id = `toast-${++toastSeq}`;
  const el = document.createElement('div');
  el.id = id;
  el.className = `toast toast-${type}`;
  const spinner = type === 'loading' ? '<span class="spin"></span>' : '';
  el.innerHTML = `<div class="row-gap">${spinner}<span>${escapeHtml(message)}</span></div><button type="button" class="btn btn-xs btn-ghost" onclick="this.parentElement.remove()">×</button>`;
  stack.appendChild(el);
  if (timeoutMs > 0 && type !== 'loading') {
    setTimeout(() => el.remove(), timeoutMs);
  }
  return id;
}

export function updateToast(id: string | null, type: string, message: string, timeoutMs = 4000): string | null {
  if (!id) return showToast(type, message, timeoutMs);
  const el = document.getElementById(id);
  if (!el) return showToast(type, message, timeoutMs);
  el.className = `toast toast-${type}`;
  el.innerHTML = `<span>${escapeHtml(message)}</span><button type="button" class="btn btn-xs btn-ghost" onclick="this.parentElement.remove()">×</button>`;
  if (timeoutMs > 0) setTimeout(() => el.remove(), timeoutMs);
  return id;
}

export async function withButtonLoading<T>(btnEl: HTMLButtonElement | HTMLElement | null | undefined, fn: () => Promise<T>): Promise<T> {
  if (!btnEl || !(btnEl instanceof HTMLButtonElement)) return fn();
  const prevHtml = btnEl.innerHTML;
  btnEl.disabled = true;
  btnEl.innerHTML = `<span class="spin"></span><span>${escapeHtml(btnEl.textContent || '...')}</span>`;
  try {
    return await fn();
  } finally {
    btnEl.disabled = false;
    btnEl.innerHTML = prevHtml;
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function api<T = any>(url: string, opts: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json', ...((opts.headers as Record<string, string>) || {}) };
  if (state.authToken) {
    headers.Authorization = `Bearer ${state.authToken}`;
  }
  const res = await fetch(url, { ...opts, headers });
  if (res.status === 401 && url !== '/api/webhooks/github') {
    const dlg = document.getElementById('authModal') as HTMLDialogElement | null;
    if (dlg && !dlg.open) dlg.showModal();
  }
  return res.json() as Promise<T>;
}

export function openExternalDoc(ev: Event, url: string): void {
  const bridge = (window as unknown as { codepulseDesktop?: { openExternal?: (u: string) => void } }).codepulseDesktop;
  if (bridge?.openExternal) {
    ev.preventDefault();
    bridge.openExternal(url);
  }
}

export function subscribeJobSse(
  jobId: string,
  onEvent: (ev: { type: string; job?: Record<string, unknown>; progressEvent?: { message?: string; progress?: number } }) => void
): void {
  if (state.activeSse) {
    state.activeSse.close();
    state.activeSse = null;
  }
  if (typeof EventSource === 'undefined') return;
  const es = new EventSource(`/api/jobs/${encodeURIComponent(jobId)}/stream`);
  state.activeSse = es;
  es.onmessage = (msg) => {
    try {
      const parsed = JSON.parse(msg.data) as {
        type: string;
        job?: Record<string, unknown>;
        progressEvent?: { message?: string; progress?: number };
      };
      onEvent(parsed);
      if (parsed.type === 'job_completed' || parsed.type === 'job_failed' || parsed.type === 'job_cancelled') {
        es.close();
        if (state.activeSse === es) state.activeSse = null;
      }
    } catch {
      // ignore malformed SSE chunk
    }
  };
  es.onerror = () => {
    es.close();
    if (state.activeSse === es) state.activeSse = null;
  };
}

export async function streamChatSse(
  message: string,
  repoId: string | null,
  onChunk: (delta: string) => void,
  onDone: (fullText: string) => void
): Promise<void> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (state.authToken) headers.Authorization = `Bearer ${state.authToken}`;
  const res = await fetch('/api/chat/stream', {
    method: 'POST',
    headers,
    body: JSON.stringify({ message, repoId })
  });
  if (!res.body || !res.headers.get('content-type')?.includes('text/event-stream')) {
    const json = (await res.json().catch(() => ({ reply: '' }))) as { reply?: string };
    onDone(json.reply || '');
    return;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  let full = '';
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    const lines = buf.split(/\r?\n/);
    buf = lines.pop() ?? '';
    for (const line of lines) {
      if (!line.startsWith('data:')) continue;
      try {
        const parsed = JSON.parse(line.slice(5).trim()) as { type: string; delta?: string; reply?: string };
        if (parsed.type === 'chunk' && parsed.delta) {
          full += parsed.delta;
          onChunk(parsed.delta);
        } else if (parsed.type === 'done') {
          onDone(parsed.reply || full);
        }
      } catch {
        // ignore chunk parse errors
      }
    }
  }
}
