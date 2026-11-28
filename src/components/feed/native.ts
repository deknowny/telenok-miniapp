// What the signed-in web client knows about a channel post from Telegram itself (channels.getMessages):
// its reactions, views and the «edited» mark (comments stay the feed server's count). The feed's code stays free of MTProto: the web
// client hands a source in (nativeTelegram.ts), the Mini App has none and draws the feed server's data.

import type {
  FeedForward, FeedPage, FeedPost, PeerColor, PostButton,
} from './types';

export interface NativeReaction {
  emoji: string;
  count: number;
  chosen: boolean;
}

export interface NativeInfo {
  reactions: NativeReaction[];
  views?: number;
  isEdited?: boolean;
  /** A channel the reader is not in: the card offers to join it, as iOS does. */
  canJoin?: boolean;
  /** Telegram's colour of the channel (null: none of its own). */
  peerColor?: PeerColor | null;
  /** «Переслано из …» as Telegram has it (null: not forwarded). */
  forward?: FeedForward | null;
  /** The post's inline buttons as Telegram has them now. */
  buttons?: PostButton[][];
}

/** The bot's answer to a callback button (messages.getBotCallbackAnswer). */
export interface CallbackAnswer {
  message?: string;
  /** Shown as an alert, not a toast. */
  isAlert?: boolean;
  url?: string;
}

export interface NativeSource {
  /** Telegram's own data of the post; undefined when it cannot be read (a private channel, an error). */
  load(post: FeedPost): Promise<NativeInfo | undefined>;
  /** Sets or takes back one of the reader's reactions; resolves with the post's data after it. */
  react(post: FeedPost, emoji: string, isChosen: boolean): Promise<NativeInfo | undefined>;
  /** Joins the post's channel in Telegram. */
  join(post: FeedPost): Promise<void>;
  /** Presses a callback button of the post as the reader; undefined when Telegram did not answer. */
  callback?: (post: FeedPost, button: PostButton) => Promise<CallbackAnswer | undefined>;
  /** «Подписки» from the reader's own Telegram channels, as iOS builds it. */
  subscriptions?: (cursor: string | undefined, limit: number) => Promise<FeedPage>;
}
