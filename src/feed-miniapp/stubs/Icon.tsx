// Web A's Icon without the premium badge (which reads the global store): the same `<i class="icon icon-…">`.
import type { ElementRef } from '../../lib/teact/teact';

import type { IconName } from '../../types/icons';

import buildClassName from '../../util/buildClassName';

type OwnProps = {
  name: IconName;
  className?: string;
  style?: string;
  role?: string;
  ariaLabel?: string;
  character?: string;
  hasPremiumBadge?: boolean;
  ref?: ElementRef<HTMLElement>;
  onClick?: (e: React.MouseEvent<HTMLDivElement>) => void;
};

const Icon = ({
  name, ref, className, style, role, ariaLabel, character, onClick,
}: OwnProps) => (
  <i
    ref={ref}
    className={buildClassName(`icon icon-${name}`, className)}
    style={style}
    aria-hidden={!ariaLabel}
    aria-label={ariaLabel}
    data-char={character}
    role={role}
    onClick={onClick}
  />
);

export default Icon;
