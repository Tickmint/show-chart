# Forex Candlestick Chart & Multi-Timeframe Directional Line Viewer

A high-performance Forex candlestick charting web application built with **React**, **TypeScript**, **Tailwind CSS**, and **Lightweight Charts** (TradingView).

It supports importing candlestick data and technical lines via **plain JSON** (`.json`) or **compressed GZIP** (`.gz`, `.json.gz`) files, with full multi-timeframe navigation (`D1`, `H4`, `H1`, `M15`, `M5`, `M2`), 1-way downward inheritance, Market Structure (HH/HL, LH/LL), and TradingView-style sub-candle wick snapping.

---

## 📋 JSON Schema Specification

```json
{
  "symbol": "EUR/USD",
  "title": "EUR/USD Multi-Timeframe Market Structure",
  "description": "Candles and lines are 100% price-consistent across timeframes.",

  // 1. TIMEFRAME UNITS (In seconds)
  "timeframeUnits": {
    "D1": 86400,
    "H4": 14400,
    "H1": 3600,
    "M15": 900,
    "M5": 300,
    "M2": 120,
    "M1": 60
  },

  // 2. TIMEFRAME CONVERSIONS (1-way conversion ratios: Higher -> Lower)
  "timeframeConversions": [
    { "from": "D1", "to": "H4", "ratio": 6 },
    { "from": "H4", "to": "H1", "ratio": 4 },
    { "from": "H1", "to": "M15", "ratio": 4 },
    { "from": "M15", "to": "M5", "ratio": 3 },
    { "from": "M5", "to": "M2", "ratio": 2.5 },
    { "from": "M2", "to": "M1", "ratio": 2 }
  ],

  // 3. TIMEFRAMES (Candles and drawings per timeframe)
  "timeframes": {
    "H4": {
      "candles": [
        {
          "time": 1704067200,
          "open": 1.072,
          "high": 1.078,
          "low": 1.071,
          "close": 1.075
        }
      ],
      "drawings": [
        {
          "id": "h4-ms-leg1",
          "type": "line",
          "direction": "up",
          "color": "#38bdf8",
          "element": "H4 Bullish Market Structure (HH/HL)",
          "fromTime": 1704067200,
          "toTime": 1704600000,
          "sourceTimeframe": "H4",
          "stretch": true
        },
        {
          "id": "h4-ms-leg2",
          "type": "line",
          "direction": "down",
          "color": "#fb7185",
          "element": "H4 Bullish Market Structure (HH/HL)",
          "fromTime": 1704600000,
          "toTime": 1705000000,
          "sourceTimeframe": "H4",
          "stretch": true
        },
        {
          "id": "h4-pibo-1",
          "type": "pibo",
          "fromTime": 1704067200,
          "toTime": 1704600000,
          "fromPrice": 1.071,
          "toPrice": 1.078,
          "startLevel": 0,
          "endLevel": 1.618,
          "zones": [
            {
              "fromLevel": 0.618,
              "toLevel": 0.8,
              "color": "red"
            }
          ]
        }
      ]
    },
    "H1": {
      "candles": [],
      "drawings": []
    }
  },
  "defaultTimeframe": "H4"
}
```

---

## 🗄️ Cloudflare Database (D1) & Relational Schema

Ứng dụng là **Public Viewer (Chỉ Đọc - Read-Only)**, hỗ trợ truy xuất bộ dữ liệu qua **Cloudflare D1** (Database quan hệ SQL) kết hợp với **Cloudflare R2** (Lưu trữ file nhị phân nén đồ thị `.json.gz`).

### 1. Bảng `cases` (Bộ Case Nghiên Cứu / Setup)

Quản lý thông tin định danh và mô tả tổng quan của từng bộ case:

| Cột           | Kiểu               | Mô Tả                                                            |
| :------------ | :----------------- | :--------------------------------------------------------------- |
| `id`          | `TEXT PRIMARY KEY` | Mã định danh case (ví dụ: `forex-majors-study`, `eur-usd-setup`) |
| `name`        | `TEXT NOT NULL`    | Tên nhận diện case (ví dụ: `EUR/USD Market Structure`)           |
| `title`       | `TEXT`             | Tiêu đề hiển thị chi tiết                                        |
| `description` | `TEXT`             | Mô tả nội dung nghiên cứu của case                               |
| `group_name`  | `TEXT`             | Nhóm phân loại (ví dụ: `Forex Majors`, `Breakout Strategies`)    |
| `created_at`  | `INTEGER`          | Thời điểm tạo (Unix timestamp)                                   |
| `updated_at`  | `INTEGER`          | Thời điểm cập nhật (Unix timestamp)                              |

### 2. Bảng `case_items` (Các Trường Hợp Thuộc Case)

Quản lý danh sách các trường hợp con / kịch bản phân tích thuộc về một case:

| Cột           | Kiểu               | Mô Tả                                                       |
| :------------ | :----------------- | :---------------------------------------------------------- |
| `id`          | `TEXT PRIMARY KEY` | Mã định danh kịch bản (ví dụ: `eur-usd-scenario-1`)         |
| `case_id`     | `TEXT NOT NULL`    | Khóa ngoại tham chiếu đến `cases(id)` (ON DELETE CASCADE)   |
| `name`        | `TEXT NOT NULL`    | Tên trường hợp con (ví dụ: `Scenario 1: Bullish Breakout`)  |
| `title`       | `TEXT`             | Tiêu đề chi tiết của trường hợp con                         |
| `description` | `TEXT`             | Mô tả kịch bản                                              |
| `group_name`  | `TEXT`             | Nhóm con (nếu có)                                           |
| `order_index` | `INTEGER`          | Thứ tự sắp xếp hiển thị trên thanh điều hướng               |
| `r2_key`      | `TEXT NOT NULL`    | Khóa đường dẫn file `.json.gz` tương ứng trên Cloudflare R2 |
| `created_at`  | `INTEGER`          | Thời điểm tạo                                               |
| `updated_at`  | `INTEGER`          | Thời điểm cập nhật                                          |

DDL khởi tạo có sẵn tại [d1/schema.sql](file:///C:/Users/BINH/Documents/Documents/Tickmint/show-chart/d1/schema.sql).

---

## 📖 Deployment Guide & DIY Process

See the complete, step-by-step guide on configuring Cloudflare Pages, GitHub Secrets, Branch Protection, and the operational process for future deployments at: **[Detailed Installation & Deployment Guide (DEPLOYMENT.md)](DEPLOYMENT.md)**
