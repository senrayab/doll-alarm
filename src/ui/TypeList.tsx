// 모니터링 종류 고르기 — 대기 순번 / 상품 상태 / 신규 상품 / 재입고 / 기타
import { ChevronRight, ListOrdered, Lock, PackageCheck, Search, Sparkles, Tag, type LucideIcon } from 'lucide-react';
import { useRef, useState, type ReactNode } from 'react';
import type { SiteKind } from '../db/local';
import type { WatchTypeInfo } from '../data/sites';

export const KIND_ICON: Record<SiteKind, LucideIcon> = {
  queue: ListOrdered,
  product: Tag,
  'new-product': Sparkles,
  restock: PackageCheck,
  etc: Search,
};

export function TypeList({ types, onPick }: { types: WatchTypeInfo[]; onPick: (t: WatchTypeInfo) => void }) {
  return (
    <div className="list-card type-list">
      {types.map((t) => {
        const Icon = KIND_ICON[t.kind];
        return (
          <button key={t.kind} className={`row-item ${t.available ? '' : 'disabled'}`} disabled={!t.available} onClick={() => onPick(t)}>
            <span className={`type-icon kind-${t.kind}`} aria-hidden>
              <Icon size={20} />
            </span>
            <div className="row-main">
              <b>{t.label} 모니터링</b>
              <small>{t.available ? t.desc : t.reason}</small>
            </div>
            {t.available ? <ChevronRight size={16} className="chev" aria-hidden /> : <Lock size={15} className="chev" aria-hidden />}
          </button>
        );
      })}
    </div>
  );
}

/** 아래에서 올라오는 선택 창 */
/** 바텀시트 — 손잡이·제목을 끌어내리거나, 맨 위까지 올린 상태에서 아래로 끌면 닫힘 */
export function Sheet({ title, onClose, children, action }: { title: string; onClose: () => void; children: ReactNode; action?: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; t: number; on: boolean } | null>(null);
  const [dy, setDy] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [closing, setClosing] = useState(false);

  const close = () => {
    if (closing) return;
    setClosing(true);
    setDy(ref.current?.offsetHeight ?? 600);
    setTimeout(onClose, 200);
  };

  const onTouchStart = (e: React.TouchEvent) => {
    const t = e.target as HTMLElement;
    const fromHandle = !!t.closest('.sheet-grip-area, .sheet-title');
    // 내용 부분은 맨 위까지 올라와 있을 때만 (입력칸·가로 스크롤은 제외)
    if (!fromHandle && ((ref.current?.scrollTop ?? 0) > 0 || t.closest('input, textarea, select, .day-picker'))) return;
    drag.current = { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now(), on: false };
  };
  const onTouchMove = (e: React.TouchEvent) => {
    const d = drag.current;
    if (!d) return;
    const my = e.touches[0].clientY - d.y;
    const mx = e.touches[0].clientX - d.x;
    if (!d.on) {
      if (my < -4 || Math.abs(mx) > Math.abs(my)) {
        drag.current = null; // 위로 밀거나 옆으로 밀면 그냥 스크롤
        return;
      }
      if (my < 8) return;
      d.on = true;
      setDragging(true);
    }
    setDy(Math.max(0, my));
  };
  const onTouchEnd = () => {
    const d = drag.current;
    drag.current = null;
    if (!d?.on) return;
    setDragging(false);
    const speed = dy / Math.max(1, Date.now() - d.t); // px/ms
    if (dy > 110 || (dy > 40 && speed > 0.5)) close();
    else setDy(0);
  };

  const fade = Math.max(0, 1 - dy / 400);
  return (
    <div className="sheet-backdrop" onClick={close} role="presentation" style={{ background: `rgba(44, 44, 46, ${0.35 * (closing ? 0 : fade)})`, transition: dragging ? 'none' : 'background .2s' }}>
      <div
        ref={ref}
        className="sheet"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
        onTouchStart={onTouchStart}
        onTouchMove={onTouchMove}
        onTouchEnd={onTouchEnd}
        onTouchCancel={onTouchEnd}
        style={dy ? { transform: `translateY(${dy}px)`, transition: dragging ? 'none' : 'transform .2s ease-out' } : { transition: 'transform .2s ease-out' }}
      >
        <div className="sheet-grip-area" aria-hidden>
          <span className="sheet-grip" />
        </div>
        {action ? (
          <div className="sheet-head sheet-title">
            <h2>{title}</h2>
            {action}
          </div>
        ) : (
          <h2 className="sheet-title">{title}</h2>
        )}
        {children}
      </div>
    </div>
  );
}
