# Forex Candlestick Chart & Multi-Timeframe Directional Line Viewer

A high-performance Forex candlestick charting web application built with **React**, **TypeScript**, **Tailwind CSS**, and **Lightweight Charts** (TradingView).

It supports importing candlestick data and technical lines via **plain JSON** (`.json`) or **compressed GZIP** (`.gz`, `.json.gz`) files, with full multi-timeframe navigation (`D1`, `H4`, `H1`, `M15`, `M5`, `M2`), 1-way downward inheritance, Market Structure (HH/HL, LH/LL), and TradingView-style sub-candle wick snapping.

---

## JSON Schema Specification

```jsonc
{
  "symbol": "EUR/USD",
  "title": "EUR/USD Multi-Timeframe Market Structure",
  "group": "ICT Cases",
  "description": "Multi-timeframe analysis with drawings, delta candles, and replay steps.",
  "timezone": "UTC+7",
  "defaultTimeframe": "H4",
  "info": { "Session": "London", "Bias": "Bullish" },
  "timeframeUnits": {
    "D1": 86400,
    "H4": 14400,
    "H1": 3600,
    "M15": 900,
    "M5": 300,
  },
  "timeframeConversions": [{ "from": "H4", "to": "M5", "ratio": 48 }],

  "commonDrawings": [
    {
      "id": "global-zone-1",
      "type": "zone",
      "color": "#3b82f6",
      "fromTime": 1704067200,
      "toTime": 1704153600,
      "topPrice": 1.08,
      "bottomPrice": 1.07,
      "label": "HTF Range",
    },
  ],

  "timeframes": {
    "H4": {
      "candles": [
        {
          "time": 1704067200,
          "open": 1.072,
          "high": 1.078,
          "low": 1.071,
          "close": 1.075,
          "labels": [
            {
              "id": "lbl-1",
              "text": "BOS",
              "position": "above",
              "pointPrice": "high",
            },
          ],
          "news": [
            {
              "id": "news-1",
              "title": "US CPI",
              "impact": "high",
              "description": "Core CPI YoY",
            },
          ],
          "pois": [
            {
              "topPrice": 1.074,
              "bottomPrice": 1.072,
              "text": "OB",
              "mode": "infinite",
            },
          ],
        },
      ],
      "drawings": [
        {
          "id": "h4-ms-1",
          "type": "line",
          "direction": "up",
          "color": "#38bdf8",
          "element": "H4 Market Structure",
          "fromTime": 1704067200,
          "toTime": 1704600000,
          "sourceTimeframe": "H4",
          "stretch": true,
        },
        {
          "id": "h4-zone-1",
          "type": "zone",
          "color": "#0ea5e9",
          "fillColor": "rgba(14,165,233,0.12)",
          "borderStyle": "dashed",
          "fromTime": 1704067200,
          "toTime": 1704600000,
          "topPrice": 1.079,
          "bottomPrice": 1.071,
          "label": "Demand",
        },
        {
          "id": "h4-poi-1",
          "type": "poi",
          "color": "#8a264c",
          "fromTime": 1704067200,
          "topPrice": 1.074,
          "bottomPrice": 1.072,
          "mode": "finite",
          "candleCount": 12,
          "text": "H4 POI",
          "showCenterLine": true,
        },
        {
          "id": "h4-pibo-1",
          "type": "pibo",
          "color": "#fb7185",
          "fromTime": 1704067200,
          "toTime": 1704600000,
          "fromPrice": "low",
          "toPrice": "high",
          "startLevel": 0,
          "endLevel": 1.618,
          "levels": [
            0,
            0.5,
            { "level": 0.618, "color": "#f59e0b", "lineStyle": "dashed" },
            1,
          ],
          "zones": [
            {
              "fromLevel": 0.618,
              "toLevel": 0.786,
              "color": "red",
              "opacity": 0.2,
            },
          ],
          "extendRight": true,
          "exactTimeframeOnly": true,
          "visible": true,
        },
      ],
    },
    "M5": {
      "candlesDelta": {
        "s": 100000,
        "t": [1704067200, 300],
        "o": [107200, 0],
        "h": [300, 150],
        "l": [100, 80],
        "c": [200, 50],
        "e": { "1": { "labels": [{ "text": "FVG", "position": "below" }] } },
      },
      "drawings": [],
    },
  },

  "steps": [
    {
      "id": "step-1",
      "time": 1704067500,
      "title": "London Open Expansion",
      "description": "Price taps H4 POI and forms M5 BOS.",
      "commonDrawings": { "hide": ["global-zone-1"] },
      "timeframes": {
        "H4": {
          "candles": [
            {
              "time": 1704081600,
              "open": 1.075,
              "high": 1.081,
              "low": 1.074,
              "close": 1.08,
            },
          ],
          "drawings": {
            "add": [
              {
                "id": "h4-ms-2",
                "type": "line",
                "direction": "up",
                "color": "#10b981",
                "fromTime": 1704067200,
                "toTime": 1704081600,
              },
            ],
            "update": [{ "id": "h4-poi-1", "toTime": 1704081600 }],
            "hide": ["h4-zone-1"],
            "remove": ["h4-ms-1"],
          },
          "candleUpdates": [
            {
              "time": 1704067200,
              "addLabels": [
                { "id": "lbl-2", "text": "Sweep", "position": "below" },
              ],
              "updateLabels": [{ "id": "lbl-1", "text": "BOS+" }],
              "hideLabels": [],
              "removeLabels": [],
              "addNews": [
                { "id": "news-2", "title": "FOMC", "impact": "high" },
              ],
              "updateNews": [{ "id": "news-1", "impact": "medium" }],
              "removeNews": [],
            },
          ],
        },
      },
    },
  ],
}
```

---

## Deployment Guide & DIY Process

See the complete, step-by-step guide on configuring Cloudflare Pages, GitHub Secrets, Branch Protection, and the operational process for future deployments at: **[Detailed Installation & Deployment Guide (DEPLOYMENT.md)](DEPLOYMENT.md)**
