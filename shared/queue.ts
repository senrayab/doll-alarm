// 나나코어 대기열 방송 구분 (낮방·밤방 …) — 앱과 서버가 같이 씀
export const DEFAULT_VIEWER_URL = 'https://nanacore-queue.netlify.app/?view=viewer';
/** 페이지와 같게, 주소에 구분이 없으면 밤방 */
export const DEFAULT_SESSION = '밤방';

/** 주소의 ?session= 값 (한글로 써도, %EB… 로 써도 같음) */
export function queueSession(url?: string | null): string {
  try {
    // 글자·숫자만 (명단 조회 조건에 그대로 들어가므로)
    const v = new URL(url || DEFAULT_VIEWER_URL).searchParams.get('session')?.replace(/[^\p{L}\p{N} ]/gu, '').trim();
    return v ? v.slice(0, 20) : DEFAULT_SESSION;
  } catch {
    return DEFAULT_SESSION;
  }
}

/** 채널 이름에서 방 이름 ("낮방", "나나 밤방" → "밤방") — "…방" 으로 끝날 때만 */
export function sessionFromChannel(name?: string | null): string | null {
  const m = /(\S+방)\s*$/.exec(name ?? '');
  return m ? m[1].slice(0, 20) : null;
}

/** 서버에 보낼 대기열 주소 — 주소에 구분이 없으면 채널 이름으로 채움 (둘 다 없으면 undefined = 기본 주소) */
export function queuePageUrl(link?: string | null, channel?: string | null): string | undefined {
  const hint = sessionFromChannel(channel);
  if (!hint) return link || undefined;
  try {
    const u = new URL(link || DEFAULT_VIEWER_URL);
    if (u.searchParams.get('session')?.trim()) return link || undefined;
    u.searchParams.set('session', hint);
    return u.href;
  } catch {
    return link || undefined;
  }
}
