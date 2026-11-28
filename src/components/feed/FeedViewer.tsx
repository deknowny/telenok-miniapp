// Full-screen photos of a post, with Web A's gestures (mediaViewer/MediaViewerSlides): swipe between
// the album's photos, swipe up or down to close, pinch, wheel and double-tap zoom, pan a zoomed photo
// with a bounce back at the edges. The same captureEvents and the same maths, without the global
// store: the photos come as props.

import {
  memo, useEffect, useLayoutEffect, useRef, useState,
} from '../../lib/teact/teact';

import type { RealTouchEvent } from '../../util/captureEvents';
import type { FeedImage } from './types';

import { animateNumber, timingFunctions } from '../../util/animation';
import { IS_IOS, IS_TOUCH_ENV } from '../../util/browser/windowEnvironment';
import buildClassName from '../../util/buildClassName';
import { captureEvents, IOS_SCREEN_EDGE_THRESHOLD } from '../../util/captureEvents';
import { clamp, isBetween } from '../../util/math';

import Button from '../ui/Button';

type OwnProps = {
  images: FeedImage[];
  index: number;
  onClose: NoneToVoidFunction;
};

type Transform = { x: number; y: number; scale: number };

const SWIPE_X_THRESHOLD = 50;
const SWIPE_Y_THRESHOLD = 50;
const SLIDES_GAP = IS_TOUCH_ENV ? 40 : 0;
const ANIMATION_DURATION = 350;
const DOUBLE_TAP_ZOOM = 3;
const MAX_ZOOM = 4;
const MIN_ZOOM = 1;
const HEADER_HEIGHT = 56;
const CLICK_X_SHARE = 0.25;
const DIRECTION_THRESHOLD = 10;
const DIRECTION_TOLERANCE = 1.5;

const { easeOutCubic } = timingFunctions;

