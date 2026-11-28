// The feed API client: guest reading without a token; inside the messenger the Mini App's initData
// is exchanged for a bearer token (POST /v1/auth/telegram), as the first Mini App does. Reading-time
// and signals go to POST /v1/events in the iOS app's line format, batched.

import type {
  CommentsPage, FeedPage, FeedPost, FeedScope, ScoredComment,
} from './types';

import { getWebApp } from './host';

// The web client reads the feed server cross-origin (TG_TELENOK_FEED_API); the Mini App is served by it
let base = String(import.meta.env.TG_TELENOK_FEED_API || '').replace(/\/+$/, '');
let token: string | undefined;

/** The API origin: empty for the Mini App (served by the feed server itself), an origin for the web client. */
export function setFeedApiBase(url: string) {
  base = url.replace(/\/+$/, '');
}

export function isSignedIn() {
  return Boolean(token);
}

export async function signIn() {
  const initData = getWebApp()?.initData;
  if (!initData) return false;
  try {
    const res = await fetch(`${base}/v1/auth/telegram`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ init_data: initData }),
    });
    if (!res.ok) return false;
    token = (await res.json()).token || undefined;
    return Boolean(token);
  } catch {
    return false;
  }
}

async function call(path: string, init: RequestInit = {}, retry = true): Promise<Response> {
  const headers: Record<string, string> = { ...(init.headers as Record<string, string>) };
  if (init.body) headers['content-type'] = 'application/json';
  if (token) headers.authorization = `Bearer ${token}`;
  const res = await fetch(`${base}${path}`, { ...init, headers });
  if (res.status === 401 && token && retry) {
    token = undefined;
    if (await signIn()) return call(path, init, false);
  }
  return res;
}

export class FeedUnavailableError extends Error {}

export async function fetchFeed(scope: FeedScope, cursor?: string, limit = 12): Promise<FeedPage> {
  const q = new URLSearchParams({ limit: String(limit) });
  if (cursor) q.set('cursor', cursor);
  // «Подписки»: the authors the reader follows in Телёнок; a server without the endpoint answers 404
  // «Мои»: the reader's posts and their channels' posts with activity
  const path = scope === 'subscriptions' ? '/v1/feed/subscriptions' : scope === 'mine' ? '/v1/feed/mine' : '/v1/feed';
  const res = await call(`${path}?${q}`);
  if (res.status === 404 && scope !== 'for_you') throw new FeedUnavailableError();
  if (!res.ok) throw new Error(`feed ${res.status}`);
  return res.json();
}

export async function fetchComments(post: FeedPost): Promise<CommentsPage> {
  const res = await call(`/v1/posts/${encodeURIComponent(post.id)}/comments`);
  if (!res.ok) throw new Error(`comments ${res.status}`);
  return res.json();
}

export type CommentOutcome = { comment: ScoredComment } | { error: string };

/** A comment in Телёнок's own thread; the name comes from initData, signed by the bot. */
export async function addComment(post: FeedPost, text: string, replyTo?: number): Promise<CommentOutcome> {
  try {
    const res = await call(`/v1/posts/${encodeURIComponent(post.id)}/comments`, {
      method: 'POST',
      body: JSON.stringify({ text, reply_to: replyTo, init_data: getWebApp()?.initData || undefined }),
    });
    const body = await res.json().catch(() => ({}));
    if (res.ok) return { comment: body as ScoredComment };
    return { error: body.message || 'Не удалось отправить' };
  } catch {
    return { error: 'Не удалось отправить' };
  }
}

/** The writer deletes their comment; the post's author hides someone else's. */
export async function removeComment(post: FeedPost, messageId: number) {
  const res = await call(`/v1/posts/${encodeURIComponent(post.id)}/comments/${messageId}`, { method: 'DELETE' });
  return res.ok || res.status === 404;
}

/** «Пожаловаться» on a comment of Телёнок's own thread. */
export async function reportComment(post: FeedPost, messageId: number, reason: ReportReason): Promise<ReportOutcome> {
  try {
    const res = await call(`/v1/posts/${encodeURIComponent(post.id)}/comments/${messageId}/report`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    });
    if (res.ok) return (await res.json()).status === 'already_reported' ? 'already_reported' : 'received';
    if (res.status === 404) return 'gone';
    if (res.status === 429) return 'too_many';
    return 'failed';
  } catch {
    return 'failed';
  }
}

export async function fetchMyPosts(): Promise<FeedPage> {
  const res = await call('/v1/me/posts');
  if (!res.ok) throw new Error(`mine ${res.status}`);
  return res.json();
}

export async function deletePost(post: FeedPost) {
  const res = await call(`/v1/posts/${encodeURIComponent(post.id)}`, { method: 'DELETE' });
  if (!res.ok && res.status !== 404) throw new Error(`delete ${res.status}`);
}

