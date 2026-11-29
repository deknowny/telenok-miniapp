// Pure helpers of the feed: numbers, dates, names, colours, links, comment threads. They match the
// first Mini App of the feed (telenok/server/webapp/render.js), so both draw the same post the same way.

import type { ReportReason } from './api';
import type { IosMenuIcon } from './iosIcons';
import type {
  CommentAuthor, FeedAuthor, FeedEntity, FeedPost, PeerColor, ScoredComment,
} from './types';

/** 999, 1,2K, 12,4K, 124K, 1,5M — the counters of channel posts, as Telegram iOS shows views. */
export function formatCount(value: number, point = ',') {
  const n = Math.max(0, Math.floor(Number(value) || 0));
  const short = (v: number, unit: string) => {
    const s = v < 100 ? (Math.floor(v * 10) / 10).toString() : Math.floor(v).toString();
    return s.replace('.', point) + unit;
  };
  if (n < 1000) return String(n);
  if (n < 1_000_000) return short(n / 1000, 'K');
  return short(n / 1_000_000, 'M');
}

const MONTHS = ['янв.', 'февр.', 'мар.', 'апр.', 'мая', 'июн.', 'июл.', 'авг.', 'сент.', 'окт.', 'нояб.', 'дек.'];
const pad = (n: number) => String(n).padStart(2, '0');

/** The time inside a bubble: «14:05» today, «вчера», «18 нояб.», «2 янв. 2025». */
export function formatStamp(iso: string, now = new Date()) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diffDays = Math.round((day(now) - day(d)) / 86_400_000);
  if (diffDays <= 0) return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  if (diffDays === 1) return 'вчера';
  const date = `${d.getDate()} ${MONTHS[d.getMonth()]}`;
  return d.getFullYear() === now.getFullYear() ? date : `${date} ${d.getFullYear()}`;
}

