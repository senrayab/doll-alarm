// 내 인형 — 산 인형 스크린샷을 사이트별로 모아 보기 (사진은 휴대폰에만)
import { Archive, ArrowLeftRight, CalendarDays, Check, ImageUp, ChevronLeft, ChevronRight, Columns3, Columns4, Gift, HandCoins, Heart, ImagePlus, Store, Trash2, X } from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { getSetting, listSites, type Site } from '../db/local';
import { listPhotos, STATUS_LABEL, type Photo, type PhotoStatus } from '../db/photos';
import { useLive } from '../data/events';
import { addPhotos, addTradePhoto, deletePhoto, replacePhoto, fmtBytes, localDate, movePhoto, setPhotoChecked, setPhotoDate, setPhotoStatus } from '../data/photos';
import { Empty, Header } from '../ui/parts';
import { navigate } from '../lib/router';
import { Sheet } from '../ui/TypeList';

const ETC = '__etc';
/** 썸네일 라벨 — 교환은 악수, 양도는 눈물 */
const STATUS_EMOJI: Record<PhotoStatus, string> = { traded: '🤝', given: '🥲', gifted: '🎁' };
type Filter = 'all' | string;

/** Blob → 화면용 주소 (안 보이게 되면 정리) */
function useBlobUrl(b: Blob | undefined) {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    if (!b) return;
    const u = URL.createObjectURL(b);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [b]);
  return url;
}

function Thumb({ p, onOpen }: { p: Photo; onOpen: () => void }) {
  const url = useBlobUrl(p.thumb);
  return (
    <button className={`ph-thumb ${p.status === 'given' ? 'is-given' : ''}`} onClick={onOpen} aria-label="사진 크게 보기">
      {url && <img src={url} alt="" loading="lazy" decoding="async" draggable={false} />}
      {p.checked && (
        <span className="ph-check" aria-label="체크함">
          <Check size={12} strokeWidth={3.2} />
        </span>
      )}
      {p.status ? (
        <span className={`ph-badge ${p.status}`}>
          <span className="ph-emoji" aria-hidden>
            {STATUS_EMOJI[p.status]}
          </span>
          {STATUS_LABEL[p.status]}
        </span>
      ) : (
        p.tradedFrom && (
          <span className="ph-badge got" aria-label="교환으로 받음">
            <ArrowLeftRight size={11} />
          </span>
        )
      )}
    </button>
  );
}

// 보던 목록·사이트 탭·위치 — 앱이 새로 고쳐져도(업데이트, 당겨서 새로고침, 다른 앱 다녀오기) 그대로
type ViewMemo = Record<string, { y: number; filter: Filter }>;
type ViewState = { sent: boolean; filter: Filter; y: number; memo: ViewMemo };
const VIEW_KEY = 'photoView';
const readView = (): ViewState | null => {
  try {
    const v = JSON.parse(sessionStorage.getItem(VIEW_KEY) ?? 'null');
    return v && typeof v.filter === 'string' ? v : null;
  } catch {
    return null;
  }
};
const saveView = (v: ViewState) => {
  try {
    sessionStorage.setItem(VIEW_KEY, JSON.stringify(v));
  } catch {
    // 저장 못 해도 지금 화면은 그대로
  }
};

const readCols = () => {
  try {
    return localStorage.getItem('photoCols') === '4' ? 4 : 3;
  } catch {
    return 3;
  }
};

