import { invitation } from './invitation.js';
import telegramSdkUrl from './telegram-web-app.js?url&no-inline';

const download = document.querySelector('.download');
const launch = new URLSearchParams(location.hash.slice(1));
const platform = launch.get('tgWebAppVersion') ? launch.get('tgWebAppPlatform') : undefined;
const isAndroid = platform === 'android' || /Android/i.test(navigator.userAgent);
const isAppleMobile = platform === 'ios' || /iPhone|iPad|iPod/i.test(navigator.userAgent)
  || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

if (isAndroid) {
  const store = new URL('https://play.google.com/store/apps/details?id=me.telenok.android');
  store.searchParams.set('referrer', 'utm_source=invite-page&utm_medium=miniapp');
  download.href = store.href;
  download.textContent = 'Скачать в Google Play';
}

if (launch.has('tgWebAppVersion')) {
  const script = document.createElement('script');
  script.src = telegramSdkUrl;
  script.addEventListener('load', () => {
    const app = window.Telegram?.WebApp;
    if (!app) return;

    const trackDownload = invitation(app);
    download.addEventListener('click', trackDownload);
    const root = document.documentElement;
    const syncTheme = () => {
      root.dataset.theme = app.colorScheme;

      if (app.isVersionAtLeast('6.1')) {
        const { header_bg_color: headerColor } = app.themeParams;
        app.setHeaderColor(app.isVersionAtLeast('6.9') && headerColor ? headerColor : 'bg_color');
        app.setBackgroundColor('bg_color');
      }
    };
    syncTheme();
    app.onEvent('themeChanged', syncTheme);

    if ((isAppleMobile || isAndroid) && app.isVersionAtLeast('6.1') && app.MainButton) {
      app.MainButton.onClick(() => {
        trackDownload();
        app.openLink(download.href);
      });
      app.MainButton.setParams({
        text: download.textContent.trim(),
        has_shine_effect: app.isVersionAtLeast('7.10'),
        is_visible: true,
      });
      download.hidden = true;
    } else if (app.isVersionAtLeast('6.1')) {
      download.addEventListener('click', (event) => {
        event.preventDefault();
        app.openLink(download.href);
      });
    }

    app.ready();
    if (app.isVersionAtLeast('8.0')) {
      app.onEvent('fullscreenFailed', () => {
        if (!app.isFullscreen) app.expand();
      });
      if (!app.isFullscreen) app.requestFullscreen();
    } else {
      app.expand();
    }
  });
  document.head.append(script);
}

const visualViewport = window.visualViewport;
if (visualViewport) {
  const syncVisualHeight = () => {
    if (visualViewport.scale === 1) {
      document.documentElement.style.setProperty('--visual-height', `${visualViewport.height}px`);
    } else {
      document.documentElement.style.removeProperty('--visual-height');
    }
  };

  visualViewport.addEventListener('resize', syncVisualHeight);
  syncVisualHeight();
}
