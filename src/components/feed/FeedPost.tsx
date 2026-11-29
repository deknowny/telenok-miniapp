// A feed post drawn as Web A draws a channel message: the bubble (`.Message > .message-content`), the
// sender line in the peer colour, media edge to edge, the text with entities, reactions with the
// views and time (`.Reactions` + `.MessageMeta`), and the «N комментариев» bar (`.CommentButton`)
// with the latest commenters' faces. Double tap likes, a long press (or right click) opens the menu.

import {
  memo, useEffect, useLayoutEffect, useRef, useState,
} from '../../lib/teact/teact';

import type { TextCut, TextLines } from './helpers';
import type { NativeInfo, NativeSource } from './native';
import type { FeedImage, FeedPost as FeedPostType, PostButton } from './types';

import buildClassName from '../../util/buildClassName';
import {
  authorLine, cardAuthor, cardLayout, collectibleAccent, commentsLabel, cutEntities, formatCount, formatDuration,
  formatTime, forwardLine, isEdited, isPersonPost, maxTextLines, peerColorKey, peerHue, placeholderGradient, plural,
  postShape, postTopic, reactionPills, textCut, withoutTrailingTags,
} from './helpers';
import renderEntities from './renderEntities';

import VerifiedIcon from '../common/VerifiedIcon';
import FeedAvatar from './FeedAvatar';
import FeedButtons from './FeedButtons';
import FeedReactions from './FeedReactions';

import '../middle/message/Message.scss';
import '../middle/message/MessageMeta.scss';
import '../middle/message/CommentButton.scss';
import '../middle/message/WebPage.scss';
import mediaStyles from '../middle/message/media.module.scss';

type OwnProps = {
  post: FeedPostType;
  position: number;
  isFull?: boolean;
  noComments?: boolean;
  onLike: (post: FeedPostType, onlyLike?: boolean) => void;
  onOpenComments: (post: FeedPostType) => void;
  /** A tap on the card (iOS openPost): a person's post opens its thread, a channel's post opens in Telegram. */
  onOpenPost?: (post: FeedPostType) => void;
  onOpenChannel: (post: FeedPostType) => void;
  onOpenMedia: (post: FeedPostType, images: FeedImage[], index: number) => void;
  /** A long press: the post's menu under its card (`source`). */
  onMenu: (post: FeedPostType, source?: HTMLElement) => void;
  onExpand: (post: FeedPostType) => void;
  /** A tap on one of the post's inline buttons; resolves when its answer came (the button's spinner till then). */
  onButton?: (post: FeedPostType, button: PostButton) => Promise<void> | void;
  onVisibility?: (post: FeedPostType, position: number, fraction: number) => void;
  /** Signed in to Telegram (the web client): the post's own reactions, views and «edited». */
  native?: NativeSource;
};

const LONG_PRESS_MS = 480;
const DOUBLE_TAP_MS = 320;
const MORE = 'Подробнее';

/**
 * The laid-out text as iOS's TextNode answers it: its lines (the computed line height from the first line's top),
 * and where a beginning of it ends with a token after it. `root` holds the text's own text nodes; the views and time,
 * «Подробнее» and a picture beside the text are left out. Undefined when the text nodes are not the text (an entity
 * drew something else).
 */
