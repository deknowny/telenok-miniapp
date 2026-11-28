// Where the feed runs: inside the messenger as a Mini App (window.Telegram.WebApp: initData, theme,
// links, haptics, popups) or as a section of the web client. Everything host-specific is here, so
// the components are the same in both builds.

type HapticKind = 'light' | 'medium' | 'select';

interface WebAppPopupButton { id: string; type?: 'default' | 'destructive' | 'cancel'; text?: string }

interface WebApp {
  initData: string;
  initDataUnsafe?: { start_param?: string; user?: { photo_url?: string } };
  colorScheme?: 'light' | 'dark';
  themeParams?: Record<string, string | undefined>;
  platform?: string;
  ready(): void;
  expand(): void;
  close(): void;
  isVersionAtLeast(v: string): boolean;
  openTelegramLink(url: string): void;
  openLink(url: string): void;
  onEvent(name: string, cb: () => void): void;
  setHeaderColor?(color: string): void;
  setBackgroundColor?(color: string): void;
  setBottomBarColor?(color: string): void;
  disableVerticalSwipes?(): void;
  showPopup?(params: { title?: string; message: string; buttons: WebAppPopupButton[] }, cb: (id: string) => void): void;
  BackButton: { show(): void; hide(): void; onClick(cb: () => void): void; offClick(cb: () => void): void };
  HapticFeedback?: { impactOccurred(kind: string): void; selectionChanged(): void };
}

export const BOT = 'telenokapp';

export function getWebApp(): WebApp | undefined {
  const tg = (window as any).Telegram?.WebApp as WebApp | undefined;
  return tg && tg.initData !== undefined ? tg : undefined;
}

export function isMiniApp() {
  const tg = getWebApp();
  return Boolean(tg && tg.platform && tg.platform !== 'unknown');
}

const supports = (v: string) => Boolean(getWebApp()?.isVersionAtLeast?.(v));

/** A t.me link: inside the messenger it opens there, on the web in a new tab. */
export function openMessengerLink(url: string) {
  const tg = getWebApp();
  if (tg && isMiniApp() && supports('6.1')) tg.openTelegramLink(url);
  else window.open(url, '_blank', 'noopener');
}

export function openExternalLink(url: string) {
  const tg = getWebApp();
  if (tg && isMiniApp() && supports('6.1')) tg.openLink(url);
  else window.open(url, '_blank', 'noopener');
}

export function haptic(kind: HapticKind) {
  try {
    const h = getWebApp()?.HapticFeedback;
    if (!h) return;
    if (kind === 'select') h.selectionChanged();
    else h.impactOccurred(kind);
  } catch {
    // an old client
  }
}

/** The native action sheet in the messenger; undefined when there is none (the page draws its own menu). */
export function nativePopup() {
  const tg = getWebApp();
  if (!tg?.showPopup || !isMiniApp() || !supports('6.2')) return undefined;
  return (title: string, message: string, buttons: WebAppPopupButton[], cb: (id: string) => void) => {
    tg.showPopup!({ title: title.slice(0, 64), message, buttons: buttons.slice(0, 3) }, cb);
  };
}

let backHandler: (() => void) | undefined;

/** The messenger's own «back» button while a thread or a page is open; false when there is none. */
export function setNativeBack(onBack: (() => void) | undefined) {
  const tg = getWebApp();
  if (!tg || !isMiniApp() || !supports('6.1')) return false;
  if (backHandler) tg.BackButton.offClick(backHandler);
  backHandler = onBack;
  if (onBack) {
    tg.BackButton.onClick(onBack);
    tg.BackButton.show();
  } else {
    tg.BackButton.hide();
  }
  return true;
}

export function closeMiniApp() {
  const tg = getWebApp();
  if (tg && isMiniApp()) setTimeout(() => tg.close(), 250);
}

export function getStartParam() {
  return getWebApp()?.initDataUnsafe?.start_param;
}

/** The reader's Telegram profile photo, as the messenger hands it to a Mini App (none in the web client). */
export function getReaderPhoto() {
  const url = getWebApp()?.initDataUnsafe?.user?.photo_url;
  return url && /^https:\/\//.test(url) ? url : undefined;
}
