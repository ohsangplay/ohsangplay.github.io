-- 메일 승인 방식 인증
-- 에이전트가 권한을 요청하면 주인 메일로 확인 링크가 가고, 주인이 허용하면 에이전트가 토큰을 받는다.
-- 비밀값(폴링 비밀, 확인 링크 코드, 토큰)은 모두 SHA-256 해시로만 저장한다.
CREATE TABLE auth_requests (
  id          TEXT PRIMARY KEY,
  poll_hash   TEXT NOT NULL,              -- 에이전트가 결과를 물어볼 때 쓰는 비밀
  review_hash TEXT NOT NULL,              -- 메일 링크의 코드
  user_code   TEXT NOT NULL,              -- 에이전트 화면과 메일에 똑같이 보이는 확인 코드
  agent       TEXT NOT NULL,              -- 에이전트가 밝힌 이름
  scopes      TEXT NOT NULL,              -- 공백으로 구분 (reports, stats)
  days        INTEGER NOT NULL,           -- 허용하면 토큰 유효 기간
  ip          TEXT NOT NULL DEFAULT '',
  country     TEXT NOT NULL DEFAULT '',
  ua          TEXT NOT NULL DEFAULT '',
  status      TEXT NOT NULL,              -- pending / approved / denied / claimed
  created_at  TEXT NOT NULL,
  expires_at  TEXT NOT NULL,              -- 이때까지 허용 안 하면 만료
  decided_at  TEXT,
  token_id    TEXT
);
CREATE INDEX idx_auth_requests_created ON auth_requests (created_at);

CREATE TABLE agent_tokens (
  id           TEXT PRIMARY KEY,
  token_hash   TEXT NOT NULL UNIQUE,
  request_id   TEXT NOT NULL,
  agent        TEXT NOT NULL,
  scopes       TEXT NOT NULL,
  created_at   TEXT NOT NULL,
  expires_at   TEXT NOT NULL,
  last_used_at TEXT,
  revoked_at   TEXT
);

-- 서버 내부 설정 (방문자 해시용 무작위 값 등)
CREATE TABLE settings (
  k TEXT PRIMARY KEY,
  v TEXT NOT NULL
);
