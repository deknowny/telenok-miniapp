// Reactions as Telegram iOS draws them under a channel post: capsules with the emoji and the count on
// a tint of the accent (light) or of the text (dark), the chosen one filled with the accent; the
// emoji jumps out when the reader sets it and the count rolls digit by digit. The views and time
// (`children`) sit on the last line, as in iOS.

import type { TeactNode } from '../../lib/teact/teact';
import { memo, useRef, useState } from '../../lib/teact/teact';

import type { ReactionPill } from './helpers';

import buildClassName from '../../util/buildClassName';
import { formatCount } from './helpers';

import './FeedReactions.scss';

type OwnProps = {
  pills: ReactionPill[];
  /** An outline heart when nobody reacted yet: one tap likes. */
  withEmptyLike?: boolean;
  onLike?: NoneToVoidFunction;
  /** Telegram's own reactions (signed in): every capsule toggles its reaction. */
  onReact?: (pill: ReactionPill) => void;
  children?: TeactNode;
};

const FeedReactions = ({
  pills, withEmptyLike, onLike, onReact, children,
}: OwnProps) => {
  return (
    <div className="Reactions feed-reactions">
      {pills.map((p) => (
        <ReactionCapsule
          key={p.emoji}
          pill={p}
          onClick={onReact ? () => onReact(p) : (p.isLike ? onLike : undefined)}
        />
      ))}
      {withEmptyLike && !pills.length && (
        <button
          type="button"
          className="feed-reaction feed-reaction-empty"
          aria-label="Нравится"
          onClick={(e) => {
            e.stopPropagation();
            onLike?.();
          }}
        >
          <i className="icon icon-heart-outline" />
        </button>
      )}
      {children}
    </div>
  );
};

function ReactionCapsule({ pill, onClick }: { pill: ReactionPill; onClick?: NoneToVoidFunction }) {
  const [popKey, setPopKey] = useState(0);
  const className = buildClassName(
    'feed-reaction', pill.chosen && 'feed-reaction-chosen', !onClick && 'feed-reaction-static',
  );
  const content = (
    <>
      <span className="feed-reaction-emoji" aria-hidden>
        <span key={popKey} className={buildClassName('feed-reaction-glyph', popKey > 0 && 'feed-reaction-pop')}>
          {pill.emoji}
        </span>
        {popKey > 0 && pill.chosen && <span key={`fly${popKey}`} className="feed-reaction-fly">{pill.emoji}</span>}
      </span>
      <RollingCount value={pill.count} />
    </>
  );
  if (!onClick) return <span className={className}>{content}</span>;
  return (
    <button
      type="button"
      className={className}
      aria-pressed={pill.chosen}
      aria-label={`${pill.emoji} ${pill.count}`}
      onClick={(e) => {
        e.stopPropagation();
        if (!pill.chosen) setPopKey((k) => k + 1); // iOS animates setting a reaction, not taking it back
        onClick();
      }}
    >
      {content}
    </button>
  );
}

/** The count; on a change the digits that differ roll up (more) or down (fewer), as in iOS. */
function RollingCount({ value }: { value: number }) {
  const stateRef = useRef<{ value: number; from: string; id: number; dir?: 'up' | 'down' }>({ value, from: '', id: 0 });
  const text = formatCount(value);
  const state = stateRef.current;
  if (state.value !== value) {
    state.from = formatCount(state.value);
    state.id += 1;
    state.dir = value > state.value ? 'up' : 'down';
    state.value = value;
  }
  const from = state.id ? state.from : text;
  // digits aligned from the right, as numbers grow on the left
  const pad = Math.max(text.length, from.length);
  const now = text.padStart(pad, ' ');
  const was = from.padStart(pad, ' ');

  return (
    <span className={buildClassName('feed-reaction-count', state.dir && `feed-roll-${state.dir}`)}>
      {[...now].map((ch, i) => {
        if (ch === ' ' && was[i] === ' ') return undefined;
        if (ch === was[i]) return <span key={`s${i}`} className="feed-digit">{ch}</span>;
        return (
          <span key={`r${i}-${state.id}`} className="feed-digit feed-digit-roll">
            {ch.trim() && <span className="feed-digit-in">{ch}</span>}
            {was[i].trim() && <span className="feed-digit-out" aria-hidden>{was[i]}</span>}
          </span>
        );
      })}
    </span>
  );
}

export default memo(FeedReactions);