function measureLines(root: HTMLElement, text: string): TextLines | undefined {
  const nodes: { node: Text; start: number }[] = [];
  let length = 0;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => ((n.parentElement?.closest(
      '.MessageMeta, .feed-read-more, .feed-beside, .feed-link, .feed-poll',
    ))
      ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  });
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    nodes.push({ node: n as Text, start: length });
    length += (n as Text).length;
  }
  if (length !== text.length || !length) return undefined;
  const style = getComputedStyle(root);
  const lineHeight = parseFloat(style.lineHeight);
  if (!lineHeight) return undefined;
  const box = root.getBoundingClientRect();
  const contentTop = box.top + parseFloat(style.paddingTop);
  const right = box.right - parseFloat(style.paddingRight);
  const beside = root.querySelector('.feed-beside')?.getBoundingClientRect();
  const range = document.createRange();
  const rectOf = (i: number) => {
    let k = nodes.length - 1;
    while (k > 0 && nodes[k].start > i) k--;
    range.setStart(nodes[k].node, i - nodes[k].start);
    range.setEnd(nodes[k].node, i - nodes[k].start + 1);
    const rects = range.getClientRects();
    return rects[rects.length - 1] || range.getBoundingClientRect();
  };
  const lineOf = (r: DOMRect) => Math.max(0, Math.floor((r.top + r.height / 2 - contentTop) / lineHeight));
  // A line's right edge: the column, or the picture's left beside it, 10 before it
  const rightOf = (line: number) => {
    const y = contentTop + (line + 0.5) * lineHeight;
    return beside && y < beside.bottom + 2 ? Math.min(right, beside.left - 10) : right;
  };
  const probe = document.createElement('span');
  probe.className = 'feed-read-more';
  probe.style.cssText = 'position:absolute;visibility:hidden;white-space:pre';
  root.appendChild(probe);
  const widthOf = (s: string) => {
    probe.textContent = s;
    return probe.getBoundingClientRect().width;
  };
  const more = widthOf(` ${MORE}`);
  const truncated = widthOf(`… ${MORE}`);
  probe.remove();
  // The last character that is not a line break or a space at a line's end
  const visible = (i: number) => !/\s/.test(text[i]);
  let last = text.length - 1;
  while (last > 0 && !visible(last)) last--;
  const total = lineOf(rectOf(last)) + 1;
  return {
    total,
    withMore: (n) => {
      let i = n - 1;
      while (i > 0 && !visible(i)) i--;
      const r = rectOf(i);
      const line = lineOf(r);
      return r.right + more <= rightOf(line) + 0.5 ? line + 1 : line + 2;
    },
    truncate: (lines) => {
      // The last character on line `lines` after which «… Подробнее» still fits
      let i = text.length - 1;
      while (i > 0 && lineOf(rectOf(i)) > lines - 1) i--;
      while (i > 0) {
        const r = rectOf(i);
        if (visible(i) && r.right + truncated <= rightOf(lines - 1) + 0.5) break;
        i--;
      }
      return i + 1;
    },
  };
}

let visibilityObserver: IntersectionObserver | undefined;
const visibilityHandlers = new WeakMap<Element, (fraction: number) => void>();

function observeVisibility(el: Element, onChange: (fraction: number) => void) {
  if (!visibilityObserver) {
    visibilityObserver = new IntersectionObserver((entries) => {
      entries.forEach((e) => {
        const screen = e.rootBounds ? e.rootBounds.height : window.innerHeight;
        const fraction = e.isIntersecting
          ? Math.max(e.intersectionRatio, screen ? e.intersectionRect.height / screen : 0) : 0;
        visibilityHandlers.get(e.target)?.(fraction);
      });
    }, { threshold: [0, 0.1, 0.25, 0.5, 0.75, 1] });
  }
  visibilityHandlers.set(el, onChange);
  visibilityObserver.observe(el);
  return () => {
    visibilityObserver?.unobserve(el);
    visibilityHandlers.delete(el);
  };
}

function Picture({
  image, ratio, className, onClick,
}: { image: FeedImage; ratio?: number; className?: string; onClick?: () => void }) {
  const [isLoaded, setIsLoaded] = useState(false);
  // As iOS 100031 (placeWide): a single picture is shown whole; its box takes the picture's shape, at most as
  // tall as it is wide and no flatter than 0.3, and a picture of another shape sits in it over its blurred copy
  const isWhole = !ratio;
  const r = ratio || Math.min(1 / 0.3, Math.max(1, image.width / Math.max(1, image.height)));
  const gradient = placeholderGradient(image.placeholder);
  return (
    <div
      className={buildClassName('media-inner', mediaStyles.frame, 'interactive', 'feed-picture', className)}
      style={`aspect-ratio: ${r}${gradient ? `; background-image: ${gradient}` : ''}`}
      onClick={onClick}
      role="button"
      aria-label="Открыть фото"
    >
      {isWhole && (
        <span className="feed-picture-backdrop" style={`background-image: url("${image.url}")`} aria-hidden />
      )}
      <img
        src={image.url}
        className={buildClassName('full-media', 'feed-fade', isLoaded && 'feed-fade-shown', isWhole && 'feed-whole')}
        alt=""
        loading="lazy"
        decoding="async"
        draggable={false}
        onLoad={() => setIsLoaded(true)}
      />
    </div>
  );
}

