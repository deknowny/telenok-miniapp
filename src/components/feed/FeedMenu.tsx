// The feed's long-press menus as Telegram iOS draws them (ContextController): the screen goes dark and blurred, the
// pressed card or bubble lifts where it is (up as far as the menu needs), a post's ❤ in a capsule over it, the actions
// under it — a 30-point rounded panel in the menu's colour, 42-point rows with the 24-point icon on the left and the
// 17-point title, hairline groups. «Пожаловаться» and «Назад» swap the rows in place, as iOS's pushItems.

import { memo, useEffect, useLayoutEffect, useRef, useState } from '../../lib/teact/teact';

import type { IosMenuIcon } from './iosIcons';

import buildClassName from '../../util/buildClassName';
import { IOS_MENU_ICONS } from './iosIcons';

export type FeedMenuRow = {
  text: string;
  icon: IosMenuIcon;
  isDestructive?: boolean;
  /** Rows to show instead, in the same panel (a submenu); otherwise the menu closes and `onClick` runs. */
  submenu?: () => FeedMenuRow[];
  onClick?: () => void;
} | 'separator';

type OwnProps = {
  rows: FeedMenuRow[];
  /** The card or the bubble the menu belongs to. */
  source: HTMLElement;
  kind: 'post' | 'comment';
  /** A post's like over the lifted card; chosen when the reader likes it already. */
  reaction?: { isChosen: boolean; onClick: () => void };
  onClose: () => void;
};

/** Between the source's bottom and the panel (iOS: 7 under a card, 8 under a bubble). */
const GAP = { post: 7, comment: 8 };
const EDGE = 8;
/** The reaction capsule's height and its gap over the card. */
const REACTION = 52;
const REACTION_GAP = 8;
/** A long card keeps at least this much of its top over the menu, as Telegram cuts a long message. */
const MIN_LIFT = 120;

type Layout = { left: number; top: number; liftTop: number; liftHeight: number; isCut: boolean };

function Icon({ name }: { name: IosMenuIcon }) {
  const icon = IOS_MENU_ICONS[name];
  return (
    <svg className="feed-menu-icon" viewBox="0 0 24 24" width="24" height="24" aria-hidden>
      <path d={icon.d} fill="currentColor" fill-rule={icon.evenOdd ? 'evenodd' : undefined} />
    </svg>
  );
}

