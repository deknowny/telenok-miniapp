// The Телёнок feed API (telenok/server/openapi.yaml): the shapes the feed reads.

export type FeedEntityKind = 'bold' | 'italic' | 'underline' | 'strike' | 'spoiler' | 'code' | 'pre' | 'url'
  | 'text_url' | 'mention' | 'hashtag' | 'cashtag' | 'email' | 'phone' | 'blockquote';

export interface FeedEntity {
  kind: FeedEntityKind;
  offset: number; // UTF-16
  length: number;
  url?: string;
}

/**
 * Telegram's colour of a peer (Channel.color / User.color): a preset of help.getPeerColors (0…6 the seven base
 * colours, 7+ the multi-colour ones), or a collectible's own RGB colours (no id).
 */
export interface PeerColor {
  id?: number;
  background_emoji_id?: number;
  profile_id?: number;
  accent?: number;
  colors?: number[];
  dark_accent?: number;
  dark_colors?: number[];
}

/** «Переслано из …»: where a forwarded post came from. */
export interface FeedForward {
  kind: 'channel' | 'user' | 'hidden';
  id?: number | null;
  name: string;
  username?: string | null;
  message_id?: number | null;
  signature?: string | null;
  url?: string | null;
}

export type PostButtonKind = 'url' | 'callback' | 'web_app' | 'login_url' | 'switch_inline' | 'user_profile' | 'copy'
  | 'game' | 'buy' | 'disabled' | 'other';

/** One of the post's inline buttons (reply_markup). */
export interface PostButton {
  text: string;
  kind: PostButtonKind;
  url?: string;
  /** callback: base64 of the data messages.getBotCallbackAnswer sends. */
  data?: string;
  requires_password?: boolean;
  /** copy: the text; switch_inline: the query. */
  value?: string;
  user_id?: number;
}

export interface FeedAuthor {
  id: string;
  account?: 'channel' | 'user' | 'editorial';
  tg_id?: number;
  name: string;
  handle: string;
  verified: boolean;
  initials: string;
  hue: number;
  peer_color?: PeerColor | null;
  subscribers?: number;
  avatar_url?: string | null;
}

export interface FeedImage {
  url: string;
  width: number;
  height: number;
  placeholder: number[];
}

export interface FeedVideo {
  url: string;
  poster: FeedImage;
  duration: number;
}

export interface FeedLink {
  url: string;
  site: string;
  title: string;
  description: string;
  image?: FeedImage | null;
}

export interface FeedPoll {
  question: string;
  options: string[];
  votes: number[];
  voters: number;
  multiple: boolean;
}

export type FeedMedia =
  | { photo: { _0: FeedImage } }
  | { album: { _0: FeedImage[] } }
  | { video: { _0: FeedVideo } }
  | { link: { _0: FeedLink } }
  | { poll: { _0: FeedPoll } };

export interface CommentAuthor {
  id: number;
  kind: 'user' | 'channel';
  name: string;
  username?: string | null;
  initials: string;
  hue: number;
  peer_color?: PeerColor | null;
  avatar_url?: string | null;
}

export interface FeedPost {
  id: string;
  author: FeedAuthor;
  channel_message_id: number;
  published_at: string;
  /** Edited in Telegram: «изменено» before the time, which stays the publication's. Absent when not edited. */
  edited_at?: string | null;
  text: string;
  entities: FeedEntity[];
  all_entities?: FeedEntity[];
  media?: FeedMedia | null;
  stats: { likes: number; comments: number; shares: number; views: number };
  discussion?: { group_id: number; top_message_id: number } | null;
  /** Comments live in Телёнок itself (a person's or the editorial post): the same bar, «Комментировать» at 0. */
  app_thread?: boolean;
  liked?: boolean;
  reaction_counts?: Record<string, number>;
  top_commenters?: CommentAuthor[];
  /** Always `visible`: the author's own post reads as published whatever moderation decided (OD-331). */
  status?: 'visible' | 'pending' | 'review' | 'hidden';
  own?: boolean;
  moderation_note?: string;
  /** The signed-in reader follows the author in Телёнок (the «Подписки» tab). */
  following?: boolean;
  /** «Мои» (GET /v1/feed/mine): what readers did with the post in Телёнок. */
  activity?: PostActivity;
  /** A post read from the reader's own Telegram channel (the web client's «Подписки»): its chat. */
  tg_chat_id?: string;
  /** A forwarded post: its source, shown under the name as Telegram does. */
  forward?: FeedForward | null;
  /** The post's inline buttons, row by row, under the card. */
  buttons?: PostButton[][];
}

/** What readers did with a post in Телёнок's clients (the author's own reading left out). */
export interface PostActivity {
  impressions: number;
  readers: number;
  read_through: number;
  likes: number;
  comments: number;
  channel_opens: number;
  shares: number;
  show_less: number;
}

export interface MineWeek {
  days: number;
  since: string;
  posts: number;
  activity: PostActivity;
}

/** Why a page is empty (GET /v1/feed/subscriptions). */
export interface FeedEmpty {
  kind: 'guest' | 'no_follows' | 'no_posts';
  text: string;
}

export interface FeedPage {
  items: FeedPost[];
  next_cursor: string | null;
  empty?: FeedEmpty | null;
  /** «Мои»: the last 7 days over all the reader's posts, on the first page. */
  week?: MineWeek | null;
}

export interface ScoredComment {
  message_id: number;
  reply_to?: number | null;
  date: string;
  score: number;
  folded: boolean;
  replies: number;
  reactions: number;
  from_channel: boolean;
  text: string;
  entities: FeedEntity[];
  author?: CommentAuthor | null;
  reaction_counts?: Record<string, number>;
  /** The signed-in reader wrote it. */
  own?: boolean;
}

export interface CommentsPage {
  post_id: string;
  count: number;
  comments: ScoredComment[];
  /** `telenok`: Телёнок's own thread of a person's or the editorial post; `telegram`: a channel's discussion. */
  thread?: 'telegram' | 'telenok';
  /** A signed-in reader of a Телёнок thread may write. */
  can_comment?: boolean;
  /** The reader wrote the post: they may hide others' comments. */
  can_hide?: boolean;
}

/** «Новое» is the ranked feed, «Подписки» the channels the reader follows, «Мои» the reader's own posts. */
export type FeedScope = 'for_you' | 'subscriptions' | 'mine';
