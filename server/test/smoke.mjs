// 로컬 확인용: .dev.vars 에 OWNER_EMAIL, DEV_EXPOSE_REVIEW_URL=1 을 넣고 `npx wrangler dev` 를 켠 상태에서 `node test/smoke.mjs`
import assert from "node:assert/strict";

const BASE = process.env.BASE_URL || "http://127.0.0.1:8787/site";
const site = { origin: "https://ohsangplay.com", "user-agent": "Mozilla/5.0 smoke-test-browser" };

async function call(path, opts = {}) {
  const res = await fetch(BASE + path, opts);
  const text = await res.text();
  let body = null;
  try { body = text ? JSON.parse(text) : null; } catch { body = text; }
  return { status: res.status, body };
}
const post = (path, data, headers = {}) =>
  call(path, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(data) });
const hit = (body, headers = site) =>
  call("/hit", { method: "POST", headers: { ...headers, "content-type": "text/plain" }, body: JSON.stringify(body) });

/** 메일 링크는 운영 주소로 만들어지므로 로컬 서버로 바꿔서 연다 */
const local = (u) => { const x = new URL(u); return BASE + x.pathname.replace(/^\/site/, "") + x.search; };

/** 메일 링크의 확인 페이지 버튼 누르기 */
async function review(reviewUrl, action) {
  const u = new URL(reviewUrl);
  const form = new URLSearchParams({ r: u.searchParams.get("r"), c: u.searchParams.get("c"), action });
  const res = await fetch(local(reviewUrl).split("?")[0], { method: "POST", body: form });
  return { status: res.status, text: await res.text() };
}

/** 요청 → 허용 → 토큰 */
async function getToken(agent, scopes) {
  const r = await post("/auth/request", { agent, scopes });
  assert.equal(r.status, 202, JSON.stringify(r.body));
  await review(r.body.review_url, "approve");
  const t = await post("/auth/token", { request_id: r.body.request_id, poll_secret: r.body.poll_secret });
  assert.equal(t.status, 200, JSON.stringify(t.body));
  return { token: t.body.access_token, reviewUrl: r.body.review_url };
}

// ---------- 상태·설명서 ----------
assert.equal((await call("/health")).body.ok, true);
const spec = (await call("/openapi.json")).body;
assert.equal(spec.openapi, "3.1.0");
assert.ok(spec.paths["/auth/request"]);

// ---------- 권한 요청 흐름 ----------
assert.equal((await post("/auth/request", {})).status, 400); // 이름 없음
assert.equal((await post("/auth/request", { agent: "x", scopes: ["admin"] })).status, 400);

const req = await post("/auth/request", { agent: "리포트봇", scopes: ["reports"], days: 7 });
assert.equal(req.status, 202, JSON.stringify(req.body));
assert.match(req.body.user_code, /^[A-Z2-9]{3}-[A-Z2-9]{3}$/);
const { request_id, poll_secret, review_url } = req.body;
const poll = () => post("/auth/token", { request_id, poll_secret });

assert.equal((await poll()).body.status, "pending");
assert.equal((await post("/auth/token", { request_id, poll_secret: "wrong" })).status, 404);

// 링크를 열기만 해서는 허용되지 않음 (메일 검사기가 미리 열어도 안전)
const pageRes = await fetch(local(review_url));
const pageHtml = await pageRes.text();
assert.equal(pageRes.status, 200);
assert.ok(pageHtml.includes(req.body.user_code) && pageHtml.includes("리포트봇") && pageHtml.includes("허용"));
assert.equal((await poll()).body.status, "pending");
assert.equal((await fetch(local(review_url).replace(/c=[^&]+/, "c=wrong"))).status, 404);

// 허용 → 토큰 한 번만
assert.ok((await review(review_url, "approve")).text.includes("허용했어요"));
const tok = await poll();
assert.equal(tok.status, 200, JSON.stringify(tok.body));
assert.match(tok.body.access_token, /^osp_/);
assert.deepEqual(tok.body.scopes, ["reports"]);
const days = (Date.parse(tok.body.expires_at) - Date.now()) / 86400_000;
assert.ok(days > 6.9 && days <= 7);
assert.equal((await poll()).status, 409);
const auth = { authorization: `Bearer ${tok.body.access_token}` };