const FeedPost = ({
  post, position, isFull, noComments,
  onLike, onOpenComments, onOpenPost, onOpenChannel, onOpenMedia, onMenu, onExpand, onVisibility, onButton, native,
}: OwnProps) => {
  const ref = useRef<HTMLDivElement>();
  const [isExpanded, setIsExpanded] = useState(Boolean(isFull));
  const [isVideoPlaying, setIsVideoPlaying] = useState(false);
  const [burstKey, setBurstKey] = useState(0);
  const gestureRef = useRef<{
    timer?: number; x: number; y: number; lastTap: number; pressed?: boolean; tapTimer?: number;
  }>({
    x: 0, y: 0, lastTap: 0,
  });
  const textRef = useRef<HTMLDivElement>();
  // Where the card cuts the text, once it is laid out (undefined: not measured yet, null: it fits)
  const [cut, setCut] = useState<TextCut | false | undefined>(undefined);

  useEffect(() => {
    if (!onVisibility || !ref.current || post.own) return undefined;
    return observeVisibility(ref.current, (fraction) => onVisibility(post, position, fraction));
  }, [onVisibility, post, position]);

  const [busyButton, setBusyButton] = useState<PostButton | undefined>();

  // A channel's post read with the reader's own Telegram session, as the iOS feed does
  const [nativeInfo, setNativeInfo] = useState<NativeInfo | undefined>();
  const [isJoinRequested, setIsJoinRequested] = useState(false);
  useEffect(() => {
    if (!native || isPersonPost(post)) return undefined;
    let isCurrent = true;
    void native.load(post).then((info) => {
      if (isCurrent) setNativeInfo(info);
    });
    return () => {
      isCurrent = false;
    };
  }, [native, post]);

  const react = (emoji: string, isChosen: boolean) => {
    if (!native || !nativeInfo) return;
    // At once on the card, then Telegram's own numbers
    const others = nativeInfo.reactions.filter((r) => r.emoji !== emoji);
    const was = nativeInfo.reactions.find((r) => r.emoji === emoji);
    const count = Math.max(0, (was?.count || 0) + (isChosen ? -1 : 1));
    setNativeInfo({
      ...nativeInfo,
      reactions: (count ? [...others, { emoji, count, chosen: !isChosen }] : others).sort((a, b) => b.count - a.count),
    });
    void native.react(post, emoji, isChosen).then((info) => {
      if (info) setNativeInfo(info);
    });
  };
  const like = (onlyLike?: boolean) => {
    if (!nativeInfo) {
      onLike(post, onlyLike);
      return;
    }
    const heart = nativeInfo.reactions.find((r) => r.emoji === '❤' || r.emoji === '❤️');
    if (onlyLike && heart?.chosen) return;
    react(heart?.emoji || '❤', Boolean(heart?.chosen));
  };
  const media = post.media;
  // The hashtags at the end go: the first one is the topic under the author's name, as iOS
  const topic = postTopic(post);
  // Telegram's data of the post: from Telegram itself when signed in (the web client), else the feed server's
  const author = nativeInfo?.peerColor !== undefined ? {
    ...post.author,
    peer_color: nativeInfo.peerColor,
    hue: peerHue(nativeInfo.peerColor, post.author.tg_id ?? post.author.hue),
  } : cardAuthor(post.author);
  const nameKey = peerColorKey(author);
  const accent = collectibleAccent(author.peer_color, document.documentElement.classList.contains('theme-dark'));
  const nameStyle = accent ? `--accent-color: ${accent}` : undefined;
  const forwarded = forwardLine(nativeInfo?.forward !== undefined ? { ...post, forward: nativeInfo.forward } : post);
  const buttons = nativeInfo?.buttons ?? post.buttons;
  const text = withoutTrailingTags(post.text || '');
  const entities = cutEntities(post.all_entities || post.entities || [], text.length);
  // The card's arrangement as the iOS feed's (TelenokFeedAdaptiveLayout at the reader's visuality); on top of its
  // thread an album shows all its pictures
  const shape = postShape(post);
  let layout = cardLayout(post);
  if (isFull && shape === 'album') layout = { kind: 'grid' };
  const maxLines = isExpanded ? 0 : maxTextLines(shape);

  // The text is cut by its lines on the card, as iOS's TextNode: measured once laid out whole
  useLayoutEffect(() => {
    if (!maxLines) {
      setCut(false);
      return;
    }
    if (cut !== undefined || !textRef.current) return;
    const lines = measureLines(textRef.current, text);
    setCut((lines && textCut(text, maxLines, lines)) || false);
  }, [cut, maxLines, text]);
  const isCut = Boolean(cut) && !isExpanded;

  // MARK: gestures

  const isInteractive = (t: EventTarget | null) => (t as HTMLElement | null)?.closest?.(
    'a, button, video, [role="button"], .feed-spoiler:not(.feed-spoiler-shown)',
  );
  const cancelPress = () => {
    clearTimeout(gestureRef.current.timer);
    gestureRef.current.timer = undefined;
  };
  const handlePointerDown = (e: React.PointerEvent) => {
    if (e.button > 0) return;
    gestureRef.current.x = e.clientX;
    gestureRef.current.y = e.clientY;
    cancelPress();
    gestureRef.current.timer = window.setTimeout(() => {
      gestureRef.current.timer = undefined;
      gestureRef.current.pressed = true;
      onMenu(post, ref.current?.querySelector<HTMLElement>('.message-content') || undefined);
    }, LONG_PRESS_MS);
  };
  const handlePointerMove = (e: React.PointerEvent) => {
    if (
      gestureRef.current.timer
      && Math.hypot(e.clientX - gestureRef.current.x, e.clientY - gestureRef.current.y) > 8
    ) cancelPress();
  };
  const handlePointerUp = (e: React.PointerEvent) => {
    const wasShortTap = gestureRef.current.timer !== undefined;
    cancelPress();
    if (gestureRef.current.pressed) {
      gestureRef.current.pressed = false;
      return;
    }
    if (!wasShortTap || isInteractive(e.target)) return;
    const now = Date.now();
    clearTimeout(gestureRef.current.tapTimer);
    if (now - gestureRef.current.lastTap < DOUBLE_TAP_MS) {
      gestureRef.current.lastTap = 0;
      setBurstKey((k) => k + 1);
      like(true);
      return;
    }
    gestureRef.current.lastTap = now;
    // A single tap waits for the double tap to fail, as iOS's: on a cut text it opens the rest in place, elsewhere
    // it opens the post
    const onText = Boolean((e.target as HTMLElement | null)?.closest?.('.feed-text'));
    gestureRef.current.tapTimer = window.setTimeout(() => {
      gestureRef.current.lastTap = 0;
      if (onText && isCut) {
        setIsExpanded(true);
        onExpand(post);
      } else if (!isFull) {
        onOpenPost?.(post);
      }
    }, DOUBLE_TAP_MS);
  };
  const handleContextMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    cancelPress();
    onMenu(post, ref.current?.querySelector<HTMLElement>('.message-content') || undefined);
  };

  // MARK: parts

  function renderHeader() {
    const person = isPersonPost(post);
    return (
      <div
        className="feed-post-header"
        role="button"
        tabIndex={0}
        aria-label={person ? `Профиль ${post.author.name}` : `Открыть ${post.author.name}`}
        onClick={() => onOpenChannel(post)}
      >
        <div className="feed-post-avatar">
          <FeedAvatar author={author} size={36} />
          {native && nativeInfo?.canJoin && !isJoinRequested && (
            // As iOS 100031 (header A): a «+» on the avatar's corner, only for a channel the reader is not in;
            // a tap joins it in Telegram. Never for people's posts or one's own.
            <button
              type="button"
              className="feed-follow"
              aria-label={`Подписаться на ${post.author.name}`}
              onClick={(e) => {
                e.stopPropagation();
                setIsJoinRequested(true);
                void native.join(post);
              }}
            />
          )}
        </div>
        <div className="feed-post-who">
          <div className={buildClassName('message-title', `peer-color-${nameKey}`)} style={nameStyle}>
            <span className="sender-title feed-name">{post.author.name}</span>
            {post.author.verified && <VerifiedIcon />}
          </div>
          {/* The quiet line, as iOS: «Переслано из …» for a forwarded post; else the topic; else the @username;
              nothing for a channel without one */}
          {forwarded && <div className="feed-handle feed-forward">{forwarded}</div>}
          {!forwarded && topic && <div className="feed-handle feed-topic">{topic}</div>}
          {!forwarded && !topic && authorLine(post) && <div className="feed-handle">{authorLine(post)}</div>}
        </div>
      </div>
    );
  }

  /** A picture beside the text, top right (iOS's thumbnail and compact video: the text wraps around it). */
  function renderBeside() {
    if (!media) return undefined;
    if (layout.kind === 'thumbnail' && 'photo' in media) {
      const img = media.photo._0;
      return (
        <div className="feed-beside" style={`--feed-beside-w: ${layout.size}px; --feed-beside-h: ${layout.size}px`}>
          <Picture image={img} ratio={1} onClick={() => onOpenMedia(post, [img], 0)} />
        </div>
      );
    }
    if (layout.kind === 'videoCompact' && 'video' in media) {
      const v = media.video._0;
      return (
        <div
          className="feed-beside feed-beside-video"
          style={`--feed-beside-w: ${layout.width}px; --feed-beside-h: ${layout.height}px`}
        >
          <Picture image={v.poster} ratio={layout.width / layout.height} onClick={() => onOpenMedia(post, [], -1)} />
          <i className="feed-play-compact" aria-hidden />
        </div>
      );
    }
    return undefined;
  }

  /** An album as iOS's strip: up to four square tiles in the text column, «+N» on the last. */
  function renderStrip() {
    if (!media || !('album' in media)) return undefined;
    const list = media.album._0;
    const shown = list.slice(0, 4);
    return (
      <div className="feed-strip">
        {shown.map((img, i) => (
          <div className="feed-strip-tile">
            <Picture image={img} ratio={1} onClick={() => onOpenMedia(post, list, i)} />
            {i === shown.length - 1 && list.length > shown.length && (
              <span className="feed-album-more feed-strip-more">
                +
                {list.length - shown.length}
              </span>
            )}
          </div>
        ))}
      </div>
    );
  }

  function renderVisualMedia() {
    if (!media) return undefined;
    if (layout.kind === 'thumbnail' || layout.kind === 'videoCompact' || layout.kind === 'strip') return undefined;
    if ('photo' in media) {
      const img = media.photo._0;
      return <Picture image={img} onClick={() => onOpenMedia(post, [img], 0)} />;
    }
    if ('album' in media) {
      const list = media.album._0;
      const shown = list.slice(0, 5);
      const isWideFirst = shown.length % 2 === 1;
      return (
        <div className="Album feed-album">
          {shown.map((img, i) => {
            const isWide = isWideFirst && i === 0;
            const isLast = i === shown.length - 1 && list.length > shown.length;
            return (
              <div className={buildClassName('feed-album-item', isWide && 'feed-album-wide')}>
                <Picture image={img} ratio={isWide ? 2 : 1} onClick={() => onOpenMedia(post, list, i)} />
                {isLast && (
                  <span className="feed-album-more">
                    +
                    {list.length - shown.length}
                  </span>
                )}
              </div>
            );
          })}
        </div>
      );
    }
    if ('video' in media) {
      const v = media.video._0;
      if (isVideoPlaying) {
        return (
          <div className="media-inner feed-video">
            <video
              src={v.url}
              poster={v.poster.url}
              controls
              autoPlay
              playsInline
              preload="metadata"
              className="full-media"
            />
          </div>
        );
      }
      return (
        <div className="feed-video-poster">
          <Picture
            image={v.poster}
            onClick={() => {
              setIsVideoPlaying(true);
              onOpenMedia(post, [], -1);
            }}
          />
          <i className={buildClassName('icon icon-play', mediaStyles.controlButton, mediaStyles.playButton)} />
          <span className="message-media-duration feed-duration">{formatDuration(v.duration)}</span>
        </div>
      );
    }
    return undefined;
  }

  function renderInlineMedia() {
    if (!media) return undefined;
    if ('link' in media) {
      const l = media.link._0;
      // iOS's link preview: the inline block in the channel's colour, site and title 14 semibold, the text 14 in
      // three lines at most, a 54-point picture top right (a looker's large one under the text)
      const isWide = layout.kind === 'linkWide';
      return (
        <div
          className={buildClassName(
            'feed-link', `peer-color-${nameKey}`, Boolean(l.image) && !isWide && 'feed-link-inline',
          )}
          style={nameStyle}
          role="button"
          tabIndex={0}
          onClick={() => window.open(l.url, '_blank', 'noopener')}
        >
          {l.image && !isWide && <Picture image={l.image} ratio={1} className="feed-link-thumb" />}
          {l.site && <div className="feed-link-site">{l.site}</div>}
          {l.title && <div className="feed-link-title">{l.title}</div>}
          {l.description && <div className="feed-link-text">{l.description}</div>}
          {l.image && isWide && <Picture image={l.image} className="feed-link-image" />}
        </div>
      );
    }
    if ('poll' in media) {
      const p = media.poll._0;
      const total = p.votes.reduce((a, b) => a + b, 0) || 1;
      return (
        <div className="feed-poll">
          <div className="feed-poll-question">{p.question}</div>
          <div className="feed-poll-kind">{p.multiple ? 'Опрос, несколько ответов' : 'Опрос'}</div>
          {p.options.map((o, i) => {
            const pct = Math.round(((p.votes[i] || 0) * 100) / total);
            return (
              <div className="feed-poll-option">
                <div className="feed-poll-row">
                  <span className="feed-poll-pct">
                    {pct}
                    %
                  </span>
                  <span>{o}</span>
                </div>
                <span className="feed-poll-bar" style={`width: calc((100% - 2.5rem) * ${pct / 100})`} />
              </div>
            );
          })}
          <div className="feed-poll-total">
            {formatCount(p.voters)}
            {' '}
            {plural(p.voters, 'голос', 'голоса', 'голосов')}
          </div>
        </div>
      );
    }
    return undefined;
  }

  function renderText() {
    if (!text.trim()) return undefined;
    if (!isCut || !cut) return renderEntities(text, entities);
    const head = text.slice(0, cut.at).trimEnd();
    return (
      <>
        {renderEntities(head, cutEntities(entities, head.length))}
        {cut.ellipsis ? '… ' : ' '}
        <span
          className="text-entity-link feed-read-more"
          role="button"
          tabIndex={0}
          onClick={(e) => {
            e.stopPropagation();
            setIsExpanded(true);
            onExpand(post);
          }}
        >
          {MORE}
        </span>
      </>
    );
  }

  function renderMeta() {
    return (
      <span className="MessageMeta" dir="ltr">
        {Boolean(nativeInfo?.views ?? post.stats.views) && (
          <>
            <i className="feed-eye" aria-hidden />
            <span className="message-views">{formatCount(nativeInfo?.views ?? post.stats.views)}</span>
          </>
        )}
        {/* As Telegram's message meta: «изменено 17:24», the time the publication's */}
        <span className="message-time">
          {isEdited(post, nativeInfo) && 'изменено '}
          {formatTime(post.published_at)}
        </span>
      </span>
    );
  }

  // The reaction capsules as Telegram shows them: none yet (or none allowed), no chip
  const pills = nativeInfo
    ? nativeInfo.reactions.map((r) => ({ ...r, isLike: false }))
    : reactionPills(post.reaction_counts, { likes: post.stats.likes, liked: post.liked });

  function renderReactions() {
    if (nativeInfo) {
      return (
        // The double tap and the menu still react
        <FeedReactions
          pills={pills}
          onLike={() => like()}
          onReact={(pill) => react(pill.emoji, pill.chosen)}
        >
          {renderMeta()}
        </FeedReactions>
      );
    }
    return (
      <FeedReactions pills={pills} onLike={() => onLike(post)}>
        {renderMeta()}
      </FeedReactions>
    );
  }

  function renderCommentButton() {
    const n = post.stats.comments || 0;
    // No comments, no row (as a channel post with an empty thread in the feed); a person's or the
    // editorial post always takes comments in Телёнок: «Комментировать», as Telegram's empty discussion
    if (noComments || (!n && !post.app_thread)) return undefined;
    const faces = (post.top_commenters || []).slice(0, 3);
    return (
      <div
        className="CommentButton"
        role="button"
        tabIndex={0}
        onClick={(e) => {
          e.stopPropagation();
          onOpenComments(post);
        }}
      >
        {!faces.length && <i className="feed-comments-icon" aria-hidden />}
        {Boolean(faces.length) && (
          <div className="recent-repliers">
            {faces.map((f) => <FeedAvatar author={f} size={30} />)}
          </div>
        )}
        {/* Telegram's «Прокомментировать» (Conversation.MessageLeaveComment) under a post with no comments yet */}
        <div className="label" dir="auto">{n ? commentsLabel(n) : 'Прокомментировать'}</div>
        <div className="CommentButton_right">
          <i className="icon icon-next CommentButton_icon-open" />
        </div>
      </div>
    );
  }

  const visual = renderVisualMedia();
  const inline = renderInlineMedia();
  const beside = renderBeside();
  const strip = layout.kind === 'strip' ? renderStrip() : undefined;
  const textNodes = renderText();
  const hasText = Boolean(textNodes) || Boolean(inline) || Boolean(beside);
  // No reactions: the views and the time end the text's last line, as Telegram's message meta (iOS 100032), when the
  // text is the last thing on the card; after a strip, a link or a poll they take their own line
  const metaInText = Boolean(textNodes || beside) && !inline && !strip && !pills.length;
  const commentButton = renderCommentButton();

  return (
    <div
      ref={ref}
      className={buildClassName(
        'Message message-list-item first-in-group last-in-group allow-selection feed-post',
        Boolean(post.stats.views) && 'has-views',
      )}
      data-post-id={post.id}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={cancelPress}
      onPointerLeave={cancelPress}
      onContextMenu={handleContextMenu}
    >
      <div className="message-content-wrapper can-select-text">
        <div
          className={buildClassName(
            'message-content', `peer-color-${nameKey}`,
            hasText ? 'text' : 'no-text', visual && 'media', 'has-shadow', 'has-solid-background',
            commentButton && 'has-comments', 'has-footer', 'feed-bubble',
          )}
          dir="auto"
        >
          <div className="content-inner">
            {renderHeader()}
            {visual && <div className="feed-media">{visual}</div>}
            {hasText && (
              <div
                ref={textRef}
                className={buildClassName(
                  'text-content clearfix feed-text', metaInText && 'feed-text-meta', beside && 'feed-text-beside',
                )}
                dir="auto"
              >
                {beside}
                {textNodes}
                {inline}
                {metaInText && renderMeta()}
              </div>
            )}
            {strip}
            {!metaInText && <div className="feed-footer">{renderReactions()}</div>}
          </div>
          {commentButton}
          {Boolean(burstKey) && <span key={burstKey} className="feed-burst" aria-hidden>❤️</span>}
        </div>
      </div>
      {buttons?.length ? (
        <FeedButtons
          rows={buttons}
          busy={busyButton}
          onClick={(button) => {
            if (!onButton || busyButton) return;
            const result = onButton(post, button);
            if (!result) return;
            setBusyButton(button);
            void result.finally(() => setBusyButton(undefined));
          }}
        />
      ) : undefined}
    </div>
  );
};

export default memo(FeedPost);