const FeedMenu = ({
  rows: initialRows, source, kind, reaction, onClose,
}: OwnProps) => {
  const panelRef = useRef<HTMLDivElement>();
  const liftRef = useRef<HTMLDivElement>();
  const [rows, setRows] = useState(initialRows);
  const [isShown, setIsShown] = useState(false);
  const [layout, setLayout] = useState<Layout | undefined>();
  // A post lifts its whole card (the bubble with its comments row), a comment its bubble
  const lifted = (kind === 'post' && source.closest<HTMLElement>('.feed-post')) || source;
  const rect = lifted.getBoundingClientRect();

  // The card or the bubble, lifted where it is
  useLayoutEffect(() => {
    if (!liftRef.current) return;
    const copy = lifted.cloneNode(true) as HTMLElement;
    copy.classList.add('feed-menu-lifted');
    copy.removeAttribute('data-post-id');
    // A bubble's styles hang on its ancestors (`.feed-comments .Message .message-content …`): the copy keeps their
    // classes up to the feed's root, as boxes that draw nothing, so it looks as it does in place
    let outer: HTMLElement = copy;
    for (let el = lifted.parentElement; el && !el.classList.contains('TelenokFeed'); el = el.parentElement) {
      const ghost = document.createElement(el.tagName);
      ghost.className = el.className;
      ghost.style.display = 'contents';
      ghost.appendChild(outer);
      outer = ghost;
    }
    liftRef.current.replaceChildren(outer);
  }, [lifted]);

  useLayoutEffect(() => {
    const panel = panelRef.current;
    if (!panel) return;
    // Its own size, not the scaled one of the opening animation
    const width = panel.offsetWidth;
    const height = panel.offsetHeight;
    const view = { w: window.innerWidth, h: window.innerHeight };
    const gap = GAP[kind];
    const header = kind === 'post' ? document.querySelector('.TelenokFeed .feed-header') : undefined;
    const topLimit = EDGE + (header ? Math.max(0, header.getBoundingClientRect().bottom) : 0);
    const bottomLimit = view.h - EDGE;
    const reactionH = reaction ? REACTION + REACTION_GAP : 0;
    // Taller than the room left over the menu: the card shows its top part
    const room = bottomLimit - topLimit - reactionH - gap - height;
    const liftHeight = Math.min(rect.height, Math.max(MIN_LIFT, room));
    let liftTop = rect.top;
    if (liftTop + liftHeight + gap + height > bottomLimit) liftTop = bottomLimit - height - gap - liftHeight;
    if (liftTop - reactionH < topLimit) liftTop = topLimit + reactionH;
    // From the source's left edge, as iOS's
    let left = rect.left;
    left = Math.max(EDGE, Math.min(view.w - EDGE - width, left));
    setLayout({
      left, top: liftTop + liftHeight + gap, liftTop, liftHeight, isCut: liftHeight < rect.height,
    });
    // eslint-disable-next-line react-hooks-static-deps/exhaustive-deps
  }, [rows, kind]);

  useEffect(() => {
    const frame = requestAnimationFrame(() => setIsShown(true));
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  const origin = layout ? `${Math.min(rect.width, 80)}px 0` : 'top';
  const liftTop = layout ? layout.liftTop : rect.top;

  return (
    <div
      className={buildClassName('feed-ios-menu', `feed-ios-menu-${kind}`, isShown && 'feed-ios-menu-shown')}
      onClick={onClose}
      onContextMenu={(e) => e.preventDefault()}
    >
      <div className="feed-ios-menu-backdrop" />
      <div
        ref={liftRef}
        className={buildClassName('feed-ios-menu-lift', layout?.isCut && 'feed-ios-menu-lift-cut')}
        style={`left: ${rect.left}px; top: ${liftTop}px; width: ${rect.width}px; `
          + `height: ${layout ? layout.liftHeight : rect.height}px`}
      />
      {reaction && (
        <div
          className="feed-ios-menu-reactions"
          style={`left: ${Math.max(EDGE, rect.left)}px; top: ${liftTop - REACTION - REACTION_GAP}px`}
          onClick={(e) => e.stopPropagation()}
        >
          <div
            className={buildClassName('feed-ios-menu-reaction', reaction.isChosen && 'feed-ios-menu-reaction-chosen')}
            role="button"
            tabIndex={0}
            aria-label="Нравится"
            onClick={() => {
              onClose();
              reaction.onClick();
            }}
          >
            ❤️
          </div>
        </div>
      )}
      <div
        ref={panelRef}
        className="feed-ios-menu-panel"
        role="menu"
        style={layout
          ? `left: ${layout.left}px; top: ${layout.top}px; transform-origin: ${origin}`
          : 'left: 0; top: 0; visibility: hidden'}
        onClick={(e) => e.stopPropagation()}
      >
        {rows.map((row) => (row === 'separator' ? <div className="feed-ios-menu-separator" /> : (
          <div
            className={buildClassName('feed-ios-menu-row', row.isDestructive && 'feed-ios-menu-destructive')}
            role="menuitem"
            tabIndex={0}
            onClick={() => {
              if (row.submenu) {
                setRows(row.submenu());
                return;
              }
              onClose();
              row.onClick?.();
            }}
          >
            <Icon name={row.icon} />
            <span className="feed-ios-menu-text">{row.text}</span>
          </div>
        )))}
      </div>
    </div>
  );
};

export default memo(FeedMenu);
