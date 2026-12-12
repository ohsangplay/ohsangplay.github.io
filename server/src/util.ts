export interface Mailer {
  send(message: { to: string; from: string | { email: string; name?: string }; subject: string; text?: string; html?: string }): Promise<unknown>;
}

export interface Env {
  DB: D1Database;
  /** 승인 메일을 받을 주인 주소 (wrangler secret, Cloudflare 이메일 라우팅에 인증된 받는 주소여야 함) */
  OWNER_EMAIL?: string;
  /** 메일 보내는 주소 (ohsangplay.com 도메인) */
  MAIL_FROM?: string;
  MAILER?: Mailer;
  /** 로컬 테스트 전용: 켜면 권한 요청 응답에 확인 링크를 같이 돌려준다. 운영에는 넣지 않는다 */
  DEV_EXPOSE_REVIEW_URL?: string;
}

export function json(data: unknown, status = 200, extra: HeadersInit = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...extra },
  });
}

export function err(status: number, message: string, extra: Record<string, unknown> = {}): Response {
  return json({ error: message, ...extra }, status);
}

export function html(body: string, status = 200): Response {
  return new Response(body, {
    status,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "x-frame-options": "DENY",
      "referrer-policy": "no-referrer",
      "x-robots-tag": "noindex",
    },
  });
}

export function esc(s: unknown): string {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

/** 한국 시간 기준 날짜 (YYYY-MM-DD) */
export function kstDay(d = new Date()): string {
  return new Date(d.getTime() + 9 * 3600_000).toISOString().slice(0, 10);
}

/** 한국 시간 표시 (2026-12-12 13:25) */
export function kstTime(iso: string | null | undefined): string {
  if (!iso) return "";
  return new Date(new Date(iso).getTime() + 9 * 3600_000).toISOString().slice(0, 16).replace("T", " ");
}

export function addDays(day: string, n: number): string {
  const d = new Date(day + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export async function sha256(text: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** URL에 써도 되는 무작위 문자열 */
export function randomToken(bytes = 32): string {
  const b = crypto.getRandomValues(new Uint8Array(bytes));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** 헷갈리는 글자(0/O, 1/I/L)를 뺀 확인 코드: K7Q-3XF */
export function userCode(): string {
  const A = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  const b = crypto.getRandomValues(new Uint8Array(6));
  const s = [...b].map((x) => A[x % A.length]).join("");
  return s.slice(0, 3) + "-" + s.slice(3);
}
