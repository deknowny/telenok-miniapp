// A post's comments as the iOS feed draws its thread (TelenokFeedThreadScreen): a tree of Telegram's own
// bubbles. Each comment is a bubble with the sender's 34-point avatar level with its bottom, an answer one
// 30-point step to the right of what it answers, and the branch lines (2 points, the secondary text at 35 %)
// running down from a comment's avatar and turning into each answer's avatar. No reply header: the tree says whom
// an answer answers. Below the fourth level a branch goes on behind «Продолжить ветку»; spam is folded behind
// one line. A person's or the editorial post has Телёнок's own thread (`thread: telenok`): a signed-in
// reader writes at the bottom, as in Telegram's comments; a tap on a comment answers it, deletes one's own
// or reports someone else's; a guest only reads.

import { memo, useEffect, useRef, useState } from '../../lib/teact/teact';

import type { ReportReason } from './api';
import type { FeedMenuRow } from './FeedMenu';
import type { CommentThread } from './helpers';
import type { FeedPost, ScoredComment } from './types';

import buildClassName from '../../util/buildClassName';
import {
  addComment, fetchComments, removeComment, reportComment, signal,
} from './api';
import {
  commenterName, commentFace, commentsLabel, commentsLink, formatTime, peerColorKey, plural, reactionPills,
  REPORT_REASONS, threads,
} from './helpers';
import { getReaderPhoto, openMessengerLink } from './host';
import renderEntities from './renderEntities';

import Spinner from '../ui/Spinner';
import FeedAvatar from './FeedAvatar';
import FeedMenu from './FeedMenu';
import FeedReactions from './FeedReactions';

type OwnProps = {
  post: FeedPost;
  onTitle: (title: string) => void;
  onToast?: (text: string) => void;
};

/** The deepest level drawn; deeper answers go on behind «Продолжить ветку». */
const MAX_DEPTH = 3;
const LONG_PRESS_MS = 480;

/** Telegram's read checks after an outgoing message's time (✓✓), 15 × 10. */
function ReadChecks() {
  return (
    <svg className="feed-comment-checks" viewBox="0 0 15 10" width="15" height="10" aria-hidden>
      <path d="M1 5.4l2.6 2.7L9.4 1.6M6.2 7.4l.8.7 5.8-6.5" fill="none" stroke="currentColor" stroke-width="1.15" stroke-linecap="round" stroke-linejoin="round" />
    </svg>
  );
}

type TreeRow = {
  /** A comment, or the «Продолжить ветку» pill of a branch cut at MAX_DEPTH. */
  comment?: ScoredComment;
  more?: { parent: number; count: number };
  depth: number;
  /** guides[level]: the line of that level runs on past this row (more answers below at that level). */
  guides: boolean[];
  hasChildren: boolean;
};

/** The tree of one top-level comment as rows, depth first, the answers of each comment oldest first. */
function treeRows(thread: CommentThread, openDeep: Set<number>): TreeRow[] {
  const all = [thread.comment, ...thread.replies];
  const ids = new Set(all.map((c) => c.message_id));
  const children = new Map<number, ScoredComment[]>();
  thread.replies.forEach((c) => {
    const parent = c.reply_to ?? undefined;
    const to = parent !== undefined && ids.has(parent) ? parent : thread.comment.message_id;
    if (!children.has(to)) children.set(to, []);
    children.get(to)!.push(c);
  });
  children.forEach((list) => list.sort((x, y) => x.message_id - y.message_id));
  const count = (id: number): number => (children.get(id) || []).reduce((n, c) => n + 1 + count(c.message_id), 0);

  const rows: TreeRow[] = [];
  const walk = (c: ScoredComment, depth: number, guides: boolean[], isDeepOpen: boolean) => {
    const kids = children.get(c.message_id) || [];
    const cut = depth >= MAX_DEPTH && !isDeepOpen && !openDeep.has(c.message_id);
    rows.push({
      comment: c, depth, guides, hasChildren: kids.length > 0,
    });
    if (!kids.length) return;
    if (cut) {
      rows.push({
        more: { parent: c.message_id, count: count(c.message_id) },
        depth: depth + 1,
        guides: [...guides, false],
        hasChildren: false,
      });
      return;
    }
    kids.forEach((k, i) => {
      const nextDepth = Math.min(depth + 1, MAX_DEPTH + 1);
      const nextGuides = nextDepth > depth ? [...guides, i < kids.length - 1] : guides;
      walk(k, nextDepth, nextGuides, isDeepOpen || openDeep.has(c.message_id));
    });
  };
  walk(thread.comment, 0, [], false);
  return rows;
}

