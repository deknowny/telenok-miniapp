// A post's inline buttons as Telegram iOS draws them under a channel post (ChatMessageActionButtonsNode): rows of
// their own under the card, the card's width, 42 high and 2 apart, the title in 16-point medium white, the corners
// small but the bottom ones of the last row the card's; a link button carries the ↗ in its top right corner.

import { memo } from '../../lib/teact/teact';

import type { PostButton } from './types';

import buildClassName from '../../util/buildClassName';

import './FeedButtons.scss';

type OwnProps = {
  rows: PostButton[][];
  /** The button being answered (a callback): its spinner. */
  busy?: PostButton;
  onClick: (button: PostButton) => void;
};

/** What Telegram puts in the corner: ↗ for an address (a link, a login link), an icon for some, nothing for a callback. */
function cornerOf(button: PostButton) {
  switch (button.kind) {
    case 'url':
    case 'login_url':
      return 'link';
    case 'web_app':
      return 'webapp';
    case 'switch_inline':
      return 'share-filled';
    case 'copy':
      return 'copy';
    default:
      return undefined;
  }
}

const LINK_ARROW = (
  <svg className="feed-button-corner" viewBox="0 0 12 12" aria-hidden>
    <path d="M3.2 8.8L8.8 3.2M4.6 3.2h4.2v4.2" fill="none" stroke="currentColor" stroke-width="1.33" stroke-linecap="round" stroke-linejoin="round" />
  </svg>
);

const FeedButtons = ({ rows, busy, onClick }: OwnProps) => {
  const shown = rows.filter((row) => row.length);
  if (!shown.length) return undefined;
  return (
    <div className="feed-buttons" style={`--feed-button-rows: ${shown.length}`}>
      {shown.map((row, r) => (
        <div className="feed-buttons-row" style={`--feed-button-row: ${r}`}>
          {row.map((button) => {
            const corner = cornerOf(button);
            return (
              <button
                type="button"
                className={buildClassName(
                  'feed-button',
                  button.kind === 'disabled' && 'feed-button-disabled',
                  busy === button && 'feed-button-busy',
                )}
                onClick={(e) => {
                  e.stopPropagation();
                  if (button.kind !== 'disabled') onClick(button);
                }}
              >
                <span className="feed-button-text">{button.text}</span>
                {corner === 'link' && LINK_ARROW}
                {corner && corner !== 'link' && <i className={`icon icon-${corner} feed-button-icon`} aria-hidden />}
                {busy === button && <span className="feed-button-spinner" aria-hidden />}
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
};

export default memo(FeedButtons);