const me = await call("/auth/me", { headers: { "x-api-key": tok.body.access_token } });
assert.equal(me.body.agent, "리포트봇");

// 확인 페이지에 토큰 상태가 보임
assert.ok((await (await fetch(local(review_url))).text()).includes("사용 중"));

// 거절 흐름
const d = await post("/auth/request", { agent: "수상한봇" });
await review(d.body.review_url, "deny");
assert.equal((await post("/auth/token", { request_id: d.body.request_id, poll_secret: d.body.poll_secret })).status, 403);

// ---------- 리포트 CRUD ----------
assert.equal((await call("/reports")).status, 401);
assert.equal((await call("/reports", { headers: { authorization: "Bearer osp_wrong" } })).status, 401);

const report = JSON.stringify({ title: "주간 리포트", items: [{ ticker: "005930", close: 71000 }] });
const put = await call("/reports/stock/2026-12-12", { method: "PUT", headers: auth, body: report });
assert.equal(put.status, 201, JSON.stringify(put.body));
assert.equal((await call("/reports/stock/2026-12-12", { method: "PUT", headers: auth, body: report })).status, 200);
await call("/reports/stock/2026-12-05", { method: "PUT", headers: auth, body: JSON.stringify({ title: "지난주" }) });
assert.equal((await call("/reports/stock/bad", { method: "PUT", headers: auth, body: "not json" })).status, 400);
assert.equal((await call("/reports/stock/2026-12-12", { headers: auth })).body.data.items[0].ticker, "005930");
assert.deepEqual((await call("/reports/stock", { headers: auth })).body.items.map((i) => i.key), ["2026-12-12", "2026-12-05"]);

const created = await post("/reports/news", { a: 1, b: 2 }, auth);
assert.equal(created.status, 201);
assert.match(created.body.key, /^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-[0-9a-f]{4}$/);
const patched = await call(`/reports/news/${created.body.key}`, { method: "PATCH", headers: auth, body: JSON.stringify({ b: null, c: 3 }) });
assert.deepEqual(patched.body.data, { a: 1, c: 3 });

const dec = (await call("/reports/stock?prefix=2026-12-1&data=1", { headers: auth })).body;
assert.deepEqual(dec.items.map((i) => i.key), ["2026-12-12"]);
const page1 = (await call("/reports/stock?limit=1", { headers: auth })).body;
assert.equal((await call(`/reports/stock?limit=1&before=${page1.next_before}`, { headers: auth })).body.items[0].key, "2026-12-05");
assert.equal((await call("/reports/stock/2026-12-05", { method: "DELETE", headers: auth })).status, 200);
assert.equal((await call("/reports/stock/2026-12-05", { headers: auth })).status, 404);

// ---------- 통계 (stats 권한 필요) ----------
await hit({ t: "view", p: "/index.html", r: "https://www.google.com/search?q=x" });
await hit({ t: "view", p: "/games/danggu.html" });
await hit({ t: "click", p: "/", target: "오늘도 당구" });
await hit({ t: "view", p: "/" }, { origin: "https://evil.example", "user-agent": "Mozilla/5.0" }); // 무시
assert.equal((await call("/stats", { headers: auth })).status, 403); // reports만 있는 토큰
const statsTok = (await getToken("통계봇", ["reports", "stats"])).token;
const s = (await call("/stats", { headers: { authorization: `Bearer ${statsTok}` } })).body;
assert.equal(s.total.views, 2, JSON.stringify(s));
assert.equal(s.total.visitors, 1);
assert.equal(s.clicks[0].target, "오늘도 당구");
assert.equal(s.referrers[0].host, "google.com");

// ---------- 권한 취소 ----------
assert.ok((await review(review_url, "revoke")).text.includes("취소했어요"));
assert.equal((await call("/reports", { headers: auth })).status, 401);
assert.equal((await call("/auth/me", { method: "DELETE", headers: { authorization: `Bearer ${statsTok}` } })).status, 200);
assert.equal((await call("/stats", { headers: { authorization: `Bearer ${statsTok}` } })).status, 401);

console.log("smoke ok");