const FeedComments = ({ post, onTitle, onToast }: OwnProps) => {
  const ref = useRef<HTMLDivElement>();
  const inputRef = useRef<HTMLTextAreaElement>();
  const [comments, setComments] = useState<ScoredComment[] | undefined>();
  const [isOwnThread, setIsOwnThread] = useState(Boolean(post.app_thread));
  const [canComment, setCanComment] = useState(false);
  const [canHide, setCanHide] = useState(false);
  const [draft, setDraft] = useState('');
  const [replyTo, setReplyTo] = useState<ScoredComment | undefined>();
  const [menu, setMenu] = useState<{ comment: ScoredComment; source: HTMLElement } | undefined>();
  const pressRef = useRef<{ timer?: number; x: number; y: number }>({ x: 0, y: 0 });
  const [isSending, setIsSending] = useState(false);
  const [isFailed, setIsFailed] = useState(false);
  const [openDeep, setOpenDeep] = useState<Set<number>>(() => new Set());
  const [isFoldedShown, setIsFoldedShown] = useState(false);

  useEffect(() => {
    let isCancelled = false;
    fetchComments(post).then((page) => {
      if (isCancelled) return;
      const list = (page.comments || []).filter((c) => (c.text || '').trim());
      setComments(list);
      setIsOwnThread(page.thread === 'telenok' || Boolean(post.app_thread));
      setCanComment(Boolean(page.can_comment));
      setCanHide(Boolean(page.can_hide));
      if (list.length) onTitle(commentsLabel(list.length));
    }).catch(() => !isCancelled && setIsFailed(true));
    return () => {
      isCancelled = true;
    };
  }, [post, onTitle]);

  const firstComment = (comments || []).reduce(
    (min, c) => (c.message_id > 0 && c.message_id < min ? c.message_id : min),
    Infinity,
  );

  /** The branch lines of a row: the ancestors' lines past it, the parent's line turning into it, its own line. */
  function renderLines(row: TreeRow) {
    const lines = [];
    for (let level = 0; level < row.depth; level++) {
      const style = `--feed-level: ${level}`;
      if (level === row.depth - 1) {
        lines.push(<i className="feed-tree-turn" style={style} />);
        if (row.guides[level]) lines.push(<i className="feed-tree-line" style={style} />);
      } else if (row.guides[level]) {
        lines.push(<i className="feed-tree-line" style={style} />);
      }
    }
    if (row.hasChildren) lines.push(<i className="feed-tree-own" style={`--feed-level: ${row.depth}`} />);
    return lines;
  }

  /** A long press on a comment, as iOS's: the bubble lifts over the blurred thread with its menu under it. */
  function pressHandlers(c: ScoredComment) {
    const cancel = () => {
      clearTimeout(pressRef.current.timer);
      pressRef.current.timer = undefined;
    };
    const open = (e: { currentTarget: EventTarget }) => {
      const bubble = (e.currentTarget as HTMLElement).querySelector<HTMLElement>('.message-content');
      if (bubble) setMenu({ comment: c, source: bubble });
    };
    return {
      onPointerDown: (e: React.PointerEvent) => {
        if (e.button > 0) return;
        cancel();
        pressRef.current.x = e.clientX;
        pressRef.current.y = e.clientY;
        const target = { currentTarget: e.currentTarget };
        pressRef.current.timer = window.setTimeout(() => {
          pressRef.current.timer = undefined;
          open(target);
        }, LONG_PRESS_MS);
      },
      onPointerMove: (e: React.PointerEvent) => {
        if (Math.hypot(e.clientX - pressRef.current.x, e.clientY - pressRef.current.y) > 8) cancel();
      },
      onPointerUp: cancel,
      onPointerCancel: cancel,
      onPointerLeave: cancel,
      onContextMenu: (e: React.MouseEvent) => {
        e.preventDefault();
        cancel();
        open(e);
      },
    };
  }

  function renderComment(row: TreeRow) {
    const c = row.comment!;
    // The reader's own comment in Телёнок's thread is an outgoing message, as iOS draws it: on the right, no face
    // and no name, the read checks after its time
    const isOut = isOwnThread && Boolean(c.own);
    const face = isOut ? undefined : commentFace(c, post, getReaderPhoto());
    // The comment's likes are Telegram's ❤️ reaction on iOS (its synthetic message)
    const pills = c.reaction_counts && Object.keys(c.reaction_counts).length
      ? reactionPills(c.reaction_counts)
      : c.reactions ? [{
        emoji: '❤️', count: c.reactions, chosen: false, isLike: true,
      }] : [];
    const metaContent = (
      <>
        <span className="message-time">{formatTime(c.date)}</span>
        {isOut && <ReadChecks />}
      </>
    );
    const meta = <span className="MessageMeta" dir="ltr">{metaContent}</span>;
    // As Telegram's bubble: the time's room at the end of the text, so the bubble widens to keep it on the last
    // line (or the time takes a line of its own)
    const spacer = <span className="feed-meta-spacer" aria-hidden>{metaContent}</span>;
    return (
      <div
        className={buildClassName('feed-comment', c.folded && 'feed-comment-folded', isOut && 'feed-comment-out')}
        data-comment-id={c.message_id}
        style={`--feed-depth: ${row.depth}`}
        {...pressHandlers(c)}
      >
        {renderLines(row)}
        {isOut && row.depth > 0 && <i className="feed-out-reach" aria-hidden />}
        {isOut ? undefined : face ? <FeedAvatar author={face} size={34} /> : (
          <div className="Avatar feed-avatar no-photo feed-avatar-anon" style="--_size: 34px" aria-hidden>
            <div className="inner"><i className="icon icon-user" /></div>
          </div>
        )}
        <div className="Message message-list-item first-in-group last-in-group feed-comment-message">
          <div className="message-content-wrapper can-select-text">
            <div
              className={buildClassName(
                'message-content text has-solid-background has-appendix',
                face && `peer-color-${peerColorKey(face)}`,
              )}
            >
              <div className="content-inner">
                {!isOut && (
                  <div className="message-title">
                    <span className="sender-title">{commenterName(c, post)}</span>
                    {c.from_channel && <span className="admin-title">автор</span>}
                  </div>
                )}
                <div className="text-content clearfix with-meta feed-comment-text" dir="auto">
                  {renderEntities(c.text, c.entities)}
                  {spacer}
                  {!pills.length && meta}
                </div>
                {Boolean(pills.length) && <FeedReactions pills={pills}>{meta}</FeedReactions>}
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  /** The rows of a comment's menu, as iOS's: «Ответить», «Скопировать», then the thread's own actions. */
  function menuRows(c: ScoredComment): FeedMenuRow[] {
    const rows: FeedMenuRow[] = [];
    if (isOwnThread && canComment) {
      rows.push({
        text: 'Ответить',
        icon: 'reply',
        onClick: () => {
          setReplyTo(c);
          inputRef.current?.focus();
        },
      });
    }
    if (c.text) {
      rows.push({
        text: 'Скопировать',
        icon: 'copy',
        onClick: () => {
          void navigator.clipboard?.writeText(c.text).then(() => onToast?.('Текст скопирован'), () => undefined);
        },
      });
    }
    if (!isOwnThread || !canComment) return rows;
    const own: FeedMenuRow[] = [];
    if (c.own) {
      own.push({ text: 'Удалить', icon: 'delete', isDestructive: true, onClick: () => void remove(c) });
    } else {
      const main = () => menuRows(c);
      own.push({
        text: 'Пожаловаться',
        icon: 'report',
        submenu: () => [
          { text: 'Назад', icon: 'back', submenu: main },
          'separator',
          ...REPORT_REASONS.map((r): FeedMenuRow => ({
            text: r.text, icon: r.icon, onClick: () => void report(c, r.id),
          })),
        ],
      });
      if (canHide) own.push({ text: 'Скрыть', icon: 'delete', isDestructive: true, onClick: () => void remove(c) });
    }
    if (rows.length) rows.push('separator');
    return [...rows, ...own];
  }

  async function remove(c: ScoredComment) {
    if (!await removeComment(post, c.message_id)) {
      onToast?.('Не удалось удалить');
      return;
    }
    const left = (comments || []).filter((x) => x.message_id !== c.message_id);
    setComments(left);
    onTitle(left.length ? commentsLabel(left.length) : 'Комментарии');
    onToast?.(c.own ? 'Комментарий удалён' : 'Комментарий скрыт');
  }

  async function report(c: ScoredComment, reason: ReportReason = 'spam') {
    const outcome = await reportComment(post, c.message_id, reason);
    onToast?.(outcome === 'received' || outcome === 'already_reported' ? 'Жалоба отправлена'
      : outcome === 'too_many' ? 'Слишком много жалоб — попробуйте позже' : 'Не удалось отправить жалобу');
  }

  async function send() {
    const text = draft.trim();
    if (!text || isSending) return;
    setIsSending(true);
    const outcome = await addComment(post, text, replyTo?.message_id);
    setIsSending(false);
    if ('error' in outcome) {
      onToast?.(outcome.error);
      return;
    }
    const list = [...(comments || []), outcome.comment];
    setComments(list);
    onTitle(commentsLabel(list.length));
    setDraft('');
    setReplyTo(undefined);
    requestAnimationFrame(() => {
      const added = ref.current?.querySelector(`[data-comment-id="${outcome.comment.message_id}"]`);
      added?.scrollIntoView({ block: 'nearest' });
    });
  }

  /** Telegram's message input under the thread: a rounded field, the send arrow once there is text. */
  function renderComposer() {
    if (!isOwnThread || !canComment) return undefined;
    return (
      <div className="feed-composer">
        {replyTo && (
          <div className="feed-composer-reply">
            <i className="icon icon-reply" />
            <div className="feed-composer-reply-text">
              <div className="feed-composer-reply-name">{commenterName(replyTo, post)}</div>
              <div className="feed-composer-reply-quote">{replyTo.text}</div>
            </div>
            <button
              type="button"
              className="feed-composer-reply-close"
              aria-label="Отменить ответ"
              onClick={() => setReplyTo(undefined)}
            >
              <i className="icon icon-close" />
            </button>
          </div>
        )}
        <div className="feed-composer-row">
          <textarea
            ref={inputRef}
            className="feed-composer-input"
            rows={1}
            maxLength={4096}
            placeholder="Комментарий"
            value={draft}
            onInput={(e) => setDraft(e.currentTarget.value)}
          />
          {Boolean(draft.trim()) && (
            <button
              type="button"
              className="feed-composer-send"
              aria-label="Отправить"
              disabled={isSending}
              onClick={() => void send()}
            >
              <i className="icon icon-send" />
            </button>
          )}
        </div>
      </div>
    );
  }

  function renderMore(row: TreeRow) {
    const { parent, count } = row.more!;
    return (
      <div className="feed-comment feed-comment-more" style={`--feed-depth: ${row.depth}`}>
        {renderLines(row)}
        <button
          type="button"
          className="feed-chip feed-chip-link feed-continue"
          aria-label={`Ещё ${count} ${plural(count, 'ответ', 'ответа', 'ответов')}`}
          onClick={() => {
            signal('expand_comments', post);
            setOpenDeep(new Set([...openDeep, parent]));
          }}
        >
          Продолжить ветку
        </button>
      </div>
    );
  }

  function renderThread(t: CommentThread) {
    return (
      <div className="feed-thread">
        {treeRows(t, openDeep).map((row) => (row.comment ? renderComment(row) : renderMore(row)))}
      </div>
    );
  }

  if (isFailed) return <div className="feed-service">Не удалось загрузить комментарии</div>;
  if (!comments) return <div className="feed-loading"><Spinner color="gray" /></div>;
  if (!comments.length) {
    return (
      <div ref={ref} className="feed-comments">
        <div className="feed-service">Комментариев пока нет</div>
        {renderComposer()}
      </div>
    );
  }

  const all = threads(comments);
  const open = all.filter((t) => !t.comment.folded);
  const folded = all.filter((t) => t.comment.folded);
  // Телёнок's own thread is whole here: no Telegram discussion to open
  const allLink = isOwnThread
    ? undefined
    : commentsLink(post, Number.isFinite(firstComment) ? firstComment : undefined);

  return (
    <div ref={ref} className="feed-comments">
      {/* Telegram's discussion begins with its service line; Телёнок's own thread has none (iOS) */}
      {!isOwnThread && (
        <div className="feed-comments-head">
          <span className="feed-chip">Начало обсуждения</span>
          {allLink && (
            <button type="button" className="feed-chip feed-chip-link" onClick={() => openMessengerLink(allLink)}>
              Все комментарии
            </button>
          )}
        </div>
      )}
      {open.map((t) => renderThread(t))}
      {Boolean(folded.length) && !isFoldedShown && (
        <button type="button" className="feed-folded-toggle" onClick={() => setIsFoldedShown(true)}>
          Скрыто
          {' '}
          {folded.length}
          {' '}
          {plural(folded.length, 'комментарий', 'комментария', 'комментариев')}
          {' '}
          — похоже на спам
        </button>
      )}
      {isFoldedShown && folded.map((t) => renderThread(t))}
      {renderComposer()}
      {menu && (
        <FeedMenu
          key={menu.comment.message_id}
          kind="comment"
          source={menu.source}
          rows={menuRows(menu.comment)}
          onClose={() => setMenu(undefined)}
        />
      )}
    </div>
  );
};

export default memo(FeedComments);
