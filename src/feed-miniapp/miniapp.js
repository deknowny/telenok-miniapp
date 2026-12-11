const isAppleMobile = /iPhone|iPad|iPod/i.test(navigator.userAgent)
  || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

if (isAppleMobile) {
  document.querySelectorAll('[data-ios]').forEach((link) => {
    link.hidden = false;
  });
  document.querySelector('[data-soon]').hidden = true;
}

const launch = new URLSearchParams(location.hash.slice(1));
if (launch.has('tgWebAppVersion')) {
  const script = document.createElement('script');
  script.src = 'https://telegram.org/js/telegram-web-app.js';
  script.addEventListener('load', () => {
    const app = window.Telegram.WebApp;
    const syncTheme = () => {
      document.documentElement.dataset.theme = app.colorScheme;

      if (app.isVersionAtLeast('6.1')) {
        const { header_bg_color: headerColor } = app.themeParams;
        app.setHeaderColor(app.isVersionAtLeast('6.9') && headerColor ? headerColor : 'bg_color');
        app.setBackgroundColor('bg_color');
      }
    };
    syncTheme();
    app.onEvent('themeChanged', syncTheme);
    app.ready();
  });
  document.head.append(script);
}
