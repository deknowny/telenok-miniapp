// The Телёнок feed, one component for both places it lives: the «Лента» section of the web client
// and the feed Mini App. Web A's own parts: the tabs «Новое | Подписки | Мои» and the topic chips (TabList), the infinite
// list (InfiniteScroll), the header buttons, the menu (DropdownMenu/Menu/MenuItem), the round
// «написать» button (FloatingActionButton), the spinner. Posts are drawn as channel messages
// (FeedPost), comments as a discussion thread (FeedComments).

import {
  memo, useCallback, useEffect, useRef, useState,
} from '../../lib/teact/teact';

import type { ReportReason } from './api';
import type {
  FeedEmpty, FeedImage, FeedPost as FeedPostType, FeedScope, MineWeek, PostActivity,
} from './types';
import { LoadMoreDirection } from '../../types';

import { IS_TOUCH_ENV } from '../../util/browser/windowEnvironment';
import buildClassName from '../../util/buildClassName';
import {
  deletePost, endImpressions, FeedUnavailableError, fetchFeed, fetchMyPosts, flushEvents, isSignedIn, reportPost,
  signal, trackVisibility,
} from './api';
import {
  commentsLabel, isPersonPost, personUrl, postLink, postTopic, shareLink,
} from './helpers';
import {
  BOT, closeMiniApp, haptic, openExternalLink, openMessengerLink, setNativeBack,
} from './host';
import usePullToRefresh from './usePullToRefresh';

import Button from '../ui/Button';
import DropdownMenu from '../ui/DropdownMenu';
import InfiniteScroll from '../ui/InfiniteScroll';
import Menu from '../ui/Menu';
import MenuItem from '../ui/MenuItem';
import MenuSeparator from '../ui/MenuSeparator';
import Spinner from '../ui/Spinner';
import TabList from '../ui/TabList';
import FeedComments from './FeedComments';
import FeedPost from './FeedPost';
import FeedViewer from './FeedViewer';

import './Feed.scss';

export type FeedVariant = 'miniapp' | 'column' | 'page';

type OwnProps = {
  variant: FeedVariant;
  initialScreen?: 'feed' | 'mine' | 'connect';
  onClose?: NoneToVoidFunction;
};

type TabState = {
  posts: FeedPostType[];
  cursor?: string;
  isDone: boolean;
  isLoading: boolean;
  error?: 'failed' | 'unavailable';
  /** Why the server has nothing for this tab (a guest, no subscriptions yet). */
  empty?: FeedEmpty;
  /** «Мои»: the last 7 days over all the reader's posts. */
  week?: MineWeek;
};

type Screen =
  | { kind: 'feed' }
  | { kind: 'thread'; post: FeedPostType }
  | { kind: 'mine' }
  | { kind: 'connect' };

const TITLE = 'Лента';
const SCOPES: FeedScope[] = ['for_you', 'subscriptions', 'mine'];
// «Новое» is the ranked feed; «Мои» — the reader's posts with their numbers
const TABS = [{ title: 'Новое' }, { title: 'Подписки' }, { title: 'Мои' }];
const EMPTY_TAB: TabState = { posts: [], isDone: false, isLoading: false };
// The tab stays the same between opens, as iOS (telenok.feed.tab)
const TAB_KEY = 'telenok.feed.tab';
const SOURCE_URL = 'https://github.com/deknowny/telenok-miniapp';
const REPORT_REASONS: { id: ReportReason; text: string }[] = [
  { id: 'spam', text: 'Спам' },
  { id: 'violence', text: 'Насилие' },
  { id: 'porn', text: 'Порнография' },
  { id: 'illegal', text: 'Незаконный контент' },
  { id: 'other', text: 'Другое' },
];
const REPORT_TOAST = {
  received: 'Спасибо, мы проверим этот пост.',
  already_reported: 'Спасибо, мы проверим этот пост.',
  gone: 'Пост уже удалён.',
  too_many: 'Слишком много жалоб за час. Попробуйте позже.',
  failed: 'Не получилось отправить жалобу. Попробуйте позже.',
};

function savedTab() {
  try {
    const i = Number(localStorage.getItem(TAB_KEY));
    return Number.isInteger(i) && i >= 0 && i < SCOPES.length ? i : 0;
  } catch {
    return 0;
  }
}

function copyText(text: string) {
  try {
    void navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement('textarea');
    area.value = text;
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    return ok;
  }
}

