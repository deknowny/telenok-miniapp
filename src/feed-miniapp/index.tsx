// The feed Mini App: only the feed, on Teact and Web A's styles, without the messenger client
// (no MTProto, no global store). The theme is Web A's light or dark one under the colours the
// messenger passes in themeParams, so the Mini App looks like the app it opens in.

import TeactDOM from '../lib/teact/teact-dom';

import switchTheme from '../util/switchTheme';
import { setFeedApiBase, signIn } from '../components/feed/api';
import { getStartParam, getWebApp, isMiniApp } from '../components/feed/host';
// Web A's message palettes (util/theme.ts buildThemePalette, light and dark), saved from its theme
// engine, so the page does not carry the colour library that computes them
import palette from './palette.json';

import Feed from '../components/feed/Feed';

import '../styles/index.scss';

const tg = getWebApp();
const TELENOK_ACCENT = '#3E88F7';

// The iOS feed's own surfaces (Telenok iOS 100031, measured on its screens): the screen behind the cards and the
// card (an incoming channel bubble), in the light and the night theme. The Mini App looks the same in any
// messenger, so neither these nor the accent come from themeParams; only light or dark does.
const SURFACES = {
  light: {
    '--color-background': '#ffffff',
    '--color-background-secondary': '#efeff4',
    '--message-incoming-background': '#ffffff',
  },
  dark: {
    '--color-background': '#1a1a1a',
    '--color-background-secondary': '#000000',
    '--message-incoming-background': '#1a1a1a',
  },
};

function themeOverrides(isDark: boolean) {
  const accent = {
    '--color-links': TELENOK_ACCENT,
    '--color-primary': TELENOK_ACCENT,
    '--color-primary-foreground': '#ffffff',
    '--message-incoming-links': TELENOK_ACCENT,
    '--message-incoming-accent': TELENOK_ACCENT,
    '--message-incoming-control': TELENOK_ACCENT,
  };
  return { ...(isDark ? palette.dark : palette.light), ...(isDark ? SURFACES.dark : SURFACES.light), ...accent };
}

function applyTheme() {
  const isDark = tg && isMiniApp()
    ? tg.colorScheme === 'dark'
    : window.matchMedia('(prefers-color-scheme: dark)').matches;
  switchTheme(isDark ? 'dark' : 'light', false, themeOverrides(isDark));
  if (tg && isMiniApp()) {
    try {
      tg.setHeaderColor?.('bg_color');
      tg.setBackgroundColor?.('secondary_bg_color');
      tg.setBottomBarColor?.('secondary_bg_color');
    } catch {
      // an old client ignores colours
    }
  }
}

function start() {
  document.body.classList.add('is-ios'); // the system font everywhere: no web font to load
  applyTheme();
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);
  if (tg && isMiniApp()) {
    tg.ready();
    tg.expand();
    tg.disableVerticalSwipes?.();
    tg.onEvent('themeChanged', applyTheme);
  }

  const api = new URLSearchParams(window.location.search).get('api');
  if (api && /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(api)) setFeedApiBase(api); // local runs only

  const route = (new URLSearchParams(window.location.search).get('screen') || getStartParam() || '').toLowerCase();
  const initialScreen = route === 'mine' || route === 'connect' ? route : 'feed';
  if (route === 'compose') window.open('https://t.me/telenokapp?start=post', '_blank', 'noopener');

  // Signed in before the first page: a reader's feed is ranked for them
  void signIn().finally(() => {
    TeactDOM.render(<Feed variant="miniapp" initialScreen={initialScreen} />, document.getElementById('root')!);
  });
}

start();