export default function Photos({ onError, onInfo }: { onError: (e: unknown) => void; onInfo: (m: string) => void }) {
  const photos = useLive(listPhotos, ['photos']);
  const rawSites = useLive(listSites, ['sites']);
  const [order, setOrder] = useState<string[] | null>(null);
  const [lastBackup, setLastBackup] = useState<{ at: number; photos: number } | null>();
  useEffect(() => {
    getSetting<string[]>('siteOrder').then((o) => setOrder(o ?? null));
    getSetting<{ at: number; photos: number }>('lastBackup').then((b) => setLastBackup(b ?? null));
  }, []);
  // 백업 뒤로 사진이 늘었고 일주일이 지났으면 작게 알려 줌
  const backupOld =
    lastBackup !== undefined &&
    !!photos?.length &&
    (lastBackup ? photos.length > lastBackup.photos && Date.now() - lastBackup.at > 7 * 86400000 : photos.length >= 5);
  // 홈과 같은 순서
  const sites = useMemo(() => {
    const list = [...(rawSites ?? [])];
    if (order) list.sort((a, b) => (order.indexOf(a.id) + 1 || 1e9) - (order.indexOf(b.id) + 1 || 1e9));
    return list;
  }, [rawSites, order]);
  const siteIds = new Set(sites.map((s) => s.id));
  const keyOf = (p: Photo) => (p.siteId && siteIds.has(p.siteId) ? p.siteId : ETC);

  const [saved] = useState(readView);
  const [filter, setFilter] = useState<Filter>(saved?.filter ?? 'all');
  const [cols, setColsState] = useState<3 | 4>(readCols);
  const setCols = (n: 3 | 4) => {
    setColsState(n);
    try {
      localStorage.setItem('photoCols', String(n));
    } catch {
      // 저장 못 해도 이번에는 적용
    }
  };
  const [adding, setAdding] = useState(false);
  // 위 버튼이 스크롤로 가려지면 오른쪽 위에 추가 버튼을 띄움
  const [floating, setFloating] = useState(false);
  useEffect(() => {
    const onScroll = () => {
      setFloating(window.scrollY > 90);
      if (!pendingY.current) lastY.current = window.scrollY;
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);
  const [openId, setOpenId] = useState<string | null>(null);
  // 가지고 있는 인형 / 교환·양도·선물로 떠나보낸 인형
  const [sent, setSent] = useState(saved?.sent ?? false);
  const segRef = useRef<HTMLDivElement>(null);
  // 목록마다 보던 위치·사이트 탭을 기억 (떠 있는 버튼으로 오가도 보던 곳으로)
  const memo = useRef<ViewMemo>(saved?.memo ?? {});
  const restoreY = useRef<number | null>(null);
  // 새로 열렸을 때 보던 위치로 — 사진을 다 읽은 뒤 한 번
  const pendingY = useRef(saved?.y ?? 0);
  // 마지막으로 본 위치 (다른 탭으로 갈 때 맨 위로 올라가기 전 값)
  const lastY = useRef(saved?.y ?? 0);
  useLayoutEffect(() => {
    if (!photos || !pendingY.current) return;
    window.scrollTo({ top: pendingY.current });
    pendingY.current = 0;
  }, [photos]);
  // 지금 보는 상태를 저장 — 바꿀 때, 화면을 떠날 때, 앱이 가려질 때
  const view = useRef({ sent, filter });
  view.current = { sent, filter };
  const persist = () => saveView({ ...view.current, y: lastY.current, memo: memo.current });
  useEffect(() => {
    if (!pendingY.current) persist();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sent, filter]);
  useEffect(() => {
    const onHide = () => document.visibilityState === 'hidden' && persist();
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', persist);
    return () => {
      persist();
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', persist);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  /** 가지고 있어요 ↔ 떠나보낸 — 전에 보던 위치로, 처음이면 목록 맨 위로 */
  const switchBox = (v: boolean) => {
    if (v === sent) return;
    memo.current[String(sent)] = { y: window.scrollY, filter };
    const back = memo.current[String(v)];
    setSent(v);
    setFilter(back?.filter ?? 'all');
    restoreY.current = back ? back.y : segRef.current ? segRef.current.getBoundingClientRect().top + window.scrollY - 12 : 0;
  };
  // 목록이 바뀐 화면이 그려진 뒤에 위치를 옮김
  useLayoutEffect(() => {
    if (restoreY.current == null) return;
    window.scrollTo({ top: restoreY.current });
    restoreY.current = null;
  }, [sent]);
  const sentCount = (photos ?? []).filter((p) => p.status).length;
  useEffect(() => {
    if (sent && photos && !sentCount) setSent(false);
  }, [sent, photos, sentCount]);
  const inBox = (photos ?? []).filter((p) => !!p.status === sent);

  const counts = new Map<string, number>();
  for (const p of inBox) counts.set(keyOf(p), (counts.get(keyOf(p)) ?? 0) + 1);
  const tabs = [
    ...sites.filter((s) => counts.get(s.id)).map((s) => ({ key: s.id, name: s.name })),
    ...(counts.get(ETC) ? [{ key: ETC, name: '기타' }] : []),
  ];
  // 고른 사이트 사진이 모두 지워지면 전체로
  useEffect(() => {
    if (filter !== 'all' && photos && !counts.get(filter)) setFilter('all');
  });
  const shown = inBox.filter((p) => filter === 'all' || keyOf(p) === filter);
  const siteName = (p: Photo) => sites.find((s) => s.id === keyOf(p))?.name ?? '기타';

  return (
    <>
      <Header
        title="내 인형"
        sub={photos?.length ? `가지고 있는 인형 ${photos.length - sentCount}${sentCount ? ` • 떠나보낸 인형 ${sentCount}` : ''}` : '산 인형 사진 모아 보기'}
        right={
          <>
            {!!photos?.length && (
              <button className="round-btn" onClick={() => setCols(cols === 3 ? 4 : 3)} aria-label={`한 줄에 ${cols === 3 ? 4 : 3}개씩 보기`}>
                {cols === 3 ? <Columns4 size={20} /> : <Columns3 size={20} />}
              </button>
            )}
            <button className="round-btn" onClick={() => setAdding(true)} aria-label="사진 올리기">
              <ImagePlus size={21} />
            </button>
          </>
        }
      />
      {/* 스크롤하면 오른쪽 위에 떠 있는 버튼들: 사진 올리기 + (떠나보낸 인형이 있으면) 목록 바꾸기 — 위에서부터 차례로 내려옴 */}
      {!!photos?.length && (
        <div className={`ph-fabs ${floating ? 'show' : ''}`} aria-hidden={!floating}>
          <button className="ph-fab add" style={{ '--i': 0 } as CSSProperties} onClick={() => setAdding(true)} aria-label="사진 올리기" tabIndex={floating ? 0 : -1}>
            <ImagePlus size={21} />
          </button>
          {sentCount > 0 &&
            [false, true].map((v, k) => (
              <button
                key={String(v)}
                className="ph-fab seg"
                style={{ '--i': k + 1 } as CSSProperties}
                aria-pressed={sent === v}
                aria-label={v ? '떠나보낸 인형 보기' : '가지고 있는 인형 보기'}
                tabIndex={floating ? 0 : -1}
                onClick={() => switchBox(v)}
              >
                {v ? <ArrowLeftRight size={19} /> : <Heart size={19} />}
              </button>
            ))}
        </div>
      )}
      <main className="page photos-page">
        {photos === undefined ? null : photos.length === 0 ? (
          <Empty emoji="🧸" title="아직 올린 사진이 없어요">
            <p>산 인형 스크린샷을 올려 두면 사이트별로 모아 볼 수 있어요. 사진은 이 휴대폰에만 저장돼요.</p>
            <button className="primary" onClick={() => setAdding(true)}>
              <ImagePlus size={18} aria-hidden /> 사진 올리기
            </button>
          </Empty>
        ) : (
          <>
            {sentCount > 0 && (
              <div className="ph-seg" role="tablist" ref={segRef}>
                <button role="tab" aria-selected={!sent} onClick={() => (setSent(false), setFilter('all'))}>
                  <Heart size={14} aria-hidden /> 가지고 있어요 <small className="num">{photos.length - sentCount}</small>
                </button>
                <button role="tab" aria-selected={sent} onClick={() => (setSent(true), setFilter('all'))}>
                  <ArrowLeftRight size={14} aria-hidden /> 떠나보낸 <small className="num">{sentCount}</small>
                </button>
              </div>
            )}
            {tabs.length > 0 && (
              <div className="ph-tabs" role="tablist">
                <button role="tab" aria-selected={filter === 'all'} className="ph-tab" onClick={() => setFilter('all')}>
                  전체 <small className="num">{inBox.length}</small>
                </button>
                {tabs.map((t) => (
                  <button key={t.key} role="tab" aria-selected={filter === t.key} className="ph-tab" onClick={() => setFilter(t.key)}>
                    {t.name} <small className="num">{counts.get(t.key)}</small>
                  </button>
                ))}
              </div>
            )}
            {!shown.length && <p className="hint page-hint">{sent ? '떠나보낸 인형이 없어요.' : '모두 떠나보냈어요.'}</p>}
            {backupOld && (
              <button className="ph-backup" onClick={() => navigate('/settings')}>
                <Archive size={14} aria-hidden /> {lastBackup ? '마지막 백업 뒤로 사진이 늘었어요' : '사진을 백업해 두면 휴대폰을 바꿔도 안전해요'} · <u>백업하기</u>
              </button>
            )}
            <div className={`ph-grid cols-${cols}`}>
              {shown.map((p) => (
                <Thumb key={p.id} p={p} onOpen={() => setOpenId(p.id)} />
              ))}
            </div>
          </>
        )}
      </main>

      {adding && (
        <AddSheet
          sites={sites}
          initial={filter === 'all' || filter === ETC ? null : filter}
          onClose={() => setAdding(false)}
          onDone={(siteId, r) => {
            setAdding(false);
            if (siteId && filter !== 'all' && filter !== siteId) setFilter(siteId);
            if (!r.saved) return onError(new Error('사진을 읽지 못했어요. 그림 파일인지 확인해 주세요.'));
            onInfo(`사진 ${r.saved}장 저장 · ${fmtBytes(r.before)} → ${fmtBytes(r.after)}${r.failed ? ` (${r.failed}장 건너뜀)` : ''}`);
          }}
          onError={onError}
        />
      )}
      {openId && (
        <Viewer
          list={shown}
          all={photos ?? []}
          id={openId}
          sites={sites}
          siteName={siteName}
          onChange={setOpenId}
          onClose={() => setOpenId(null)}
          onError={onError}
        />
      )}
    </>
  );
}

/** 사이트 고르기 칩 (기타 포함) */
function SitePick({ sites, value, onChange }: { sites: Site[]; value: string | null; onChange: (v: string | null) => void }) {
  return (
    <div className="chips">
      {sites.map((s) => (
        <button key={s.id} type="button" role="radio" aria-checked={value === s.id} className="chip" onClick={() => onChange(s.id)}>
          {s.name}
        </button>
      ))}
      <button type="button" role="radio" aria-checked={value === null} className="chip" onClick={() => onChange(null)}>
        기타
      </button>
    </div>
  );
}

function AddSheet({
  sites,
  initial,
  onClose,
  onDone,
  onError,
}: {
  sites: Site[];
  initial: string | null;
  onClose: () => void;
  onDone: (siteId: string | null, r: Awaited<ReturnType<typeof addPhotos>>) => void;
  onError: (e: unknown) => void;
}) {
  const [siteId, setSiteId] = useState<string | null>(initial ?? sites[0]?.id ?? null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const input = useRef<HTMLInputElement>(null);

  const pick = async (files: File[]) => {
    if (!files.length) return;
    setProgress({ done: 0, total: files.length });
    try {
      const r = await addPhotos(files, siteId, (done) => setProgress({ done, total: files.length }));
      onDone(siteId, r);
    } catch (e) {
      setProgress(null);
      onError(e);
    }
  };

  return (
    <Sheet title="사진 올리기" onClose={progress ? () => {} : onClose}>
      <div className="field">
        <span>어느 사이트에서 샀나요?</span>
        <SitePick sites={sites} value={siteId} onChange={setSiteId} />
      </div>
      <p className="hint">
        <Store size={14} aria-hidden />
        <span>여러 장을 한 번에 고를 수 있어요. 용량을 줄여(webp) 이 휴대폰에만 저장해요.</span>
      </p>
      <input
        ref={input}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          e.target.value = '';
          pick(files);
        }}
      />
      <button className="primary" disabled={!!progress} onClick={() => input.current?.click()}>
        <ImagePlus size={18} aria-hidden />
        {progress ? `줄이는 중… ${progress.done}/${progress.total}` : '사진 고르기'}
      </button>
    </Sheet>
  );
}

/** 교환 짝 사진 — 크게 보기 구석에 작게 */
function PairInset({ p, label, onOpen }: { p: Photo; label: string; onOpen: () => void }) {
  const url = useBlobUrl(p.thumb);
  return (
    <button className="pv-inset" onClick={onOpen} aria-label={`${label} 사진 보기`}>
      {url && <img src={url} alt="" draggable={false} />}
      <span>
        <ArrowLeftRight size={10} aria-hidden /> {label}
      </span>
    </button>
  );
}

function Viewer({
  list: initial,
  all,
  id,
  sites,
  siteName,
  onChange,
  onClose,
  onError,
}: {
  list: Photo[];
  all: Photo[];
  id: string;
  sites: Site[];
  siteName: (p: Photo) => string;
  onChange: (id: string) => void;
  onClose: () => void;
  onError: (e: unknown) => void;
}) {
  // 열었을 때의 목록을 기억 — 보다가 교환·양도·선물 표시나 사이트를 바꿔도 이 목록에 머물고, 닫으면 보던 목록 그대로
  const [ids, setIds] = useState(() => new Set(initial.map((x) => x.id)));
  const list = all.filter((x) => ids.has(x.id));
  const show = (x: Photo) => {
    setIds((cur) => new Set(cur).add(x.id));
    onChange(x.id);
  };
  const i = list.findIndex((x) => x.id === id);
  const p = list[i];
  const url = useBlobUrl(p?.blob);
  const [moving, setMoving] = useState(false);
  const [marking, setMarking] = useState(false);
  // 날짜 바꾸기 (날짜 글자를 누르면)
  const [dating, setDating] = useState<string | null>(null);
  const [tradeBusy, setTradeBusy] = useState(false);
  const tradeInput = useRef<HTMLInputElement>(null);
  const replaceInput = useRef<HTMLInputElement>(null);
  const [replacing, setReplacing] = useState(false);
  const swipe = useRef<{ x: number; y: number } | null>(null);

  // 뒤로 가기로 닫기
  useEffect(() => {
    history.pushState({ viewer: true }, '');
    const onPop = () => onClose();
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const close = () => history.back();

  if (!p) return null;
  // 교환 짝 사진 (보낸 ↔ 받은)
  const pairId = p.tradedFrom ?? p.tradedTo;
  const pair = pairId ? all.find((x) => x.id === pairId) : undefined;
  const pickTrade = async (f: File | undefined) => {
    if (!f) return;
    setTradeBusy(true);
    try {
      const got = await addTradePhoto(p, f);
      setMarking(false);
      show(got);
    } catch (e) {
      onError(e);
    } finally {
      setTradeBusy(false);
    }
  };

  const go = (d: number) => {
    const n = list[i + d];
    if (n) onChange(n.id);
  };
  const date = new Date(p.takenAt).toLocaleDateString('ko-KR', { year: 'numeric', month: 'long', day: 'numeric' });

  return (
    <div className="ph-viewer" role="dialog" aria-modal="true" aria-label="사진 보기">
      <div className="pv-bar">
        <button className="pv-btn" onClick={close} aria-label="닫기">
          <X size={22} />
        </button>
        <span className="num pv-count">
          {i + 1} / {list.length}
        </span>
        <div className="pv-actions">
        <input
          ref={replaceInput}
          type="file"
          accept="image/*"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (!f) return;
            setReplacing(true);
            replacePhoto(p, f)
              .catch(onError)
              .finally(() => setReplacing(false));
          }}
        />
        <button className="pv-btn" disabled={replacing} onClick={() => replaceInput.current?.click()} aria-label="사진 바꾸기">
          <ImageUp size={20} />
        </button>
        <button
          className="pv-btn"
          aria-label="사진 삭제"
          onClick={() => {
            if (!confirm('이 사진을 지울까요?')) return;
            const next = list[i + 1] ?? list[i - 1];
            deletePhoto(p.id)
              .then(() => (next ? onChange(next.id) : close()))
              .catch(onError);
          }}
        >
          <Trash2 size={20} />
        </button>
        </div>
      </div>
      <div
        className="pv-scroll"
        onPointerDown={(e) => (swipe.current = { x: e.clientX, y: e.clientY })}
        onPointerUp={(e) => {
          const s = swipe.current;
          swipe.current = null;
          if (!s) return;
          const dx = e.clientX - s.x;
          if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(e.clientY - s.y) * 1.5) go(dx < 0 ? 1 : -1);
        }}
      >
        {url && <img src={url} alt="" draggable={false} />}
      </div>
      {i > 0 && (
        <button className="pv-nav prev" onClick={() => go(-1)} aria-label="이전 사진">
          <ChevronLeft size={22} />
        </button>
      )}
      {i < list.length - 1 && (
        <button className="pv-nav next" onClick={() => go(1)} aria-label="다음 사진">
          <ChevronRight size={22} />
        </button>
      )}
      {pair && <PairInset p={pair} label={p.tradedFrom ? '보낸 인형' : '받은 인형'} onOpen={() => show(pair)} />}
      <div className="pv-foot">
        <button className="pv-site" onClick={() => setMoving(true)}>
          <Store size={14} aria-hidden /> {siteName(p)}
        </button>
        <button className={`pv-site pv-status ${p.status ?? ''}`} onClick={() => setMarking(true)}>
          {p.status === 'traded' ? <ArrowLeftRight size={14} aria-hidden /> : p.status === 'given' ? <HandCoins size={14} aria-hidden /> : p.status === 'gifted' ? <Gift size={14} aria-hidden /> : <Heart size={14} aria-hidden />}
          {p.status ? `${STATUS_LABEL[p.status]}했어요` : '가지고 있어요'}
        </button>
        <button
          type="button"
          role="checkbox"
          aria-checked={!!p.checked}
          aria-label="체크 표시"
          className="pv-check"
          onClick={() => setPhotoChecked(p, !p.checked).catch(onError)}
        >
          {/* 누르는 자리는 넉넉히, 보이는 동그라미는 옆 버튼 아이콘 크기 */}
          <span className="pv-check-dot">
            <Check size={16} strokeWidth={2.6} />
          </span>
        </button>
        {/* 겉보기는 그냥 글자, 누르면 날짜 바꾸기 */}
        <button type="button" className="pv-date" onClick={() => setDating(localDate(p.takenAt))} aria-label={`${date} · 날짜 바꾸기`}>
          {date}
        </button>
      </div>
      {marking && (
        <Sheet title="이 인형은…" onClose={() => setMarking(false)}>
          <div className="mark-chips">
            {([null, 'traded', 'given', 'gifted'] as (PhotoStatus | null)[]).map((st) => (
              <button
                key={st ?? 'own'}
                type="button"
                role="radio"
                aria-checked={(p.status ?? null) === st}
                className="chip"
                onClick={() => {
                  // 교환은 받은 인형 사진을 이어서 물어봄
                  if (st !== 'traded') setMarking(false);
                  if ((p.status ?? null) !== st) setPhotoStatus(p, st).catch(onError);
                }}
              >
                {st ? `${STATUS_LABEL[st]}했어요` : '가지고 있어요'}
              </button>
            ))}
          </div>
          {p.status === 'traded' && !pair && (
            <div className="trade-ask">
              <b>교환으로 받은 인형 사진도 올릴까요?</b>
              <small>받은 사진이 크게, 보낸 사진은 구석에 작게 함께 보여요.</small>
              <input ref={tradeInput} type="file" accept="image/*" hidden onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                pickTrade(f);
              }} />
              <button className="primary" disabled={tradeBusy} onClick={() => tradeInput.current?.click()}>
                <ImagePlus size={18} aria-hidden /> {tradeBusy ? '줄이는 중…' : '받은 인형 사진 고르기'}
              </button>
              <button className="text-btn" onClick={() => setMarking(false)}>
                나중에 할게요
              </button>
            </div>
          )}
          <p className="hint">
            <ArrowLeftRight size={14} aria-hidden />
            <span>교환·양도·선물로 표시하면 ‘떠나보낸 인형’ 목록으로 옮겨져요. 사진은 지워지지 않아요.</span>
          </p>
        </Sheet>
      )}
      {dating != null && (
        <Sheet title="날짜 바꾸기" onClose={() => setDating(null)}>
          <label className="field">
            <span>이 인형을 산 날</span>
            <input type="date" value={dating} max={localDate(Date.now())} onChange={(e) => setDating(e.target.value)} />
          </label>
          <p className="hint">
            <CalendarDays size={14} aria-hidden />
            <span>목록에서도 이 날짜 순서로 옮겨져요.</span>
          </p>
          <button
            className="primary"
            disabled={!dating}
            onClick={() => {
              const d = dating;
              setDating(null);
              if (d && d !== localDate(p.takenAt)) setPhotoDate(p, d).catch(onError);
            }}
          >
            저장
          </button>
        </Sheet>
      )}
      {moving && (
        <Sheet title="사이트 바꾸기" onClose={() => setMoving(false)}>
          <SitePick
            sites={sites}
            value={p.siteId && sites.some((s) => s.id === p.siteId) ? p.siteId : null}
            onChange={(v) => {
              setMoving(false);
              movePhoto(p, v).catch(onError);
            }}
          />
        </Sheet>
      )}
    </div>
  );
}
