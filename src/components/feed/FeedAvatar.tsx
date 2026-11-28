import { memo, useState } from '../../lib/teact/teact';

import type { CommentAuthor, FeedAuthor } from './types';

import buildClassName from '../../util/buildClassName';
import { avatarColors, colorIndex, initials } from './helpers';

import '../common/Avatar.scss';

type OwnProps = {
  author: FeedAuthor | CommentAuthor;
  size: number;
  className?: string;
  onClick?: (e: React.MouseEvent) => void;
};

/**
 * As Telegram draws a peer without a photo: the first letters of a person's first and last names, a single letter
 * for a channel or a group.
 */
function letters(author: FeedAuthor | CommentAuthor) {
  const isChat = 'kind' in author ? author.kind === 'channel' : author.account !== 'user';
  const full = author.initials || initials(author.name);
  return isChat ? [...full].slice(0, 1).join('') : full;
}

/** Web A's Avatar markup (`.Avatar > .inner`) for a feed author: the photo, or initials on the peer colour. */
const FeedAvatar = ({
  author, size, className, onClick,
}: OwnProps) => {
  const [isBroken, setIsBroken] = useState(false);
  const [top, bottom] = avatarColors(author.hue);
  const photo = author.avatar_url && !isBroken ? author.avatar_url : undefined;

  return (
    <div
      className={buildClassName(
        'Avatar',
        'feed-avatar',
        `peer-color-${colorIndex(author.hue)}`,
        !photo && 'no-photo',
        className,
      )}
      style={`--_size: ${size}px; --color-user: ${bottom}; --feed-avatar-top: ${top}`}
      onClick={onClick}
      aria-hidden
    >
      <div className="inner">
        {photo ? (
          <img
            src={photo}
            className="avatar-media"
            alt=""
            loading="lazy"
            decoding="async"
            draggable={false}
            onError={() => setIsBroken(true)}
          />
        ) : (
          <span className="letters">{letters(author)}</span>
        )}
      </div>
    </div>
  );
};

export default memo(FeedAvatar);
