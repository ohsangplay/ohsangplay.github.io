-- 방문·클릭 통계: 날짜별 합계만 저장한다 (개별 방문 기록·IP는 저장하지 않음)
--   kind: view(페이지 조회) / visitor(하루 방문자) / click(링크 클릭) / ref(외부 유입 사이트)
--   page: 호스트+경로 (예: ohsangplay.com/games/danggu.html), visitor·ref는 '' 또는 대상
--   target: click은 누른 대상 이름, ref는 유입 호스트
CREATE TABLE daily_stats (
  day    TEXT    NOT NULL,           -- YYYY-MM-DD (한국 시간)
  kind   TEXT    NOT NULL,
  page   TEXT    NOT NULL DEFAULT '',
  target TEXT    NOT NULL DEFAULT '',
  count  INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, kind, page, target)
);
CREATE INDEX idx_daily_stats_kind_day ON daily_stats (kind, day);

-- 하루 방문자 수를 세기 위한 해시 (날짜가 섞여 있어 다른 날과 연결되지 않음, 매일 지움)
CREATE TABLE daily_visitors (
  day  TEXT NOT NULL,
  hash TEXT NOT NULL,
  PRIMARY KEY (day, hash)
);

-- 리포트 데이터: 종류(kind)별로 키(key)마다 JSON 하나
--   예) kind=stock, key=2026-12-12  /  kind=weekly, key=2026-W50
CREATE TABLE reports (
  kind       TEXT NOT NULL,
  key        TEXT NOT NULL,
  data       TEXT NOT NULL,          -- JSON 문자열
  created_at TEXT NOT NULL,          -- ISO 8601 (UTC)
  updated_at TEXT NOT NULL,
  PRIMARY KEY (kind, key)
);
CREATE INDEX idx_reports_kind_updated ON reports (kind, updated_at);
