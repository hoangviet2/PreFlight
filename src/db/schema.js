// DDL for docs/ARCHITECTURE.md section 4. Idempotent: every statement uses IF NOT EXISTS.

export const RULES = `CREATE TABLE IF NOT EXISTS rules (
  id            VARCHAR(36)  PRIMARY KEY,
  code          VARCHAR(16)  NOT NULL UNIQUE,
  title         VARCHAR(200) NOT NULL,
  why           TEXT         NOT NULL,
  owner_account VARCHAR(128),
  status        VARCHAR(16)  NOT NULL DEFAULT 'draft',
  check_json    TEXT         NOT NULL,
  trust         DECIMAL(3,2) NOT NULL DEFAULT 0.80,
  created_by    VARCHAR(16)  NOT NULL,
  created_at    DATETIME     NOT NULL,
  approved_by   VARCHAR(128),
  approved_at   DATETIME,
  is_demo       BOOLEAN      NOT NULL DEFAULT FALSE
)`;

export const RULE_TARGETS = `CREATE TABLE IF NOT EXISTS rule_targets (
  rule_id   VARCHAR(36)  NOT NULL,
  path_glob VARCHAR(300) NOT NULL,
  service   VARCHAR(100),
  INDEX (rule_id)
)`;

export const RULE_SOURCES = `CREATE TABLE IF NOT EXISTS rule_sources (
  rule_id     VARCHAR(36)  NOT NULL,
  source_type VARCHAR(20)  NOT NULL,
  source_ref  VARCHAR(200) NOT NULL,
  url         VARCHAR(500),
  INDEX (rule_id)
)`;

export const RULE_EVENTS = `CREATE TABLE IF NOT EXISTS rule_events (
  id         VARCHAR(36)  PRIMARY KEY,
  rule_id    VARCHAR(36)  NOT NULL,
  type       VARCHAR(20)  NOT NULL,
  actor_type VARCHAR(16)  NOT NULL,
  actor_id   VARCHAR(128),
  ref        VARCHAR(200),
  detail     TEXT,
  created_at DATETIME     NOT NULL,
  INDEX (rule_id), INDEX (type), INDEX (created_at)
)`;

export const LESSON_SOURCES = `CREATE TABLE IF NOT EXISTS lesson_sources (
  id          VARCHAR(36)  PRIMARY KEY,
  source_type VARCHAR(20)  NOT NULL,
  source_ref  VARCHAR(200) NOT NULL UNIQUE,
  url         VARCHAR(500),
  status      VARCHAR(16)  NOT NULL DEFAULT 'new',
  created_at  DATETIME     NOT NULL
)`;


export const TABLES = {
  rules: RULES,
  rule_targets: RULE_TARGETS,
  rule_sources: RULE_SOURCES,
  rule_events: RULE_EVENTS,
  lesson_sources: LESSON_SOURCES,
};