/** A post's time as Telegram's message meta (iOS 100032): «23:02» whatever the day, the date is not written. */
export function formatTime(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** «1 комментарий», «3 комментария», «5 комментариев». */
export function plural(n: number, one: string, few: string, many: string) {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
  return many;
}

export function commentsLabel(n: number) {
  return `${formatCount(n)} ${plural(n, 'комментарий', 'комментария', 'комментариев')}`;
}

// The seven avatar gradients (top, bottom) and name colours, in the same order as the iOS fork.
const AVATAR = [
  ['#FF885E', '#FF516A'],
  ['#FFCD6A', '#FFA85C'],
  ['#82B1FF', '#665FFF'],
  ['#A0DE7E', '#54CB68'],
  ['#53EDD6', '#28C9B7'],
  ['#72D5FD', '#2A9EF1'],
  ['#E0A2F3', '#D669ED'],
];
const NAME = {
  light: ['#CC5049', '#D67722', '#955CDB', '#40A920', '#309EBA', '#368AD1', '#C7508B'],
  dark: ['#FF8E86', '#FFA357', '#B18FFF', '#4DD6BF', '#45E8D1', '#7AD4FF', '#FF7FD5'],
};

export function colorIndex(hue: number) {
  return Math.abs(Math.floor((Number(hue) || 0) * AVATAR.length)) % AVATAR.length;
}

/** Telegram's avatar colour of an id when the peer has no colour of its own (`id % 7`), on the `hue` scale. */
export function telegramHue(id: number | string) {
  const n = Math.abs(Number(String(id).replace(/^-100/, '').replace(/^-/, ''))) || 0;
  return ((n % 7) + 0.5) / 7;
}

/** The hue of a peer colour preset (Telegram's AvatarNode: `id % 7`), or of the peer's id without one. */
export function peerHue(color: PeerColor | null | undefined, id: number | string) {
  return color?.id !== undefined ? ((color.id % 7) + 0.5) / 7 : telegramHue(id);
}

/**
 * A person's or the editorial post's author as iOS draws it (TelenokFeedPersonAdapter): a channel of their name on
 * Telegram's colour of their id (`tg_id % 7`), their own colour not used; without a Telegram id (the editorial
 * author) the server's hue. A channel's author stays as it is.
 */
export function cardAuthor<T extends { account?: string; tg_id?: number; hue: number; peer_color?: PeerColor | null }>(
  author: T,
): T {
  if (!author.account || author.account === 'channel') return author;
  const hue = typeof author.tg_id === 'number' ? telegramHue(author.tg_id) : author.hue;
  return { ...author, peer_color: undefined, hue };
}

/** Telegram's «изменено» before the time: the post was edited (not a hidden edit). */
export function isEdited(post: FeedPost, native?: { isEdited?: boolean }) {
  return native?.isEdited ?? Boolean(post.edited_at);
}

/**
 * The `peer-color-N` class of a name, as Web A's getPeerColorKey: the peer's preset when known (the web client has
 * every preset from the server config; the Mini App draws 7+ in their base colour), otherwise the avatar's colour.
 */
export function peerColorKey(author: { hue: number; peer_color?: PeerColor | null }) {
  const id = author.peer_color?.id;
  return id !== undefined && id >= 0 && id <= 25 ? id : colorIndex(author.hue);
}

function rgb(n: number) {
  return `#${(n & 0xffffff).toString(16).padStart(6, '0')}`;
}

/** A collectible colour's accent for the name (the dark one in the night theme); undefined for a preset. */
export function collectibleAccent(color: PeerColor | null | undefined, isDark: boolean) {
  if (!color || color.id !== undefined) return undefined;
  const value = isDark ? (color.dark_accent ?? color.accent) : color.accent;
  return value === undefined ? undefined : rgb(value);
}

/** «Переслано из Jet Feed», as Telegram's forward header. */
export function forwardLine(post: FeedPost) {
  const name = post.forward?.name?.trim();
  return name ? `Переслано из ${name}` : undefined;
}

export function avatarColors(hue: number) {
  return AVATAR[colorIndex(hue)];
}

export function nameColor(hue: number, isDark: boolean) {
  return NAME[isDark ? 'dark' : 'light'][colorIndex(hue)];
}

export function initials(name: string) {
  const words = String(name || '').replace(/[^\p{L}\p{N}\s]/gu, ' ').trim().split(/\s+/).filter(Boolean);
  if (!words.length) return '';
  const first = [...words[0]][0] || '';
  const second = words.length > 1 ? [...words[1]][0] || '' : '';
  return (first + second).toUpperCase();
}

export function isPersonPost(post: FeedPost) {
  return post.author.account === 'user';
}

/** The person's own profile, or undefined without a username. */
export function personUrl(post: FeedPost) {
  return isPersonPost(post) && post.author.handle ? `https://t.me/${post.author.handle}` : undefined;
}

/** The public address of a post; undefined for a private channel or a person's post. */
export function postLink(post: FeedPost) {
  if (isPersonPost(post) || !post.author.handle) return undefined;
  return `https://t.me/${post.author.handle}/${post.channel_message_id}`;
}

/** The post itself, also inside a private channel (by its id, for its members). */
export function postUrl(post: FeedPost) {
  if (isPersonPost(post)) return undefined;
  if (post.author.handle) return `https://t.me/${post.author.handle}/${post.channel_message_id}`;
  if (post.author.tg_id) return `https://t.me/c/${post.author.tg_id}/${post.channel_message_id}`;
  return undefined;
}

export function channelUrl(post: FeedPost) {
  if (isPersonPost(post)) return personUrl(post);
  if (post.author.handle) return `https://t.me/${post.author.handle}`;
  return postUrl(post);
}

/** The whole discussion at its first known comment. */
export function commentsLink(post: FeedPost, firstCommentId?: number) {
  if (isPersonPost(post)) return undefined;
  const comment = firstCommentId && firstCommentId > 0 ? Math.floor(firstCommentId) : 1;
  const msg = post.channel_message_id;
  if (post.author.handle) return `https://t.me/${post.author.handle}/${msg}?comment=${comment}`;
  if (post.author.tg_id) return `https://t.me/c/${post.author.tg_id}/${msg}?comment=${comment}`;
  return undefined;
}

export function shareLink(post: FeedPost) {
  const link = postLink(post);
  return link ? `https://t.me/share/url?url=${encodeURIComponent(link)}` : undefined;
}

/** The quiet line under the author's name, as a channel's: the @username, or nothing. */
export function authorLine(post: FeedPost) {
  return post.author.handle ? `@${post.author.handle}` : undefined;
}

/** A link the page may open: http(s), tg:, mailto:, tel:. Anything else is dropped. */
export function safeUrl(raw?: string) {
  const s = String(raw || '').trim();
  if (!s) return undefined;
  if (/^(https?:|tg:|mailto:|tel:)/i.test(s)) return s;
  if (/^[a-z][a-z0-9+.-]*:/i.test(s)) return undefined;
  return `https://${s.replace(/^\/+/, '')}`;
}

export function reactionEmoji(key: string) {
  if (key === 'paid') return '⭐';
  if (!key || key.startsWith('custom:')) return undefined;
  return key === '❤' ? '❤️' : key;
}

export interface ReactionPill {
  emoji: string;
  count: number;
  chosen: boolean;
  isLike: boolean;
}

/**
 * Reaction pills, the biggest first. Our readers' likes (`likes` minus the channel's own counts) join
 * the heart, which is chosen when this reader liked the post.
 */
export function reactionPills(
  counts: Record<string, number> | undefined, like?: { likes: number; liked?: boolean },
): ReactionPill[] {
  const map = new Map<string, number>();
  let telegram = 0;
  Object.entries(counts || {}).forEach(([key, n]) => {
    const count = Math.max(0, Math.floor(Number(n) || 0));
    telegram += count;
    const emoji = reactionEmoji(key);
    if (!emoji || !count) return;
    map.set(emoji, (map.get(emoji) || 0) + count);
  });
  if (like) {
    const ours = Math.max(0, Math.floor(Number(like.likes) || 0) - telegram);
    if (ours || like.liked || map.has('❤️')) map.set('❤️', (map.get('❤️') || 0) + ours);
  }
  return [...map.entries()]
    .map(([emoji, count]) => ({
      emoji, count, chosen: emoji === '❤️' && Boolean(like?.liked), isLike: Boolean(like) && emoji === '❤️',
    }))
    .filter((p) => p.count > 0 || p.chosen)
    .sort((a, b) => b.count - a.count || Number(b.isLike) - Number(a.isLike));
}

/** Long posts are cut to this many characters behind «Подробнее». */
export const COLLAPSE_CHARS = 700;

export function collapsePoint(text: string) {
  if (text.length <= COLLAPSE_CHARS * 1.25) return undefined;
  const head = text.slice(0, COLLAPSE_CHARS);
  const para = head.lastIndexOf('\n');
  if (para > COLLAPSE_CHARS * 0.5) return para;
  const sentence = Math.max(head.lastIndexOf('. '), head.lastIndexOf('! '), head.lastIndexOf('? '));
  if (sentence > COLLAPSE_CHARS * 0.5) return sentence + 1;
  const space = head.lastIndexOf(' ');
  return space > 0 ? space : COLLAPSE_CHARS;
}

export function cutEntities(entities: FeedEntity[], end: number) {
  return entities
    .filter((e) => e.offset < end)
    .map((e) => ({ ...e, length: Math.min(e.length, end - e.offset) }));
}

export function commenterName(comment: ScoredComment, post: FeedPost) {
  if (comment.author?.name) return comment.author.name;
  if (comment.from_channel) return post.author.name;
  return 'Участник';
}

/**
 * Who wrote a comment, for drawing: their profile, the channel for its own replies, or nobody. The reader's own
 * comment takes `readerPhoto` (their Telegram photo the Mini App knows) when the server has no photo of them.
 */
export function commentFace(
  comment: ScoredComment, post: FeedPost, readerPhoto?: string,
): CommentAuthor | FeedAuthor | undefined {
  if (comment.author) {
    if (comment.own && !comment.author.avatar_url && readerPhoto) return { ...comment.author, avatar_url: readerPhoto };
    return comment.author;
  }
  if (comment.from_channel) return cardAuthor(post.author);
  return undefined;
}

export type Quote =
  | { kind: 'post' }
  | { kind: 'comment'; target: ScoredComment }
  | { kind: 'missing'; id: number };

/**
 * The reply header of a comment in a thread: none for a comment on the post or for a reply to the
 * root of its branch; the post; the comment it answers; or a placeholder when that one is not loaded.
 */
export function quoteFor(
  comment: ScoredComment, byId: Map<number, ScoredComment>, post: FeedPost, branchRoot?: number,
): Quote | undefined {
  const to = comment.reply_to ?? undefined;
  if (to === undefined) return undefined;
  const top = post.discussion?.top_message_id;
  if (top && to === top) return { kind: 'post' };
  if (branchRoot !== undefined && to === branchRoot) return undefined;
  const target = byId.get(to);
  if (target) return { kind: 'comment', target };
  return { kind: 'missing', id: to };
}

export interface CommentThread {
  comment: ScoredComment;
  replies: ScoredComment[];
}

/** Top-level comments best first (folded last), each with its replies of any depth, oldest first. */
export function threads(comments: ScoredComment[]): CommentThread[] {
  const byId = new Map(comments.map((c) => [c.message_id, c]));
  const rootOf = (c: ScoredComment) => {
    let cur = c;
    const seen = new Set<number>();
    let to = cur.reply_to ?? undefined;
    while (to !== undefined && byId.has(to) && !seen.has(to)) {
      seen.add(cur.message_id);
      cur = byId.get(to)!;
      to = cur.reply_to ?? undefined;
    }
    return cur;
  };
  const roots = new Map<number, CommentThread>();
  comments.forEach((c) => {
    const r = rootOf(c);
    if (!roots.has(r.message_id)) roots.set(r.message_id, { comment: r, replies: [] });
    if (r !== c) roots.get(r.message_id)!.replies.push(c);
  });
  const list = [...roots.values()];
  list.forEach((t) => t.replies.sort((a, b) => a.message_id - b.message_id));
  list.sort((a, b) => Number(a.comment.folded) - Number(b.comment.folded)
    || b.comment.score - a.comment.score || a.comment.message_id - b.comment.message_id);
  return list;
}

export function placeholderGradient(placeholder?: number[]) {
  const [a, b] = placeholder || [];
  if (a === undefined) return undefined;
  const hex = (c: number) => `#${Number(c).toString(16).padStart(6, '0')}`;
  return `linear-gradient(135deg, ${hex(a)}, ${hex(b === undefined ? a : b)})`;
}

export function formatDuration(sec: number) {
  const s = Math.max(0, Math.round(sec || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/**
 * The first hashtag, as Telegram finds one: «#» at the start of a word, never inside a link
 * («https://example.com/login#signin» has none). The iOS feed's topic of a post.
 */
export function firstHashtag(text: string, entities: FeedEntity[] = []) {
  const tagged = entities.find((e) => e.kind === 'hashtag');
  if (tagged) return text.slice(tagged.offset, tagged.offset + tagged.length);
  const re = /(?<![\p{L}\p{N}_/#&=?.:%-])#[\p{L}\p{N}_]*\p{L}[\p{L}\p{N}_]*/gu;
  for (const m of text.matchAll(re)) {
    const before = text.slice(0, m.index);
    const word = before.slice(before.search(/\S*$/u));
    if (!word.includes('://') && !word.toLowerCase().startsWith('www.')) return m[0];
  }
  return undefined;
}

/** «#побережье» → «Побережье», «#new_york» → «New york». */
export function topicTitle(hashtag: string) {
  const word = hashtag.replace(/^#+/, '').replace(/_/g, ' ');
  return word.charAt(0).toUpperCase() + word.slice(1);
}

export function postTopic(post: FeedPost) {
  const tag = firstHashtag(post.text || '', post.all_entities || post.entities || []);
  return tag ? topicTitle(tag) : undefined;
}

/** The text without the hashtags at its end: the topic shows under the author's name instead. */
export function withoutTrailingTags(text: string) {
  const m = text.match(/(?:\s*#[\p{L}\p{N}_]+)+\s*$/u);
  if (!m || m.index === undefined || !text.slice(0, m.index).trim()) return text;
  return text.slice(0, m.index);
}

// MARK: the card's arrangement (iOS TelenokFeedAdaptiveLayout, TelenokFeedPostItem)

/** The reader's «visuality» (0 a reader of text … 1 a looker at pictures): iOS's default, 0.2. */
export const FEED_VISUALITY = 0.2;

export type FeedShape = 'textOnly' | 'photoLead' | 'photoBalanced' | 'photoTextLead' | 'album' | 'video' | 'link'
  | 'other';

/** Lines of text at the feed column's width, roughly (≈ 40 characters a line), as iOS's TelenokFeedPostShape.lines. */
export function textLines(text: string) {
  if (!text) return 0;
  return text.split('\n').reduce((n, line) => n + Math.max(1, Math.ceil(line.length / 40)), 0);
}

/** What leads in the post. Text the iOS card leaves to Telegram's bubble (spoilers) does not count, as there. */
export function postShape(post: Pick<FeedPost, 'text' | 'media' | 'entities' | 'all_entities'>): FeedShape {
  const entities = post.all_entities || post.entities || [];
  const text = entities.some((e) => e.kind === 'spoiler') ? '' : post.text || '';
  const media = post.media;
  if (!media) return 'textOnly';
  if ('photo' in media) {
    const n = textLines(text);
    return n <= 2 ? 'photoLead' : n <= 7 ? 'photoBalanced' : 'photoTextLead';
  }
  if ('album' in media) return 'album';
  if ('video' in media) return 'video';
  if ('link' in media) return 'link';
  return 'other';
}

export type CardLayout =
  | { kind: 'textOnly' }
  | { kind: 'thumbnail'; size: number }
  | { kind: 'wide'; maxTall: number }
  | { kind: 'strip' }
  | { kind: 'grid' }
  | { kind: 'videoCompact'; width: number; height: number }
  | { kind: 'videoWide'; maxTall: number }
  | { kind: 'linkThumbnail' }
  | { kind: 'linkWide' };

/** Thumbnails grow with v: 72 + 16·v pt. */
export function thumbnailSize(v = FEED_VISUALITY) {
  return Math.round(72 + 16 * Math.min(Math.max(v, 0), 1));
}

/** How a post's card is arranged (iOS TelenokFeedAdaptiveLayout.of). */
export function cardLayout(
  post: Pick<FeedPost, 'text' | 'media' | 'entities' | 'all_entities'>, v = FEED_VISUALITY,
): CardLayout {
  const thumb = thumbnailSize(v);
  const grow = Math.min(Math.max((v - 0.4) / 0.4, 0), 1);
  const shape = postShape(post);
  const media = post.media;
  switch (shape) {
    case 'photoLead':
      return { kind: 'wide', maxTall: 0.75 + 0.5 * grow };
    case 'photoBalanced':
      return v >= 0.5 ? { kind: 'wide', maxTall: 0.75 + 0.5 * grow } : { kind: 'thumbnail', size: thumb };
    case 'photoTextLead':
      return v >= 0.75 ? { kind: 'wide', maxTall: 0.5625 } : { kind: 'thumbnail', size: thumb };
    case 'album': {
      const n = media && 'album' in media ? media.album._0.length : 0;
      return v >= 0.6 && n >= 3 ? { kind: 'grid' } : { kind: 'strip' };
    }
    case 'video': {
      const poster = media && 'video' in media ? media.video._0.poster : undefined;
      const vertical = poster ? poster.width / Math.max(1, poster.height) < 0.9 : false;
      if (v >= 0.5) return { kind: 'videoWide', maxTall: vertical ? 1.25 : 0.5625 };
      const width = Math.round(thumb * 16 / 9 * 0.82);
      return { kind: 'videoCompact', width, height: Math.floor(width * 9 / 16) };
    }
    case 'link': {
      const hasImage = Boolean(media && 'link' in media && media.link._0.image);
      return hasImage && v >= 0.7 ? { kind: 'linkWide' } : { kind: 'linkThumbnail' };
    }
    default:
      return { kind: 'textOnly' };
  }
}

/** Lines the card shows before «Подробнее» (iOS: a reader of text gets more lines than a looker). */
export function maxTextLines(shape: FeedShape, v = FEED_VISUALITY) {
  if (shape === 'textOnly') return Math.round(14 - 6 * v);
  if (shape === 'photoTextLead') return Math.round(10 - 6 * v);
  return Math.round(8 - 3 * v);
}

/** Where a sentence or a paragraph ends (iOS telenokFeedCutAtSentence): before a line break, after .!?…») + space. */
export function sentenceEnds(text: string) {
  const ends = new Set<number>();
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '\n') ends.add(i);
    else if ('.!?…»)'.includes(c) && i + 1 < text.length && (text[i + 1] === ' ' || text[i + 1] === '\n')) {
      ends.add(i + 1);
    }
  }
  return [...ends].sort((a, b) => b - a);
}

/** How the laid-out text answers: its lines, and how many the first `length` characters take with a token after. */
export interface TextLines {
  total: number;
  /** Lines of text.slice(0, length) followed by « Подробнее». */
  withMore: (length: number) => number;
  /** The longest beginning that ends on line `lines` with «… Подробнее» after it. */
  truncate: (lines: number) => number;
}

export type TextCut = { at: number; ellipsis: boolean };

/**
 * Where the card cuts a long text (iOS TelenokFeedPostItem.placeText): nothing when it fits in `maxLines`; else at
 * the last sentence or paragraph end that keeps « Подробнее» within the lines, when that end is not too early
 * (at least 60 % of them, 2 at least); else Telegram's own truncation, «… Подробнее» at the end of the last line.
 */
export function textCut(text: string, maxLines: number, lines: TextLines): TextCut | undefined {
  if (maxLines <= 0 || lines.total <= maxLines) return undefined;
  const minLines = Math.max(2, Math.round(maxLines * 0.6));
  let tries = 0;
  for (const end of sentenceEnds(text)) {
    const at = text.slice(0, end).trimEnd().length;
    if (!at) continue;
    const n = lines.withMore(at);
    if (n <= maxLines) {
      if (n >= minLines) return { at, ellipsis: false };
      break;
    }
    tries += 1;
    if (tries > 24) break;
  }
  return { at: lines.truncate(maxLines), ellipsis: true };
}

// iOS's report reasons with their icons (Telenok.Feed.Report*)
export const REPORT_REASONS: { id: ReportReason; text: string; icon: IosMenuIcon }[] = [
  { id: 'spam', text: 'Спам', icon: 'delete' },
  { id: 'violence', text: 'Насилие', icon: 'violence' },
  { id: 'porn', text: 'Порнография', icon: 'porn' },
  { id: 'illegal', text: 'Незаконный контент', icon: 'illegal' },
  { id: 'other', text: 'Другое', icon: 'report' },
];
