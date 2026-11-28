// The feed has no view transitions; Web A's backdrop only asks whether one is running.
export function hasActiveViewTransition() {
  return false;
}

// eslint-disable-next-line @eslint-react/no-unnecessary-use-prefix -- stub keeps the Web A hook name (Vite alias)
export function useViewTransition() {
  return { transitionState: 'idle', startViewTransition: (cb?: () => void) => cb?.() };
}
