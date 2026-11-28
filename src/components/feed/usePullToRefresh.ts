// Pull to refresh for the feed list on touch screens (the Mini App: the messenger's own vertical
// swipe is off, `disableVerticalSwipes`). Pulling down at the very top moves the list and an arrow
// indicator; past the threshold the arrow turns and a release refreshes, the indicator stays as a
// spinner until the new page is in. Styles are written directly: no render per touch move.

import { useEffect, useRef } from '../../lib/teact/teact';

const THRESHOLD = 64;
const MAX_PULL = 110;
const RESISTANCE = 0.5;
const HOLD = 52;

type Options = {
  scrollRef: { current?: HTMLElement };
  indicatorRef: { current?: HTMLElement };
  isEnabled: boolean;
  /** The list element changes with it (a tab switch remounts the list). */
  resetKey?: unknown;
  onRefresh: () => Promise<void>;
};

export default function usePullToRefresh({
  scrollRef, indicatorRef, isEnabled, resetKey, onRefresh,
}: Options) {
  const onRefreshRef = useRef(onRefresh);
  onRefreshRef.current = onRefresh;

  useEffect(() => {
    const scroller = scrollRef.current;
    const indicator = indicatorRef.current;
    if (!isEnabled || !scroller || !indicator) return undefined;
    const list = scroller.firstElementChild as HTMLElement | null;
    let startY: number | undefined;
    let startX = 0;
    let pull = 0;
    let isBusy = false;

    const draw = (distance: number, animated: boolean) => {
      const transition = animated ? 'transform 250ms ease, opacity 250ms ease' : 'none';
      if (list) {
        list.style.transition = transition;
        list.style.transform = distance ? `translateY(${distance}px)` : '';
      }
      indicator.style.transition = transition;
      indicator.style.opacity = String(Math.min(1, distance / THRESHOLD));
      indicator.style.transform = `translateY(${distance - HOLD}px)`;
      indicator.classList.toggle('is-armed', distance >= THRESHOLD);
    };

    const onStart = (e: TouchEvent) => {
      if (isBusy || e.touches.length !== 1 || scroller.scrollTop > 0) {
        startY = undefined;
        return;
      }
      startY = e.touches[0].clientY;
      startX = e.touches[0].clientX;
      pull = 0;
    };

    const onMove = (e: TouchEvent) => {
      if (startY === undefined || isBusy) return;
      const dy = e.touches[0].clientY - startY;
      const dx = e.touches[0].clientX - startX;
      if (pull === 0 && (dy <= 0 || Math.abs(dx) > dy || scroller.scrollTop > 0)) {
        if (dy < 0 || Math.abs(dx) > Math.abs(dy)) startY = undefined;
        return;
      }
      if (e.cancelable) e.preventDefault();
      pull = Math.min(MAX_PULL, Math.max(0, dy * RESISTANCE));
      draw(pull, false);
    };

    const onEnd = () => {
      if (startY === undefined || isBusy) return;
      startY = undefined;
      if (pull < THRESHOLD) {
        pull = 0;
        draw(0, true);
        return;
      }
      isBusy = true;
      indicator.classList.add('is-refreshing');
      draw(HOLD, true);
      void onRefreshRef.current().finally(() => {
        isBusy = false;
        pull = 0;
        indicator.classList.remove('is-refreshing');
        draw(0, true);
      });
    };

    scroller.addEventListener('touchstart', onStart, { passive: true });
    scroller.addEventListener('touchmove', onMove, { passive: false });
    scroller.addEventListener('touchend', onEnd);
    scroller.addEventListener('touchcancel', onEnd);
    return () => {
      scroller.removeEventListener('touchstart', onStart);
      scroller.removeEventListener('touchmove', onMove);
      scroller.removeEventListener('touchend', onEnd);
      scroller.removeEventListener('touchcancel', onEnd);
      draw(0, false);
    };
  }, [scrollRef, indicatorRef, isEnabled, resetKey]);
}
