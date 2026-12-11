const main = document.querySelector('main');
const switches = [...document.querySelectorAll('.story')];
const panels = switches.map((control) => document.getElementById(control.getAttribute('aria-controls')));
const playback = document.querySelector('.story-toggle');
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
let selected = 0;
let isPaused = reducedMotion.matches;

function syncPlayback() {
  main.dataset.paused = String(isPaused || document.hidden);
  playback.setAttribute('aria-label', isPaused ? 'Продолжить показ' : 'Приостановить показ');
}

function selectStory(next) {
  selected = next;
  switches.forEach((control, index) => {
    const active = selected === index;
    control.setAttribute('aria-pressed', String(active));
    control.dataset.seen = String(index < selected);
    panels[index].hidden = !active;
  });
}

switches.forEach((control, index) => {
  control.addEventListener('click', () => selectStory(index));
  control.querySelector('.progress').addEventListener('animationend', () => {
    if (selected === index) selectStory((index + 1) % switches.length);
  });
});

playback.addEventListener('click', () => {
  isPaused = !isPaused;
  syncPlayback();
});
reducedMotion.addEventListener('change', (event) => {
  isPaused = event.matches;
  syncPlayback();
});
document.addEventListener('visibilitychange', syncPlayback);
syncPlayback();

const download = document.querySelector('.download');
const availability = document.querySelector('.availability');
const launch = new URLSearchParams(location.hash.slice(1));
const platform = launch.get('tgWebAppVersion') ? launch.get('tgWebAppPlatform') : undefined;
const isAndroid = platform === 'android' || /Android/i.test(navigator.userAgent);
const isAppleMobile = platform === 'ios' || /iPhone|iPad|iPod/i.test(navigator.userAgent)
  || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

if (isAndroid) {
  download.hidden = true;
  availability.hidden = false;
}

if (launch.has('tgWebAppVersion')) {
  const script = document.createElement('script');
  script.src = 'https://telegram.org/js/telegram-web-app.js';
  script.addEventListener('load', () => {
    const app = window.Telegram?.WebApp;
    if (!app) return;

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

    if (isAppleMobile && !isAndroid && app.isVersionAtLeast('6.1') && app.MainButton) {
      app.MainButton.onClick(() => app.openLink(download.href));
      app.MainButton.setParams({
        text: download.textContent.trim(),
        has_shine_effect: app.isVersionAtLeast('7.10'),
        is_visible: true,
      });
      download.hidden = true;
    } else if (!isAndroid && app.isVersionAtLeast('6.1')) {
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