const FeedViewer = ({ images, index: initialIndex, onClose }: OwnProps) => {
  const [index, setIndex] = useState(initialIndex);
  const [isControlsShown, setIsControlsShown] = useState(true);
  const containerRef = useRef<HTMLDivElement>();
  const trackRef = useRef<HTMLDivElement>();
  const indexRef = useRef(index);
  indexRef.current = index;
  const transformRef = useRef<Transform>({ x: 0, y: 0, scale: 1 });

  const width = () => window.innerWidth;
  const height = () => window.innerHeight;

  // Draws a transform: x moves the track (swipe between photos) or the zoomed photo (pan); y moves
  // the photo (swipe to close) and fades the backdrop.
  const apply = (t: Transform) => {
    transformRef.current = t;
    const container = containerRef.current;
    const track = trackRef.current;
    if (!container || !track) return;
    const slideX = t.scale === 1 && t.y === 0 ? t.x : 0;
    track.style.transform = `translate3d(${-indexRef.current * (width() + SLIDES_GAP) + slideX}px, 0, 0)`;
    const active = track.children[indexRef.current] as HTMLElement | undefined;
    if (active) {
      active.style.transform = t.scale === 1 && t.y === 0
        ? ''
        : `translate3d(${t.scale === 1 ? 0 : t.x}px, ${t.y}px, 0) scale(${t.scale})`;
    }
    const fade = t.scale === 1 ? Math.min(Math.abs(t.y) / height(), 1) : 0;
    container.style.setProperty('--feed-viewer-backdrop', String(Math.max(0, 1 - fade * 1.4)));
  };

  // A new photo: the others lose their zoom, the track follows (a swipe animates on from here)
  useLayoutEffect(() => {
    Array.from(trackRef.current?.children || []).forEach((slide) => {
      (slide as HTMLElement).style.transform = '';
    });
    apply(transformRef.current.scale === 1 ? transformRef.current : { x: 0, y: 0, scale: 1 });
  // eslint-disable-next-line react-hooks-static-deps/exhaustive-deps
  }, [index]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return undefined;
    let cancelAnimation: (() => void) | undefined;
    let last: Transform = { x: 0, y: 0, scale: 1 };
    let contentRect: DOMRect | undefined;
    let direction: 'x' | 'y' | undefined;
    const lastDrag = { x: 0, y: 0 };
    const panDelta = { x: 0, y: 0 };
    const zoomCenter = { x: 0, y: 0 };
    let gestureAt = Date.now();

    const animate = (from: Transform, to: Transform, onEnd?: () => void) => {
      cancelAnimation?.();
      cancelAnimation = animateNumber({
        from: [from.x, from.y, from.scale],
        to: [to.x, to.y, to.scale],
        duration: ANIMATION_DURATION,
        timing: easeOutCubic,
        onUpdate: ([x, y, scale]) => apply({ x, y, scale }),
        onEnd: (isCanceled) => {
          if (!isCanceled) onEnd?.();
        },
      });
    };

    const bounds = ({ x, y, scale }: Transform, offsetTop = 0): [Transform, boolean, boolean] => {
      if (!contentRect) return [{ x, y, scale }, true, true];
      const w = width();
      const h = height();
      const minX = Math.max(-contentRect.left * scale, (w - w * scale) / 2);
      const maxX = w - contentRect.right * scale;
      const minY = Math.max(-contentRect.top * scale + offsetTop, (h - h * scale) / 2);
      const maxY = h - contentRect.bottom * scale;
      return [
        { x: clamp(x, maxX, minX), y: clamp(y, maxY, minY), scale },
        isBetween(x, maxX, minX),
        isBetween(y, maxY, minY),
      ];
    };

    const go = (step: number) => {
      const next = indexRef.current + step;
      if (step === 0 || next < 0 || next >= images.length) return false;
      const { x } = transformRef.current;
      indexRef.current = next;
      setIndex(next);
      last = { x: 0, y: 0, scale: 1 };
      // The track jumps a photo and the offset keeps it in place, then it slides home
      animate({ x: x + (width() + SLIDES_GAP) * step, y: 0, scale: 1 }, last);
      return true;
    };

    const onRelease = (e: MouseEvent | TouchEvent | WheelEvent) => {
      const t = transformRef.current;
      direction = undefined;
      if (t.scale < 1) {
        last = { x: 0, y: 0, scale: 1 };
        animate(t, last);
        return;
      }
      if (t.scale > 1) {
        const s1 = Math.min(t.scale, MAX_ZOOM);
        const f = s1 / t.scale;
        let x1 = t.x * f + (zoomCenter.x - f * zoomCenter.x);
        let y1 = t.y * f + (zoomCenter.y - f * zoomCenter.y);
        // Inertia of a pan
        if (e.type !== 'wheel' && last.scale === t.scale) {
          const dt = Math.max(1, Date.now() - gestureAt);
          x1 -= Math.abs(lastDrag.x) * (Math.abs(lastDrag.x) / dt) * 0.15 * panDelta.x;
          y1 -= Math.abs(lastDrag.y) * (Math.abs(lastDrag.y) / dt) * 0.15 * panDelta.y;
        }
        [last] = bounds({ x: x1, y: y1, scale: s1 }, HEADER_HEIGHT);
        animate(t, last);
        return;
      }
      if (Math.abs(t.y) >= SWIPE_Y_THRESHOLD) {
        onClose();
        return;
      }
      if (t.y !== 0) {
        last = { x: 0, y: 0, scale: 1 };
        animate(t, last);
        return;
      }
      const step = t.x < 0 ? 1 : -1;
      const lastStep = panDelta.x < 0 ? -1 : 1;
      if (Math.abs(t.x) >= SWIPE_X_THRESHOLD && step === lastStep && go(step)) return;
      last = { x: 0, y: 0, scale: 1 };
      animate(t, last);
    };

    return captureEvents(container, {
      isNotPassive: true,
      withNativeDrag: true,
      excludedClosestSelector: '.feed-viewer-header, .feed-viewer-nav',
      minZoom: MIN_ZOOM,
      maxZoom: MAX_ZOOM,
      doubleTapZoom: DOUBLE_TAP_ZOOM,
      withWheelDrag: true,
      onCapture: (e) => {
        gestureAt = Date.now();
        const t = transformRef.current;
        if (e.type === 'mousedown' && t.scale !== 1) e.preventDefault();
        if (t.x === 0 && t.y === 0 && t.scale === 1) {
          const img = trackRef.current?.children[indexRef.current]?.querySelector('img');
          contentRect = img?.getBoundingClientRect();
        }
      },
      onDrag: (event, captureEvent, { dragOffsetX, dragOffsetY }, cancelDrag) => {
        // The iOS back swipe starts at the screen edge
        if (IS_IOS && captureEvent.type === 'touchstart') {
          const { pageX } = (captureEvent as RealTouchEvent).touches[0];
          if (pageX <= IOS_SCREEN_EDGE_THRESHOLD || pageX >= width() - IOS_SCREEN_EDGE_THRESHOLD) return;
        }
        cancelAnimation?.();
        cancelAnimation = undefined;
        panDelta.x = lastDrag.x - dragOffsetX;
        panDelta.y = lastDrag.y - dragOffsetY;
        lastDrag.x = dragOffsetX;
        lastDrag.y = dragOffsetY;
        gestureAt = Date.now();
        const t = transformRef.current;
        if (t.scale !== 1) {
          const moved = { x: last.x + dragOffsetX, y: last.y + dragOffsetY, scale: t.scale };
          if (event.type === 'wheel' || event.type === 'mousemove') {
            const [inBounds, inX, inY] = bounds(moved, HEADER_HEIGHT);
            cancelDrag?.(!inX, !inY);
            apply(inBounds);
          } else if ('touches' in event && event.touches.length === 1) {
            apply(moved);
          }
          return;
        }
        if (event.type === 'mousemove') return;
        const absX = Math.abs(dragOffsetX);
        const absY = Math.abs(dragOffsetY);
        if (direction !== 'y' && (direction === 'x' || Math.abs(t.x) > DIRECTION_THRESHOLD
          || absX / absY > DIRECTION_TOLERANCE)) {
          direction = 'x';
          const limit = width() + SLIDES_GAP;
          apply({ x: clamp(dragOffsetX, -limit, limit), y: 0, scale: 1 });
          return;
        }
        if (direction === 'y' || Math.abs(t.y) > DIRECTION_THRESHOLD || absY / absX > DIRECTION_TOLERANCE) {
          direction = 'y';
          apply({ x: 0, y: clamp(dragOffsetY, -height(), height()), scale: 1 });
        }
      },
      onZoom: (e, {
        zoom, zoomFactor, initialCenterX, initialCenterY, dragOffsetX, dragOffsetY, currentCenterX, currentCenterY,
      }) => {
        cancelAnimation?.();
        const cx = initialCenterX || width() / 2;
        const cy = initialCenterY || height() / 2;
        zoomCenter.x = currentCenterX || width() / 2;
        zoomCenter.y = currentCenterY || height() / 2;
        const scale = zoom ?? clamp(last.scale * zoomFactor!, MIN_ZOOM * 0.5, MAX_ZOOM * 3);
        const f = scale / last.scale;
        const sx = Math.abs(Math.min(last.x, 0)) + cx;
        const sy = Math.abs(Math.min(last.y, 0)) + cy;
        apply(bounds({
          x: last.x + (sx - f * sx) + dragOffsetX,
          y: last.y + (sy - f * sy) + dragOffsetY,
          scale,
        })[0]);
      },
      onClick: (e) => {
        if (transformRef.current.scale !== 1) return;
        if (IS_TOUCH_ENV) {
          setIsControlsShown((shown) => !shown);
          return;
        }
        const { pageX } = e as MouseEvent;
        const edge = width() * CLICK_X_SHARE;
        if (pageX < edge && go(-1)) return;
        if (pageX > width() - edge && go(1)) return;
        onClose();
      },
      onDoubleClick: (e, { centerX, centerY }) => {
        if (!IS_TOUCH_ENV && e.type !== 'wheel') return;
        const t = transformRef.current;
        if (t.scale === 1) {
          if (t.x !== 0 || t.y !== 0) return;
          [last] = bounds({
            x: centerX - DOUBLE_TAP_ZOOM * centerX,
            y: centerY - DOUBLE_TAP_ZOOM * centerY,
            scale: DOUBLE_TAP_ZOOM,
          });
        } else {
          last = { x: 0, y: 0, scale: 1 };
        }
        animate(t, last);
      },
      onRelease,
    });
    // `apply` only reads refs; adding it would re-subscribe the gestures on every render
    // eslint-disable-next-line react-hooks-static-deps/exhaustive-deps
  }, [images, onClose]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if (transformRef.current.scale !== 1) return;
      else if (e.key === 'ArrowLeft' && indexRef.current > 0) setIndex(indexRef.current - 1);
      else if (e.key === 'ArrowRight' && indexRef.current < images.length - 1) setIndex(indexRef.current + 1);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [images, onClose]);

  return (
    <div
      ref={containerRef}
      className={buildClassName('feed-viewer', !isControlsShown && 'feed-viewer-bare')}
      role="dialog"
      aria-label="Фото"
    >
      <div ref={trackRef} className="feed-viewer-track">
        {images.map((image, i) => (
          <div
            className="feed-viewer-slide"
            style={`left: calc(${i} * (100vw + ${SLIDES_GAP}px))`}
            key={image.url}
          >
            {Math.abs(i - index) <= 1 && <img src={image.url} alt="" className="feed-viewer-image" draggable={false} />}
          </div>
        ))}
      </div>
      <div className="feed-viewer-header">
        {images.length > 1 && <span className="feed-viewer-counter">{`${index + 1} из ${images.length}`}</span>}
        <Button round color="translucent-white" size="smaller" ariaLabel="Закрыть" onClick={onClose}>
          <i className="icon icon-close" />
        </Button>
      </div>
      {!IS_TOUCH_ENV && index > 0 && (
        <button
          type="button"
          className="feed-viewer-nav feed-viewer-prev"
          aria-label="Предыдущее"
          onClick={() => setIndex(index - 1)}
        >
          <i className="icon icon-previous" />
        </button>
      )}
      {!IS_TOUCH_ENV && index < images.length - 1 && (
        <button
          type="button"
          className="feed-viewer-nav feed-viewer-next"
          aria-label="Следующее"
          onClick={() => setIndex(index + 1)}
        >
          <i className="icon icon-next" />
        </button>
      )}
    </div>
  );
};

export default memo(FeedViewer);