/** 1 240 → «1,2K» from ten thousand on, as the posts show views. */
function formatCount(n: number) {
  if (n >= 10000) return `${(n / 1000).toFixed(n >= 100000 ? 0 : 1).replace('.0', '').replace('.', ',')}K`;
  return String(n);
}

function readPercent(a: PostActivity) {
  return a.readers ? Math.round((a.read_through / a.readers) * 100) : 0;
}

const Feed = ({ variant, initialScreen = 'feed', onClose }: OwnProps) => {
  const [activeTab, setActiveTab] = useState(savedTab);
  /** The topic chip of each tab; undefined is «Все». */
  const [topicOf, setTopicOf] = useState<(string | undefined)[]>([undefined, undefined, undefined]);
  const [tabs, setTabs] = useState<TabState[]>([EMPTY_TAB, EMPTY_TAB, EMPTY_TAB]);
  const [screen, setScreen] = useState<Screen>({ kind: initialScreen } as Screen);
  const [title, setTitle] = useState(TITLE);
  const [viewer, setViewer] = useState<{ images: FeedImage[]; index: number } | undefined>();
  const [menuPost, setMenuPost] = useState<
  { post: FeedPostType; x: number; y: number; isReport?: boolean } | undefined
  >();
  const menuSwitchRef = useRef(false);
  const rootRef = useRef<HTMLDivElement>();
  // The menu stands at the finger, inside the feed (Web A's dynamic menu position)
  const getMenuRoot = useCallback(() => rootRef.current, []);
  const getMenuElement = useCallback(() => document.querySelector<HTMLElement>('.feed-post-menu .bubble'), []);
  const getMenuLayout = useCallback(() => ({ withPortal: true }), []);
  const [hidden, setHidden] = useState<Set<string>>(() => new Set());
  const [toast, setToast] = useState<string | undefined>();
  const [mine, setMine] = useState<FeedPostType[] | 'loading' | 'failed' | undefined>();
  const tabsRef = useRef(tabs);
  tabsRef.current = tabs;
  const feedScrollTopRef = useRef(0);
  const scrollRef = useRef<HTMLDivElement>();
  const toastTimerRef = useRef<number>();
  const lastPointerRef = useRef({ x: 0, y: 0 });

  const switchTab = useCallback((i: number) => {
    setActiveTab(i);
    try {
      localStorage.setItem(TAB_KEY, String(i));
    } catch {
      // no storage: the tab is not remembered
    }
  }, []);

  const showToast = useCallback((text: string) => {
    setToast(text);
    clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(undefined), 2600);
  }, []);

  const patchTab = useCallback((index: number, patch: Partial<TabState>) => {
    const next = [...tabsRef.current];
    next[index] = { ...next[index], ...patch };
    tabsRef.current = next;
    setTabs(next);
  }, []);

  const loadMore = useCallback(async (index: number) => {
    const tab = tabsRef.current[index];
    if (tab.isLoading || tab.isDone || tab.error === 'unavailable') return;
    patchTab(index, { isLoading: true, error: undefined });
    try {
      const page = await fetchFeed(SCOPES[index], tab.cursor);
      const known = new Set(tabsRef.current[index].posts.map((p) => p.id));
      const fresh = (page.items || []).filter((p) => !known.has(p.id));
      patchTab(index, {
        posts: [...tabsRef.current[index].posts, ...fresh],
        cursor: page.next_cursor || undefined,
        isDone: !page.next_cursor,
        isLoading: false,
        empty: page.empty || undefined,
        week: tabsRef.current[index].week || page.week || undefined,
      });
    } catch (err) {
      patchTab(index, { isLoading: false, error: err instanceof FeedUnavailableError ? 'unavailable' : 'failed' });
    }
  }, [patchTab]);

  const restart = useCallback((index: number) => {
    endImpressions();
    tabsRef.current = tabsRef.current.map((t, i) => (i === index ? EMPTY_TAB : t));
    setTabs(tabsRef.current);
    void loadMore(index);
  }, [loadMore]);

  useEffect(() => {
    if (!tabsRef.current[activeTab].posts.length && !tabsRef.current[activeTab].isDone) void loadMore(activeTab);
  }, [activeTab, loadMore]);

  /** Pull to refresh: a new first page replaces the list; on a failure the old one stays. */
  const refresh = useCallback(async (index: number) => {
    endImpressions();
    try {
      const page = await fetchFeed(SCOPES[index]);
      patchTab(index, {
        posts: page.items || [],
        cursor: page.next_cursor || undefined,
        isDone: !page.next_cursor,
        isLoading: false,
        error: undefined,
        empty: page.empty || undefined,
        week: page.week || undefined,
      });
    } catch {
      showToast('Не удалось обновить');
    }
  }, [patchTab, showToast]);

  const [isRefreshing, setIsRefreshing] = useState(false);
  const pullRef = useRef<HTMLDivElement>();
  usePullToRefresh({
    scrollRef,
    indicatorRef: pullRef,
    isEnabled: screen.kind === 'feed' && (variant === 'miniapp' || IS_TOUCH_ENV),
    resetKey: activeTab,
    onRefresh: async () => {
      haptic('light');
      setIsRefreshing(true);
      await refresh(activeTab);
      setIsRefreshing(false);
    },
  });

  // MARK: navigation

  const goBack = useCallback(() => {
    if (viewer) setViewer(undefined);
    else if (menuPost) setMenuPost(undefined);
    else if (screen.kind !== 'feed') {
      setScreen({ kind: 'feed' });
      setTitle(TITLE);
      requestAnimationFrame(() => scrollRef.current?.scrollTo({ top: feedScrollTopRef.current }));
    } else onClose?.();
  }, [viewer, menuPost, screen, onClose]);

  const isAway = screen.kind !== 'feed' || Boolean(viewer);
  const [hasNativeBack, setHasNativeBack] = useState(false);
  useEffect(() => {
    setHasNativeBack(setNativeBack(isAway ? goBack : undefined));
  }, [isAway, goBack]);

  const openScreen = useCallback((next: Screen, nextTitle: string) => {
    if (screen.kind === 'feed') feedScrollTopRef.current = scrollRef.current?.scrollTop || 0;
    setScreen(next);
    setTitle(nextTitle);
  }, [screen]);

  // MARK: post actions

  const replacePost = useCallback((post: FeedPostType) => {
    tabsRef.current = tabsRef.current.map((t) => ({ ...t, posts: t.posts.map((p) => (p.id === post.id ? post : p)) }));
    setTabs(tabsRef.current);
    if (screen.kind === 'thread' && screen.post.id === post.id) setScreen({ kind: 'thread', post });
  }, [screen]);

  const handleLike = useCallback((post: FeedPostType, onlyLike?: boolean) => {
    if (!isSignedIn()) {
      showToast('Откройте ленту в Telegram');
      return;
    }
    if ((onlyLike && post.liked) || (post.status && post.status !== 'visible')) return;
    const liked = !post.liked;
    signal(liked ? 'like' : 'unlike', post);
    haptic(liked ? 'light' : 'select');
    replacePost({ ...post, liked, stats: { ...post.stats, likes: Math.max(0, post.stats.likes + (liked ? 1 : -1)) } });
  }, [replacePost, showToast]);

  /** Follow or stop following the author in Телёнок: their posts are the «Подписки» tab. */
  const handleFollow = useCallback((post: FeedPostType) => {
    if (!isSignedIn()) {
      showToast('Откройте ленту в Telegram');
      return;
    }
    const following = !post.following;
    signal(following ? 'subscribe' : 'unsubscribe', post);
    void flushEvents(); // the «Подписки» tab reads the list from the server
    haptic(following ? 'light' : 'select');
    const authorId = post.author.id;
    const subscriptions = SCOPES.indexOf('subscriptions');
    tabsRef.current = tabsRef.current.map((t, i) => (i === subscriptions && i !== activeTab ? EMPTY_TAB : {
      ...t,
      posts: t.posts.map((p) => (p.author.id === authorId ? { ...p, following } : p)),
    }));
    setTabs(tabsRef.current);
    if (screen.kind === 'thread' && screen.post.author.id === authorId) {
      setScreen({ kind: 'thread', post: { ...screen.post, following } });
    }
    showToast(following ? 'Вы подписаны' : 'Вы отписались');
  }, [activeTab, screen, showToast]);

  const handleOpenChannel = useCallback((post: FeedPostType) => {
    const link = postLink(post) || personUrl(post);
    if (!link) {
      if (!isPersonPost(post)) showToast('Закрытый канал');
      return;
    }
    signal('open_channel', post);
    openMessengerLink(link);
  }, [showToast]);

  const handleOpenComments = useCallback((post: FeedPostType) => {
    signal('open_post', post);
    openScreen({ kind: 'thread', post }, post.stats.comments ? commentsLabel(post.stats.comments) : 'Комментарии');
  }, [openScreen]);

  const handleOpenMedia = useCallback((post: FeedPostType, images: FeedImage[], index: number) => {
    signal('open_media', post);
    if (index >= 0) setViewer({ images, index });
  }, []);

  const handleExpand = useCallback((post: FeedPostType) => signal('expand', post), []);

  const closeViewer = useCallback(() => setViewer(undefined), []);

  const hidePost = useCallback((post: FeedPostType) => {
    signal('not_interested', post);
    haptic('light');
    setHidden(new Set([...hidden, post.id]));
  }, [hidden]);

  const unhidePost = useCallback((post: FeedPostType) => {
    signal('undo_not_interested', post);
    const next = new Set(hidden);
    next.delete(post.id);
    setHidden(next);
  }, [hidden]);

  const sharePost = useCallback((post: FeedPostType) => {
    const link = shareLink(post);
    if (!link) {
      showToast('Закрытый канал');
      return;
    }
    signal('share', post);
    openMessengerLink(link);
  }, [showToast]);

  const removePost = useCallback(async (post: FeedPostType) => {
    try {
      await deletePost(post);
    } catch {
      showToast('Не удалось удалить пост');
      return;
    }
    tabsRef.current = tabsRef.current.map((t) => ({ ...t, posts: t.posts.filter((p) => p.id !== post.id) }));
    setTabs(tabsRef.current);
    if (Array.isArray(mine)) setMine(mine.filter((p) => p.id !== post.id));
    showToast('Пост удалён');
  }, [mine, showToast]);

  const copyLink = useCallback((post: FeedPostType) => {
    const link = postLink(post) || personUrl(post);
    if (!link) return;
    showToast(copyText(link) ? 'Ссылка скопирована' : 'Не удалось скопировать');
  }, [showToast]);

  const report = useCallback(async (post: FeedPostType, reason: ReportReason) => {
    const outcome = await reportPost(post, reason);
    showToast(REPORT_TOAST[outcome]);
    if (outcome === 'received' || outcome === 'already_reported' || outcome === 'gone') {
      tabsRef.current = tabsRef.current.map((t) => ({ ...t, posts: t.posts.filter((p) => p.id !== post.id) }));
      setTabs(tabsRef.current);
      if (screen.kind === 'thread' && screen.post.id === post.id) goBack();
    }
  }, [showToast, screen, goBack]);

  const runAction = useCallback((id: string, post: FeedPostType) => {
    if (id === 'share') sharePost(post);
    else if (id === 'copy') copyLink(post);
    else if (id === 'channel') handleOpenChannel(post);
    else if (id === 'less') hidePost(post);
    else if (id === 'delete') void removePost(post);
    else if (id === 'follow') handleFollow(post);
  }, [sharePost, copyLink, handleOpenChannel, hidePost, removePost, handleFollow]);

  const postActions = (post: FeedPostType) => {
    if (post.own) return [{ id: 'delete', text: 'Удалить пост', isDestructive: true, icon: 'delete' as const }];
    type Action = {
      id: string;
      text: string;
      isDestructive?: boolean;
      icon: 'forward' | 'link' | 'channel' | 'user' | 'close' | 'add' | 'hand-stop' | 'flag';
      isSeparated?: boolean;
    };
    // As the iOS card's menu: share and copy, the channel, follow, then «less» and the report
    const list: Action[] = [];
    if (shareLink(post)) list.push({ id: 'share', text: 'Поделиться', icon: 'forward' });
    if (postLink(post) || personUrl(post)) list.push({ id: 'copy', text: 'Скопировать ссылку', icon: 'link' });
    if (postLink(post)) list.push({ id: 'channel', text: 'Открыть канал', icon: 'channel' });
    else if (personUrl(post)) list.push({ id: 'channel', text: 'Профиль автора', icon: 'user' });
    if (isSignedIn()) {
      list.push(post.following
        ? { id: 'follow', text: 'Отписаться', icon: 'close' }
        : { id: 'follow', text: 'Подписаться', icon: 'add' });
    }
    list.push({ id: 'less', text: 'Не показывать такое', icon: 'hand-stop', isSeparated: list.length > 0 });
    if (isSignedIn()) list.push({ id: 'report', text: 'Пожаловаться', isDestructive: true, icon: 'flag' });
    return list;
  };

  const handleMenu = useCallback((post: FeedPostType) => {
    // The page's own menu, not the messenger's popup: the popup holds three buttons, the card's menu more
    haptic('medium');
    setMenuPost({ post, x: lastPointerRef.current.x, y: lastPointerRef.current.y });
  }, []);

  const handleVisibility = useCallback((post: FeedPostType, position: number, fraction: number) => {
    trackVisibility(post, position, fraction);
  }, []);

  // MARK: writing, my posts, connecting a channel

  const writePost = useCallback(() => {
    haptic('light');
    openMessengerLink(`https://t.me/${BOT}?start=post`);
    closeMiniApp();
  }, []);

  const openMine = useCallback(async () => {
    openScreen({ kind: 'mine' }, 'Мои посты');
    if (!isSignedIn()) {
      setMine([]);
      return;
    }
    setMine('loading');
    try {
      setMine((await fetchMyPosts()).items || []);
    } catch {
      setMine('failed');
    }
  }, [openScreen]);

  useEffect(() => {
    if (initialScreen === 'mine') void openMine();
    else if (initialScreen === 'connect') setTitle('Подключить канал');
  // eslint-disable-next-line react-hooks-static-deps/exhaustive-deps
  }, []);

  // MARK: rendering

  const renderPost = (post: FeedPostType, position: number, isMine = false) => {
    if (hidden.has(post.id)) {
      return (
        <div className="feed-hidden-post feed-post" key={post.id}>
          Таких постов станет меньше
          <button type="button" className="feed-link-button" onClick={() => unhidePost(post)}>Вернуть</button>
        </div>
      );
    }
    return (
      <FeedPost
        key={post.id}
        post={post}
        position={position}
        onLike={handleLike}
        onOpenComments={handleOpenComments}
        onOpenChannel={handleOpenChannel}
        onOpenMedia={handleOpenMedia}
        onMenu={handleMenu}
        onExpand={handleExpand}
        onVisibility={handleVisibility}
        onFollow={isSignedIn() && !isMine ? handleFollow : undefined}
      />
    );
  };

  function renderState(stateTitle: string, text?: string, button?: string, onClick?: () => void) {
    return (
      <div className="feed-state">
        <h3 className="feed-state-title">{stateTitle}</h3>
        {text && <p className="feed-state-text">{text}</p>}
        {button && <Button className="feed-state-button" onClick={onClick}>{button}</Button>}
      </div>
    );
  }

  function renderSubscriptionsEmpty(empty?: FeedEmpty) {
    if (empty?.kind === 'guest') return renderState('Подписки', empty.text);
    if (empty?.kind === 'no_posts') return renderState('Пока тихо', empty.text);
    return renderState(
      'Здесь будут ваши подписки',
      'Нажмите «+» у автора во вкладке «Новое».',
      'Открыть «Новое»',
      () => switchTab(0),
    );
  }

  function renderMineEmpty(empty?: FeedEmpty) {
    if (empty?.kind === 'guest' || !isSignedIn()) {
      return renderState(
        'Войдите, чтобы видеть свои посты',
        'Откройте ленту в Telegram — здесь будут ваши посты со статистикой.',
      );
    }
    return renderState(
      'Здесь будут ваши посты',
      'Посты, которые вы пишете через бота, и посты ваших каналов, подключённых к @telenokapp, — '
      + 'со статистикой: кто прочитал, дочитал, отреагировал.',
      'Подключить канал',
      () => openScreen({ kind: 'connect' }, 'Подключить канал'),
    );
  }

  function renderWeek(week: MineWeek) {
    const a = week.activity;
    const cells: [string, string, boolean?][] = [
      [formatCount(a.impressions), 'показы'],
      [formatCount(a.readers), 'читатели'],
      [`${readPercent(a)}%`, 'дочитали', true],
      [formatCount(a.likes), 'реакции'],
      [formatCount(a.comments), 'комментарии'],
      [formatCount(a.channel_opens + a.shares), 'переходы'],
      [formatCount(a.show_less), '«меньше»'],
      [formatCount(week.posts), 'постов'],
    ];
    return (
      <div className="feed-week" key="week">
        <div className="feed-week-title">{`За ${week.days} дней`}</div>
        <div className="feed-week-grid">
          {cells.map(([value, caption, accent]) => (
            <div className="feed-week-cell">
              <b className={accent ? 'feed-week-accent' : undefined}>{value}</b>
              <span>{caption}</span>
            </div>
          ))}
        </div>
      </div>
    );
  }

  function renderStats(post: FeedPostType, a: PostActivity) {
    const item = (icon: string, value: string, hint: string, accent?: boolean) => (
      <span className={buildClassName('feed-stat', accent && 'feed-stat-accent')} title={hint}>
        <i className={`feed-stat-icon feed-stat-${icon}`} aria-hidden />
        {value}
      </span>
    );
    return (
      <div className="feed-stats" key={`${post.id}-stats`}>
        {item('views', formatCount(a.impressions), 'показы')}
        {item('readers', formatCount(a.readers), 'читатели')}
        {item('read', `${readPercent(a)}%`, 'дочитали', a.readers > 0)}
        {item('likes', formatCount(a.likes), 'реакции')}
        {item('comments', formatCount(a.comments), 'комментарии')}
        {item('opens', formatCount(a.channel_opens + a.shares), 'переходы в канал и репосты')}
        {item('less', formatCount(a.show_less), '«показывать меньше»')}
      </div>
    );
  }

  function renderSkeleton() {
    return [0, 1, 2].map(() => (
      <div className="feed-post feed-skeleton" aria-hidden>
        <div className="feed-skeleton-head">
          <span />
          <div>
            <i />
            <i />
          </div>
        </div>
        <i />
        <i />
        <i />
      </div>
    ));
  }

  /** The topics of the tab's posts in their order, as the iOS chips; the chosen one filters the list. */
  const tabTopics = (posts: FeedPostType[]) => {
    const list: string[] = [];
    posts.forEach((p) => {
      const t = postTopic(p);
      if (t && !list.includes(t)) list.push(t);
    });
    return list;
  };

  const chooseTopic = useCallback((index: number, topic?: string) => {
    haptic('select');
    setTopicOf((list) => list.map((t, i) => (i === index ? topic : t)));
    scrollRef.current?.scrollTo({ top: 0 });
  }, []);

  function renderTopics(topics: string[], chosen?: string) {
    if (!topics.length) return undefined;
    return (
      <TabList
        className="feed-topics"
        tabs={[{ title: 'Все' }, ...topics.map((t) => ({ title: t }))]}
        activeTab={chosen ? topics.indexOf(chosen) + 1 : 0}
        onSwitchTab={(i) => chooseTopic(activeTab, i ? topics[i - 1] : undefined)}
      />
    );
  }

  function renderSourceLink() {
    return (
      <button type="button" className="feed-service feed-source" onClick={() => openExternalLink(SOURCE_URL)}>
        Исходный код
      </button>
    );
  }

  function renderFeedList() {
    const tab = tabs[activeTab];
    const scope = SCOPES[activeTab];
    const topics = tabTopics(tab.posts);
    const topic = topicOf[activeTab] && topics.includes(topicOf[activeTab]) ? topicOf[activeTab] : undefined;
    const posts = topic ? tab.posts.filter((p) => postTopic(p) === topic) : tab.posts;
    let footer;
    if (tab.error === 'unavailable') {
      footer = renderState('Подписки скоро появятся');
    } else if (tab.error === 'failed' && !tab.posts.length) {
      footer = renderState(
        'Не удалось загрузить ленту',
        'Проверьте соединение.',
        'Повторить',
        () => restart(activeTab),
      );
    } else if (tab.error === 'failed') {
      footer = (
        <button type="button" className="feed-service" onClick={() => loadMore(activeTab)}>
          Не загрузилось. Повторить
        </button>
      );
    } else if (tab.isDone && !tab.posts.length) {
      footer = scope === 'subscriptions'
        ? renderSubscriptionsEmpty(tab.empty)
        : scope === 'mine' ? renderMineEmpty(tab.empty) : renderState(
          'Лента пока пуста',
          'Напишите первый пост — его увидят читатели Телёнка.',
          'Написать пост',
          writePost,
        );
    } else if (tab.isDone && scope !== 'mine') {
      footer = <div className="feed-service">Вы посмотрели всё новое</div>;
    } else if (tab.isDone && variant === 'miniapp') {
      // The Mini App's header has no menu (as the iOS feed): connecting a channel is here, under the reader's posts
      footer = (
        <button
          type="button"
          className="feed-service feed-service-link"
          onClick={() => openScreen({ kind: 'connect' }, 'Подключить канал')}
        >
          Подключить канал
        </button>
      );
    } else if (tab.isLoading && !tab.posts.length) {
      footer = renderSkeleton();
    } else if (tab.isLoading) {
      footer = <div className="feed-loading"><Spinner color="gray" /></div>;
    }

    return (
      <InfiniteScroll
        ref={scrollRef}
        key={scope}
        className="feed-scroll custom-scroll"
        items={posts}
        itemSelector=".feed-post"
        preloadBackwards={0}
        sensitiveArea={1200}
        noFastList
        onLoadMore={({ direction }) => {
          if (direction === LoadMoreDirection.Backwards) void loadMore(activeTab);
        }}
      >
        <div className="feed-list">
          {scope === 'mine' && tab.week && tab.posts.length > 0 && !topic && renderWeek(tab.week)}
          {scope === 'mine'
            ? posts.flatMap((p, i) => [renderPost(p, i, true), p.activity && renderStats(p, p.activity)])
            : posts.map((p, i) => renderPost(p, i))}
          {footer}
          {scope === 'mine' && tab.isDone && variant === 'miniapp' && renderSourceLink()}
        </div>
      </InfiniteScroll>
    );
  }

  function renderThread(post: FeedPostType) {
    return (
      <div className="feed-scroll custom-scroll" ref={scrollRef}>
        <div className="feed-list">
          <FeedPost
            post={post}
            position={0}
            isFull
            noComments
            onLike={handleLike}
            onOpenComments={handleOpenComments}
            onOpenChannel={handleOpenChannel}
            onOpenMedia={handleOpenMedia}
            onMenu={handleMenu}
            onExpand={handleExpand}
          />
          <FeedComments post={post} onTitle={setTitle} />
        </div>
      </div>
    );
  }

  function renderMine() {
    let content;
    if (mine === 'loading' || mine === undefined) {
      content = <div className="feed-loading"><Spinner color="gray" /></div>;
    } else if (mine === 'failed') {
      content = renderState(
        'Не удалось загрузить',
        'Проверьте соединение и попробуйте ещё раз.',
        'Повторить',
        openMine,
      );
    } else if (!isSignedIn()) {
      content = renderState('Мои посты', 'Откройте ленту в Телёнке, чтобы видеть свои посты.');
    } else if (!mine.length) {
      content = renderState(
        'Вы ещё ничего не написали',
        'Пришлите пост боту — его увидят все читатели Телёнка.',
        'Написать пост',
        writePost,
      );
    } else {
      content = mine.map((p, i) => renderPost(p, i));
    }
    return <div className="feed-scroll custom-scroll" ref={scrollRef}><div className="feed-list">{content}</div></div>;
  }

  function renderConnect() {
    const step = (n: number, text: string) => (
      <li className="feed-step">
        <span className="feed-step-n">{n}</span>
        <span>{text}</span>
      </li>
    );
    return (
      <div className="feed-scroll custom-scroll" ref={scrollRef}>
        <div className="feed-list">
          <div className="feed-page-card">
            <h3 className="feed-state-title">Посты вашего канала — в ленте Телёнка</h3>
            <p className="feed-state-text">
              Новые посты канала будут появляться в ленте сами, с реакциями и комментариями.
            </p>
            <ol className="feed-steps">
              {step(1, 'Нажмите «Добавить бота в канал» и выберите свой канал.')}
              {step(
                2,
                `Бот @${BOT} станет администратором. Права можно снять все — боту достаточно читать посты.`,
              )}
              {step(3, 'Хотите комментарии в ленте — добавьте бота и в группу обсуждения канала.')}
            </ol>
            <Button onClick={() => openMessengerLink(`https://t.me/${BOT}?startchannel&admin=post_messages`)}>
              Добавить бота в канал
            </Button>
            <Button
              color="translucent"
              className="feed-plain-button"
              onClick={() => openMessengerLink(`https://t.me/${BOT}?start=connect`)}
            >
              Написать боту
            </Button>
            <p className="feed-page-note">
              Бот напишет, когда канал подключится. Отключить — уберите его из администраторов.
            </p>
          </div>
        </div>
      </div>
    );
  }

  const MenuTrigger = useCallback(({ onTrigger, isOpen }: { onTrigger: () => void; isOpen?: boolean }) => (
    <Button
      round
      size="smaller"
      color="translucent"
      className={isOpen ? 'active' : undefined}
      onClick={onTrigger}
      ariaLabel="Меню"
    >
      <i className="icon icon-more" />
    </Button>
  ), []);

  const showBack = isAway && !hasNativeBack;
  const showClose = !isAway && Boolean(onClose);

  return (
    <div
      ref={rootRef}
      className={buildClassName('TelenokFeed', `feed-${variant}`)}
      onPointerDownCapture={(e: React.PointerEvent) => {
        lastPointerRef.current = { x: e.clientX, y: e.clientY };
      }}
    >
      <div className="feed-header">
        {(showBack || showClose) && (
          <Button round size="smaller" color="translucent" onClick={goBack} ariaLabel="Назад">
            <i className={buildClassName('icon', showBack ? 'icon-arrow-left' : 'icon-close')} />
          </Button>
        )}
        {screen.kind === 'feed' && variant !== 'miniapp' && (
          <DropdownMenu className="feed-menu" trigger={MenuTrigger} positionX="left" autoClose>
            <MenuItem icon="channel" onClick={() => openScreen({ kind: 'connect' }, 'Подключить канал')}>
              Подключить канал
            </MenuItem>
            <MenuItem
              icon="reload"
              onClick={() => {
                scrollRef.current?.scrollTo({ top: 0 });
                restart(activeTab);
              }}
            >
              Обновить
            </MenuItem>
          </DropdownMenu>
        )}
        {screen.kind === 'feed' ? (
          <div className="feed-switch">
            <TabList
              className="feed-tabs"
              tabs={TABS}
              activeTab={activeTab}
              stretched
              onSwitchTab={(i) => {
                haptic('select');
                switchTab(i);
              }}
            />
          </div>
        ) : <h3 className="feed-title">{title}</h3>}
        {screen.kind === 'feed' && (
          <button type="button" className="feed-compose" onClick={writePost} aria-label="Написать пост">
            <i className="icon icon-edit" />
          </button>
        )}
        {screen.kind === 'feed' && renderTopics(tabTopics(tabs[activeTab].posts), topicOf[activeTab])}
      </div>
      <div className="feed-body">
        {screen.kind === 'feed' && (
          <div ref={pullRef} className={buildClassName('feed-pull', isRefreshing && 'is-refreshing')} aria-hidden>
            {isRefreshing
              ? <Spinner color="gray" className="feed-pull-spinner" />
              : <i className="icon icon-arrow-down" />}
          </div>
        )}
        {screen.kind === 'feed' && renderFeedList()}
        {screen.kind === 'thread' && renderThread(screen.post)}
        {screen.kind === 'mine' && renderMine()}
        {screen.kind === 'connect' && renderConnect()}
      </div>
      {menuPost && (
        <Menu
          isOpen
          anchor={{ x: menuPost.x, y: menuPost.y }}
          getTriggerElement={getMenuRoot}
          getRootElement={getMenuRoot}
          getMenuElement={getMenuElement}
          getLayout={getMenuLayout}
          className="feed-post-menu"
          autoClose
          withPortal
          onClose={() => {
            // «Пожаловаться» and «Назад» swap the items; the menu stays
            if (menuSwitchRef.current) menuSwitchRef.current = false;
            else setMenuPost(undefined);
          }}
        >
          {menuPost.isReport ? [
            <MenuItem
              icon="arrow-left"
              onClick={() => {
                menuSwitchRef.current = true;
                setMenuPost({ ...menuPost, isReport: false });
              }}
            >
              Назад
            </MenuItem>,
            <MenuSeparator />,
            ...REPORT_REASONS.map((r) => (
              <MenuItem onClick={() => void report(menuPost.post, r.id)}>{r.text}</MenuItem>
            )),
          ] : postActions(menuPost.post).flatMap((a) => [
            'isSeparated' in a && a.isSeparated && <MenuSeparator />,
            <MenuItem
              icon={a.icon}
              destructive={a.isDestructive}
              onClick={() => {
                if (a.id !== 'report') {
                  runAction(a.id, menuPost.post);
                  return;
                }
                menuSwitchRef.current = true;
                setMenuPost({ ...menuPost, isReport: true });
              }}
            >
              {a.text}
            </MenuItem>,
          ])}
        </Menu>
      )}
      {viewer && <FeedViewer images={viewer.images} index={viewer.index} onClose={closeViewer} />}
      {toast && <div className="feed-toast" role="status">{toast}</div>}
    </div>
  );
};

export default memo(Feed);
