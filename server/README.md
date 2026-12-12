# ohsangplay-site-api

ohsangplay.com의 방문·클릭 통계와 리포트 데이터를 저장하는 서버입니다.
Cloudflare Workers + D1(`ohsangplay-site`, 아시아), 주소는 `https://api.ohsangplay.com/site/`.

`main`에 `server/`가 바뀌어 올라가면 `.github/workflows/server.yml`이 자동 배포합니다.

## 처음 한 번: 저장소 Secrets

Settings → Secrets and variables → Actions → New repository secret

| 이름 | 값 |
|---|---|
| `CLOUDFLARE_API_TOKEN` | 한지붕(onehouse) 저장소에 넣은 것과 같은 토큰 |
| `CLOUDFLARE_ACCOUNT_ID` | Cloudflare 계정 ID |
| `SITE_ADMIN_TOKEN` | 통계·리포트 API용 토큰. 긴 무작위 문자열 (예: `openssl rand -hex 32`) |

넣은 뒤 Actions → Deploy Server → Run workflow.

## API

토큰이 필요한 요청은 `Authorization: Bearer <SITE_ADMIN_TOKEN>`.

| 메서드·경로 | 토큰 | 설명 |
|---|---|---|
| `GET /site/health` | | 상태 확인 |
| `POST /site/hit` | | 페이지 조회·클릭 기록 (사이트의 `assets/site.js`가 보냄, ohsangplay.com과 그 서브도메인에서만 받음) |
| `GET /site/stats?from=YYYY-MM-DD&to=YYYY-MM-DD` | ✔ | 기간 합계, 날짜별 조회·방문자·클릭, 페이지별 조회, 클릭 대상, 유입 사이트 (기본 최근 30일) |
| `GET /site/reports` | ✔ | 리포트 종류 목록 |
| `GET /site/reports/:kind?limit=50&before=<key>` | ✔ | 그 종류의 키 목록 (키 내림차순) |
| `GET /site/reports/:kind/:key` | ✔ | 리포트 하나 |
| `PUT /site/reports/:kind/:key` | ✔ | 저장 (본문 JSON, 1MB까지, 같은 키면 덮어씀) |
| `DELETE /site/reports/:kind/:key` | ✔ | 삭제 |

`kind`는 영문·숫자·`_.-` 64자, `key`는 영문·숫자·`_.:-` 128자까지. 날짜(`2026-12-12`)나 주차(`2026-W50`)를 키로 쓰면 최신순으로 정렬됩니다.

```bash
T=<SITE_ADMIN_TOKEN>
# 주식 리포트 저장
curl -X PUT https://api.ohsangplay.com/site/reports/stock/2026-12-12 \
  -H "authorization: Bearer $T" -H "content-type: application/json" \
  -d '{"title":"12월 2주차","items":[{"ticker":"005930","close":71000}]}'
# 최근 목록 / 하나 읽기
curl -H "authorization: Bearer $T" https://api.ohsangplay.com/site/reports/stock
curl -H "authorization: Bearer $T" https://api.ohsangplay.com/site/reports/stock/2026-12-12
# 이번 달 방문 통계
curl -H "authorization: Bearer $T" "https://api.ohsangplay.com/site/stats?from=2026-12-01"
```

## 저장하는 통계

날짜별 합계만 저장합니다 (`daily_stats`): 페이지 조회수, 하루 방문자 수, 작품 카드·바깥 링크 클릭수, 외부 유입 사이트.
방문자 수는 IP·브라우저·날짜를 섞은 해시로 세고(`daily_visitors`), 매일 새벽 4시에 지웁니다. 봇으로 보이는 요청은 세지 않습니다.

## 로컬

```bash
cd server
npm install
echo 'ADMIN_TOKEN=dev-token' > .dev.vars
npm run db:migrate:local
npx wrangler dev          # http://127.0.0.1:8787/site/health
node test/smoke.mjs       # 다른 터미널에서
```
