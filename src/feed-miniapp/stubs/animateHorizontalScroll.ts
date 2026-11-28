// Web A asks the global store whether to animate; the feed's two tabs always fit, a plain scroll will do.
export default function animateHorizontalScroll(container: HTMLElement, left: number, _duration?: number) {
  container.scrollTo({ left, behavior: 'smooth' });
  return Promise.resolve();
}
