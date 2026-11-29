-- Cloudflare D1 Database Schema for show-chart
-- Contains 2 tables: cases (Case metadata) and case_items (Individual scenarios belonging to a case)

-- 1. Bảng cases: Quản lý thông tin chung của từng bộ case nghiên cứu
CREATE TABLE IF NOT EXISTS cases (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  title TEXT,
  description TEXT,
  group_name TEXT,
  created_at INTEGER DEFAULT (unixepoch()),
  updated_at INTEGER DEFAULT (unixepoch())
);

-- 2. Bảng case_items: Quản lý các trường hợp / kịch bản con thuộc case
CREATE TABLE IF NOT EXISTS case_items (
  id TEXT PRIMARY KEY,
  case_id TEXT NOT NULL,
  name TEXT NOT NULL,
  title TEXT,
  description TEXT,
  group_name TEXT,
  order_index INTEGER DEFAULT 0,
  r2_key TEXT NOT NULL,
  created_at INTEGER DEFAULT (unixepoch()),
  updated_at INTEGER DEFAULT (unixepoch()),
  FOREIGN KEY (case_id) REFERENCES cases(id) ON DELETE CASCADE
);

-- Indexes tối ưu hóa tốc độ truy vấn
CREATE INDEX IF NOT EXISTS idx_case_items_case_id ON case_items(case_id);
CREATE INDEX IF NOT EXISTS idx_case_items_order ON case_items(case_id, order_index ASC);
CREATE INDEX IF NOT EXISTS idx_cases_group_name ON cases(group_name);
