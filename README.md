# Forex Candlestick Chart & Multi-Timeframe Directional Line Viewer

A high-performance Forex candlestick charting web application built with **React**, **TypeScript**, **Tailwind CSS**, and **Lightweight Charts** (TradingView).

It supports importing candlestick data and technical lines via **plain JSON** (`.json`) or **compressed GZIP** (`.gz`, `.json.gz`) files, with full multi-timeframe navigation (`D1`, `H4`, `H1`, `M15`, `M5`, `M2`), 1-way downward inheritance, Market Structure (HH/HL, LH/LL), and TradingView-style sub-candle wick snapping.

---

## 🌟 Key Features

1. **Directional Lines (Up or Down)**:
   - **Upward (`direction: "up"`)**: Connects from the Low of the first candle to the High of the last candle.
   - **Downward (`direction: "down"`)**: Connects from the High of the first candle to the Low of the last candle.
   - Seamless line rendering without bulky end nodes.

2. **1-Way Downward Inheritance & Stretch**:
   - Technical elements are defined per source timeframe (`sourceTimeframe`).
   - Higher timeframe elements (e.g. `H1`) automatically project down to lower timeframes (`M15`, `M5`). Lower timeframe drawings never display on higher timeframes.

3. **Sub-Candle Wick Snapping**:
   - When viewing higher timeframe drawings on lower timeframes, anchor points automatically snap to the true peak High and trough Low within that time window.
   - Correctly handles fractional timeframe ratios (e.g. `M5` to `M2` with ratio 2.5).

4. **Market Structure**:
   - Supports trend structure models:
     - **Bullish Market Structure (HH - HL)**: Higher Highs and Higher Lows.
     - **Bearish Market Structure (LH - LL)**: Lower Highs and Lower Lows.
   - Groups multi-segment structures into a single Element, toggleable via one click.

5. **Intuitive Element Management**:
   - Toolbar button shows active vs total elements count.
   - Clean popover lists elements with timeframe badges and hover highlighting.

6. **Fibonacci Retracement & Extension (Pibonacci)**:
   - Renders specifically on the timeframe where defined (`exactTimeframeOnly: true`).
   - Supports start/end times and prices, custom levels, and highlight zones.

7. **Dataset Information & Dynamic Time Range**:
   - Minimalist Info popover without redundant headers or GMT tags.
   - Automatically deduces start time (minimum open timestamp) and end time (maximum close timestamp) across all timeframes in the dataset.
   - Formats clean local time matching the user's browser environment.

8. **Comprehensive Automated Verification (`tests/` & `test_data/`)**:
   - Script `generate_test_data.py` generates multi-timeframe test datasets.
   - Comprehensive Vitest test suite covering multi-timeframe rules, snapping, drawing geometry, and time calculations.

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

## 🚀 Getting Started

### Development

```bash
npm run dev
```

### Production Build

```bash
npm run build
```

### Run Tests

```bash
npm test
```

### Verify Project (Build, Lint, Format, Types, Tests)

```bash
npm run verify
```

### Generate Test Datasets (.json & .json.gz)

```bash
python test_data/generate_test_data.py
```
