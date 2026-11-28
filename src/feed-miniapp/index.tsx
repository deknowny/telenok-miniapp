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

/**
 * Web A's light or dark palette, then the messenger's own surfaces and texts from themeParams
 * on top.
 */
function themeOverrides(isDark: boolean, params: Record<string, string | undefined> = {}) {
  // Телёнок's accent stays its own blue in both themes (as the app, the landing and the web client);
  // the messenger's own surfaces and texts come from themeParams
  const accent = TELENOK_ACCENT;
  const text = params.text_color;
  const hint = params.hint_color;
  const bubble = params.section_bg_color || params.bg_color;
  const map: Record<string, string | undefined> = {
    '--color-background': params.bg_color,
    '--color-background-secondary': params.secondary_bg_color,
    '--color-text': text,
    '--color-text-secondary': hint,
    '--color-text-meta': hint,
    '--color-links': accent,
    '--color-primary': accent,
    '--color-primary-foreground': '#ffffff',
    '--color-borders': params.section_separator_color,
    '--color-error': params.destructive_text_color,
    '--message-incoming-background': bubble,
    '--message-incoming-text': text,
    '--message-incoming-secondary': hint,
    '--message-incoming-meta': hint,
    '--message-incoming-links': accent,
    '--message-incoming-accent': accent,
    '--message-incoming-control': accent,
  };
  const fromParams = Object.fromEntries(Object.entries(map).filter(([, v]) => Boolean(v))) as Record<string, string>;
  return { ...(isDark ? palette.dark : palette.light), ...fromParams };
}

function applyTheme() {
  const isDark = tg && isMiniApp()
    ? tg.colorScheme === 'dark'
    : window.matchMedia('(prefers-color-scheme: dark)').matches;
  switchTheme(isDark ? 'dark' : 'light', false, themeOverrides(isDark, tg && isMiniApp() ? tg.themeParams : {}));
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
