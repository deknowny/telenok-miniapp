// A feed post drawn as Web A draws a channel message: the bubble (`.Message > .message-content`), the
// sender line in the peer colour, media edge to edge, the text with entities, reactions with the
// views and time (`.Reactions` + `.MessageMeta`), and the «N комментариев» bar (`.CommentButton`)
// with the latest commenters' faces. Double tap likes, a long press (or right click) opens the menu.

import { memo, useEffect, useRef, useState } from '../../lib/teact/teact';

import type { NativeInfo, NativeSource } from './native';
import type { FeedImage, FeedPost as FeedPostType, PostButton } from './types';

import buildClassName from '../../util/buildClassName';
import {
  authorLine, cardAuthor, collapsePoint, collectibleAccent, commentsLabel, cutEntities, formatCount, formatDuration,
  formatTime, forwardLine, isEdited, isPersonPost, peerColorKey, peerHue, placeholderGradient, plural, postTopic,
  reactionPills, withoutTrailingTags,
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
  onOpenChannel: (post: FeedPostType) => void;
  onOpenMedia: (post: FeedPostType, images: FeedImage[], index: number) => void;
  onMenu: (post: FeedPostType) => void;
  onExpand: (post: FeedPostType) => void;
  /** A tap on one of the post's inline buttons; resolves when its answer came (the button's spinner till then). */
  onButton?: (post: FeedPostType, button: PostButton) => Promise<void> | void;
  onVisibility?: (post: FeedPostType, position: number, fraction: number) => void;
  /** Signed in to Telegram (the web client): the post's own reactions, views and «edited». */
  native?: NativeSource;
};

const LONG_PRESS_MS = 480;
const DOUBLE_TAP_MS = 320;

const STATUS_TEXT: Record<string, string> = {
  pending: 'Проверяем пост',
  review: 'Пост на проверке',
  hidden: 'Пост не прошёл проверку',
};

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
  onLike, onOpenComments, onOpenChannel, onOpenMedia, onMenu, onExpand, onVisibility, onButton, native,
}: OwnProps) => {
  const ref = useRef<HTMLDivElement>();
  const [isExpanded, setIsExpanded] = useState(Boolean(isFull));
  const [isVideoPlaying, setIsVideoPlaying] = useState(false);
  const [burstKey, setBurstKey] = useState(0);
  const gestureRef = useRef<{ timer?: number; x: number; y: number; lastTap: number; pressed?: boolean }>({
    x: 0, y: 0, lastTap: 0,
  });

  useEffect(() => {
    if (!onVisibility || !ref.current || post.own) return undefined;
    return observeVisibility(ref.current, (fraction) => onVisibility(post, position, fraction));
  }, [onVisibility, post, position]);

  const isLive = !post.status || post.status === 'visible';
  const [busyButton, setBusyButton] = useState<PostButton | undefined>();

  // A channel's post read with the reader's own Telegram session, as the iOS feed does
  const [nativeInfo, setNativeInfo] = useState<NativeInfo | undefined>();
  const [isJoinRequested, setIsJoinRequested] = useState(false);
  useEffect(() => {
    if (!native || !isLive || isPersonPost(post)) return undefined;
    let isCurrent = true;
    void native.load(post).then((info) => {
      if (isCurrent) setNativeInfo(info);
    });
    return () => {
      isCurrent = false;
    };
  }, [native, post, isLive]);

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
  const cut = isExpanded ? undefined : collapsePoint(text);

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
      onMenu(post);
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
    if (now - gestureRef.current.lastTap < DOUBLE_TAP_MS) {
      gestureRef.current.lastTap = 0;
      setBurstKey((k) => k + 1);
      like(true);
    } else {
      gestureRef.current.lastTap = now;
    }
  };
  const handleContextMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    cancelPress();
    onMenu(post);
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

  function renderVisualMedia() {
    if (!media) return undefined;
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
      return (
        <div className="WebPage peer-color-5 feed-webpage" onClick={() => window.open(l.url, '_blank', 'noopener')}>
          <div className="WebPage--content">
            <div className="WebPage-text">
              {l.site && <p className="site-name">{l.site}</p>}
              {l.title && <p className="site-title">{l.title}</p>}
              {l.description && <p className="site-description">{l.description}</p>}
            </div>
            {l.image && <Picture image={l.image} className="feed-webpage-image" />}
          </div>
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
    if (cut === undefined) return renderEntities(text, entities);
    const head = text.slice(0, cut).trimEnd().replace(/[.,;:!?…\s]+$/u, '');
    return (
      <>
        {renderEntities(head, cutEntities(entities, head.length))}
        {'… '}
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
          Подробнее
        </span>
      </>
    );
  }

  function renderMeta() {
    return (
      <span className="MessageMeta" dir="ltr">
        {isLive && Boolean(nativeInfo?.views ?? post.stats.views) && (
          <>
            <i className="icon icon-eye" />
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
    : isLive ? reactionPills(post.reaction_counts, { likes: post.stats.likes, liked: post.liked }) : [];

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
        {!faces.length && <i className="icon icon-comments feed-comments-icon" />}
        {Boolean(faces.length) && (
          <div className="recent-repliers">
            {faces.map((f) => <FeedAvatar author={f} size={30} />)}
          </div>
        )}
        <div className="label" dir="auto">{n ? commentsLabel(n) : 'Комментировать'}</div>
        <div className="CommentButton_right">
          <i className="icon icon-next CommentButton_icon-open" />
        </div>
      </div>
    );
  }

  const visual = renderVisualMedia();
  const inline = renderInlineMedia();
  const textNodes = renderText();
  const hasText = Boolean(textNodes) || Boolean(inline);
  // No reactions: the views and the time end the text's last line, as Telegram's message meta (iOS 100032)
  const metaInText = hasText && !pills.length;
  const commentButton = renderCommentButton();

  return (
    <div
      ref={ref}
      className={buildClassName(
        'Message message-list-item first-in-group last-in-group allow-selection feed-post',
        Boolean(post.stats.views) && 'has-views',
        post.own && post.status && `feed-status-${post.status}`,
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
            {post.own && post.status && STATUS_TEXT[post.status] && (
              <div className={`feed-status feed-status-${post.status}`} role="status">
                {post.status === 'pending' && <span className="feed-status-dot" aria-hidden />}
                {post.moderation_note || STATUS_TEXT[post.status]}
              </div>
            )}
            {visual && <div className="feed-media">{visual}</div>}
            {hasText && (
              <div
                className={buildClassName('text-content clearfix feed-text', metaInText && 'feed-text-meta')}
                dir="auto"
              >
                {textNodes}
                {inline}
                {metaInText && renderMeta()}
              </div>
            )}
            {!metaInText && <div className="feed-footer">{renderReactions()}</div>}
          </div>
          {commentButton}
          {Boolean(burstKey) && <span key={burstKey} className="feed-burst" aria-hidden>❤️</span>}
        </div>
      </div>
      {isLive && buttons?.length ? (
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
