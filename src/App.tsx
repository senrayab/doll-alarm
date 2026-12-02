// 앱 뼈대 — 화면 이동, 하단 탭, 안내 메시지, 서비스 워커 메시지 처리
import { Bell, House, Images, RefreshCw, Settings as SettingsIcon, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { UnauthorizedError } from './api/client';
import { unreadCount } from './db/inbox';
import { getWatch } from './db/local';
import { emit, useLive } from './data/events';
import { cleanupTestJob, refreshWatch, syncQueueSessions } from './data/watches';
import { match, navigate, useLocation } from './lib/router';
import { usePullToRefresh } from './lib/pullToRefresh';
import { reloadToUpdate, useAutoApplyOnReturn, useJustUpdated, useUpdateAvailable } from './lib/update';
import { loadPushState } from './push/store';
import { syncAllHolidays } from './data/siteEvents';
import Alerts from './screens/Alerts';
import Home from './screens/Home';
import Photos from './screens/Photos';
import Settings from './screens/Settings';
import SiteDetail from './screens/SiteDetail';
import SiteForm from './screens/SiteForm';
import WatchDetail from './screens/WatchDetail';
import WatchNew from './screens/WatchNew';

type Toast = { id: number; text: string; kind: 'err' | 'info' };

const TABS = [
  { path: '/', label: '홈', Icon: House },
  { path: '/photos', label: '내 인형', Icon: Images },
  { path: '/alerts', label: '알림', Icon: Bell },
  { path: '/settings', label: '설정', Icon: SettingsIcon },
] as const;

export default function App({ onLocked }: { onLocked: () => void }) {
  const { path, query } = useLocation();
  const [toasts, setToasts] = useState<Toast[]>([]);
  const seq = useRef(0);
  const unread = useLive(unreadCount, ['inbox']);
  const update = useUpdateAvailable();
  const justUpdated = useJustUpdated();
  const [hideUpdate, setHideUpdate] = useState(false);
  useAutoApplyOnReturn(!!update);
  const { pull, ready } = usePullToRefresh(reloadToUpdate);
  const [showDone, setShowDone] = useState(true);
  useEffect(() => {
    if (!justUpdated) return;
    const t = setTimeout(() => setShowDone(false), 6000);
    return () => clearTimeout(t);
  }, [justUpdated]);

  const toast = useCallback((text: string, kind: Toast['kind'] = 'info') => {
    const id = ++seq.current;
    setToasts((t) => [...t, { id, text, kind }].slice(-3));
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === 'err' ? 5000 : 3000);
  }, []);

  const onError = useCallback(
    (e: unknown) => {
      if (e instanceof UnauthorizedError) return onLocked();
      toast(e instanceof Error ? e.message : String(e), 'err');
    },
    [onLocked, toast],
  );

  useEffect(() => {
    loadPushState();
    cleanupTestJob().catch(() => {});
    syncAllHolidays().catch(() => {});
    syncQueueSessions().catch(() => {});
    if (!('serviceWorker' in navigator)) return;
    const onMsg = (e: MessageEvent) => {
      if (e.data?.type === 'push') {
        emit('inbox');
        const jobId = e.data.payload?.jobId as string | undefined;
        if (jobId) getWatch(jobId).then((w) => w && refreshWatch(w).catch(() => {}));
      }
      if (e.data?.type === 'navigate') {
        const u = new URL(e.data.url, location.origin);
        navigate(u.pathname + u.search);
      }
    };
    navigator.serviceWorker.addEventListener('message', onMsg);
    return () => navigator.serviceWorker.removeEventListener('message', onMsg);
  }, []);

  let screen: ReactNode;
  let p: Record<string, string> | null;
  if (path === '/') screen = <Home onError={onError} />;
  else if (path === '/sites') screen = <Home onError={onError} />; // 예전 사이트 메뉴 주소 → 홈
  else if (path === '/sites/new') screen = <SiteForm next={query.get('next')} onError={onError} />;
  else if ((p = match('/sites/:id/edit', path))) screen = <SiteForm key={p.id} id={p.id} onError={onError} />;
  else if ((p = match('/sites/:id', path))) screen = <SiteDetail key={p.id} id={p.id} onError={onError} onInfo={(m) => toast(m)} />;
  else if (path === '/watch/new') screen = <WatchNew siteId={query.get('site')} typeKind={query.get('type')} onError={onError} />;
  else if ((p = match('/watch/:id', path))) screen = <WatchDetail key={p.id} id={p.id} onError={onError} onInfo={(m) => toast(m)} />;
  else if (path === '/photos') screen = <Photos onError={onError} onInfo={(m) => toast(m)} />;
  else if (path === '/alerts') screen = <Alerts />;
  else if (path === '/settings') screen = <Settings onError={onError} onInfo={(m) => toast(m)} onLocked={onLocked} />;
  else screen = <Home onError={onError} />;

  // 홈 = 사이트 목록이라 사이트·모니터링 화면도 홈 탭으로
  const tabActive = (t: string) => (t === '/' ? path === '/' || path.startsWith('/watch') || path.startsWith('/sites') : path.startsWith(t));

  return (
    <div className="app shell">
      {pull > 0 && (
        <div className="ptr" style={{ height: pull }} aria-hidden>
          <span className={`ptr-icon ${ready ? 'ready' : ''}`} style={{ transform: `rotate(${pull * 3}deg)` }}>
            <RefreshCw size={18} />
          </span>
          <small>{ready ? '놓으면 새로고침' : '당겨서 새로고침'}</small>
        </div>
      )}
      {screen}
      <div className="toasts" aria-live="polite">
        {update && !hideUpdate && (
          <div className="update-toast" role="button" tabIndex={0} onClick={reloadToUpdate} onKeyDown={(e) => e.key === 'Enter' && reloadToUpdate()}>
            <div className="ut-text">
              <b>새 버전이 나왔어요</b>
              <small>· 당겨서 새로고침</small>
            </div>
            <button
              className="ut-close"
              onClick={(e) => {
                e.stopPropagation();
                setHideUpdate(true);
              }}
              aria-label="닫기"
            >
              <X size={14} />
            </button>
          </div>
        )}
        {justUpdated && showDone && !update && (
          <div className="update-toast done">
            <div className="ut-text">
              <b>최신 버전으로 업데이트됐어요</b>
            </div>
            <button className="ut-close" onClick={() => setShowDone(false)} aria-label="닫기">
              <X size={14} />
            </button>
          </div>
        )}
        {toasts.map((t) => (
          <div key={t.id} className={`toast ${t.kind}`}>
            {t.text}
          </div>
        ))}
      </div>
      <nav className="tabbar">
        {TABS.map(({ path: tp, label, Icon }) => (
          <button key={tp} className={tabActive(tp) ? 'active' : ''} onClick={() => navigate(tp)} aria-current={tabActive(tp) ? 'page' : undefined}>
            <span className="tab-icon">
              <Icon size={22} aria-hidden />
              {tp === '/alerts' && !!unread && <span className="badge">{unread > 99 ? '99+' : unread}</span>}
            </span>
            {label}
          </button>
        ))}
      </nav>
    </div>
  );
}
