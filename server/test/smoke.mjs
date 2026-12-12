// 로컬 확인용: `npx wrangler dev` 를 켠 상태에서 `node test/smoke.mjs`
// BASE_URL(기본 http://127.0.0.1:8787/site), ADMIN_TOKEN(기본 .dev.vars 값 dev-token)
import assert from "node:assert/strict";

const BASE = process.env.BASE_URL || "http://127.0.0.1:8787/site";
const TOKEN = process.env.ADMIN_TOKEN || "dev-token";
const auth = { authorization: `Bearer ${TOKEN}` };
const site = { origin: "https://ohsangplay.com", "user-agent": "Mozilla/5.0 smoke-test-browser" };

async function call(path, opts = {}) {
  const res = await fetch(BASE + path, opts);
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}
const hit = (body, headers = site) =>
  call("/hit", { method: "POST", headers: { ...headers, "content-type": "text/plain" }, body: JSON.stringify(body) });

// 상태
assert.equal((await call("/health")).body.ok, true);

// 통계 기록
assert.equal((await hit({ t: "view", p: "/index.html", r: "https://www.google.com/search?q=x" })).status, 204);
await hit({ t: "view", p: "/games/danggu.html" });
await hit({ t: "view", p: "/games/danggu.html" });
await hit({ t: "click", p: "/", target: "오늘도 당구" });
await hit({ t: "view", p: "/" }, { origin: "https://evil.example", "user-agent": "Mozilla/5.0" }); // 무시
await hit({ t: "view", p: "/" }, { origin: "https://ohsangplay.com", "user-agent": "Googlebot/2.1" }); // 무시

// 통계 조회
assert.equal((await call("/stats")).status, 401);
const s = (await call("/stats", { headers: auth })).body;
assert.equal(s.total.views, 3, JSON.stringify(s));
assert.equal(s.total.visitors, 1);
assert.equal(s.total.clicks, 1);
assert.equal(s.pages.find((p) => p.page === "ohsangplay.com/games/danggu.html").views, 2);
assert.equal(s.pages.find((p) => p.page === "ohsangplay.com/").views, 1);
assert.equal(s.clicks[0].target, "오늘도 당구");
assert.equal(s.referrers[0].host, "google.com");

// 리포트
assert.equal((await call("/reports/stock/2026-12-12")).status, 401);
const put = await call("/reports/stock/2026-12-12", {
  method: "PUT",
  headers: { ...auth, "content-type": "application/json" },
  body: JSON.stringify({ title: "주간 리포트", items: [{ ticker: "005930", close: 71000 }] }),
});
assert.equal(put.status, 201, JSON.stringify(put.body));
await call("/reports/stock/2026-12-05", { method: "PUT", headers: auth, body: JSON.stringify({ title: "지난주" }) });
assert.equal((await call("/reports/stock/bad", { method: "PUT", headers: auth, body: "not json" })).status, 400);

const one = (await call("/reports/stock/2026-12-12", { headers: auth })).body;
assert.equal(one.data.items[0].ticker, "005930");
const list = (await call("/reports/stock", { headers: { "x-api-key": TOKEN } })).body;
assert.deepEqual(list.items.map((i) => i.key), ["2026-12-12", "2026-12-05"]);
const kinds = (await call("/reports", { headers: auth })).body;
assert.equal(kinds.kinds.find((k) => k.kind === "stock").count, 2);
assert.equal((await call("/reports/stock/2026-12-05", { method: "DELETE", headers: auth })).status, 200);
assert.equal((await call("/reports/stock/2026-12-05", { headers: auth })).status, 404);


// 새로 만들기(키 자동), PATCH, 목록 옵션
const created = await call("/reports/news", { method: "POST", headers: auth, body: JSON.stringify({ a: 1, b: 2 }) });
assert.equal(created.status, 201);
assert.match(created.body.key, /^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-[0-9a-f]{4}$/);
const patched = await call(`/reports/news/${created.body.key}`, { method: "PATCH", headers: auth, body: JSON.stringify({ b: null, c: 3 }) });
assert.deepEqual(patched.body.data, { a: 1, c: 3 });
assert.equal((await call("/reports/news/none", { method: "PATCH", headers: auth, body: "{}" })).status, 404);
assert.equal((await call("/reports/stock/2026-11-28", { method: "PUT", headers: auth, body: '{"x":1}' })).status, 201);
assert.equal((await call("/reports/stock/2026-11-28", { method: "PUT", headers: auth, body: '{"x":2}' })).status, 200);
const dec = (await call("/reports/stock?prefix=2026-12&data=1", { headers: auth })).body;
assert.deepEqual(dec.items.map((i) => i.key), ["2026-12-12"]);
assert.equal(dec.items[0].data.title, "주간 리포트");
const page1 = (await call("/reports/stock?limit=1", { headers: auth })).body;
assert.equal(page1.next_before, "2026-12-12");
const page2 = (await call(`/reports/stock?limit=1&before=${page1.next_before}`, { headers: auth })).body;
assert.equal(page2.items[0].key, "2026-11-28");
assert.equal((await call("/reports", { headers: { "x-api-key": "wrong" } })).status, 401);
const spec = (await call("/openapi.json")).body;
assert.equal(spec.openapi, "3.1.0");
assert.ok(spec.paths["/reports/{kind}/{key}"].patch);

console.log("smoke ok");