export type ReportReason = 'spam' | 'violence' | 'porn' | 'illegal' | 'other';
export type ReportOutcome = 'received' | 'already_reported' | 'gone' | 'too_many' | 'failed';

/** «Пожаловаться»: the post goes to moderation, and the reader's feed drops it. */
export async function reportPost(post: FeedPost, reason: ReportReason): Promise<ReportOutcome> {
  try {
    const res = await call(`/v1/posts/${encodeURIComponent(post.id)}/report`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    });
    if (res.ok) return (await res.json()).status === 'already_reported' ? 'already_reported' : 'received';
    if (res.status === 404) return 'gone';
    if (res.status === 429) return 'too_many';
    return 'failed';
  } catch {
    return 'failed';
  }
}

// MARK: events

export type SignalKind = 'like' | 'unlike' | 'not_interested' | 'undo_not_interested' | 'share' | 'open_channel'
  | 'open_post' | 'expand' | 'open_media' | 'expand_comments' | 'subscribe' | 'unsubscribe';

type EventLine = { type: 'signal' | 'dwell'; event: Record<string, unknown> };

const SURFACE = 'miniapp';
const FLUSH_AT = 40;
const FLUSH_MS = 10_000;
const MAX_QUEUE = 2000;
const VISIBLE = 0.5;

const isoSeconds = (ms: number) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');

let queue: EventLine[] = [];
let timer: number | undefined;
let sending = false;

function push(line?: EventLine) {
  if (!line) return;
  queue.push(line);
  if (queue.length > MAX_QUEUE) queue = queue.slice(-MAX_QUEUE);
  if (queue.length >= FLUSH_AT) void flushEvents();
  else if (timer === undefined) timer = window.setTimeout(() => void flushEvents(), FLUSH_MS);
}

export async function flushEvents(keepalive = false) {
  if (timer !== undefined) {
    clearTimeout(timer);
    timer = undefined;
  }
  if (!token) {
    queue = []; // a guest's events have nowhere to go
    return;
  }
  if (sending && !keepalive) return;
  sending = true;
  try {
    while (queue.length) {
      // keepalive requests carry at most 64 KB
      const batch = queue.splice(0, keepalive ? 150 : 500);
      let ok = false;
      try {
        const res = await call('/v1/events', { method: 'POST', body: JSON.stringify({ events: batch }), keepalive });
        ok = !(res.status === 401 || res.status === 429 || res.status >= 500);
      } catch {
        ok = false;
      }
      if (!ok) {
        queue.unshift(...batch);
        if (!keepalive && timer === undefined) timer = window.setTimeout(() => void flushEvents(), FLUSH_MS * 3);
        break;
      }
    }
  } finally {
    sending = false;
  }
}

export function signal(kind: SignalKind, post: FeedPost) {
  push({
    type: 'signal',
    event: {
      kind, post_id: String(post.id), author_id: String(post.author.id), at: isoSeconds(Date.now()),
    },
  });
}

type Impression = {
  post: FeedPost; position: number; startedAt: number; visibleMs: number; since?: number; maxFraction: number;
};
const open = new Map<string, Impression>();

function dwellLine(s: Impression): EventLine | undefined {
  if (s.maxFraction < VISIBLE) return undefined;
  return {
    type: 'dwell',
    event: {
      post_id: String(s.post.id),
      author_id: String(s.post.author.id),
      position: s.position,
      surface: SURFACE,
      started_at: isoSeconds(s.startedAt),
      visible_ms: Math.max(0, Math.round(s.visibleMs)),
      max_fraction: Math.round(s.maxFraction * 100) / 100,
      score: Number((s.post as { score?: number }).score) || 0,
    },
  };
}

/** A post's visibility changed: an impression ends when it leaves the screen. */
export function trackVisibility(post: FeedPost, position: number, fraction: number, now = Date.now()) {
  const id = String(post.id);
  let s = open.get(id);
  if (!s) {
    if (fraction <= 0) return;
    s = {
      post, position, startedAt: now, visibleMs: 0, maxFraction: 0,
    };
    open.set(id, s);
  }
  s.maxFraction = Math.max(s.maxFraction, Math.min(1, fraction));
  if (fraction >= VISIBLE && s.since === undefined) s.since = now;
  if (fraction < VISIBLE && s.since !== undefined) {
    s.visibleMs += now - s.since;
    s.since = undefined;
  }
  if (fraction <= 0) {
    open.delete(id);
    push(dwellLine(s));
  }
}

export function endImpressions(now = Date.now()) {
  open.forEach((s) => {
    if (s.since !== undefined) s.visibleMs += now - s.since;
    push(dwellLine(s));
  });
  open.clear();
}

if (typeof window !== 'undefined') {
  const leave = () => {
    endImpressions();
    void flushEvents(true);
  };
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') leave();
  });
  window.addEventListener('pagehide', leave);
}
