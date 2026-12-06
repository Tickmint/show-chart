#!/usr/bin/env python3
"""
Forex Candlestick, Market Structure & POI / Key Level Test Data Generator
- Timeframes: Exactly 3 timeframes: M5 (300s), M2 (120s), M1 (60s).
- Hierarchical Market Structure Cycle:
    * M5: Largest macro structure spanning the entire dataset (Swings 1 to 6).
    * M2: Formed STRICTLY in the LATEST pullback (Swing 5: LL4 -> LH5) and pulse wave (Swing 6: LH5 -> LL6)
      as price tests the M5 Key Level at LH5 and M5 POI at LL4.
    * M1: Formed STRICTLY in M2's latest pullback/pulse wave (M2 Swing 5).
- Key Levels & POI Requirements:
    * Key Level Finite: Originates at HL2, extends horizontally across until Leg 4 breaks below
      it explicitly executed by 2 consecutive Bearish Marubozu candles.
    * POI Finite: Originates on the rally leg (HL2 -> HH3), extends horizontally across until
      the downward leg cuts through it.
    * Key Level Infinite ("Key Level Infi"): Originates at LH5, extends infinitely to the right.
    * POI Infinite ("POI Infi"): Originates at LL4 level on Leg 6 continuation, extends infinitely to the right.
    * Imbalance (Fair Value Gap - FVG): Formed by a 3-candle sequence where Candle 2 has a large
      impulsive displacement body and Candle 1 High < Candle 3 Low (untouched gap).
- Downward-only inheritance: POIs/drawings on lower timeframes do NOT appear on higher timeframes.
- Outputs both plain JSON (.json) and compressed GZIP (.json.gz).
"""

import os
import sys
import json
import gzip
import random
from typing import Dict, List, Any, Optional
from datetime import datetime, timezone


def generate_smooth_swing(
    start_p: float,
    end_p: float,
    count: int,
    vol: float,
    decimals: int,
    start_time: int,
    time_step: int = 60
) -> List[Dict[str, Any]]:
    """Generates continuous candlestick series along a price swing path with realistic wicks and bodies."""
    candles = []
    curr_p = start_p

    for i in range(count):
        remaining = count - i
        step_target = (end_p - curr_p) / remaining
        c_open = curr_p
        drift = step_target + (random.random() - 0.48) * (vol * 0.45)
        c_close = c_open + drift

        # Generate realistic forex wicks
        w_up = abs(random.gauss(0, vol * 0.35))
        w_dn = abs(random.gauss(0, vol * 0.35))
        c_high = max(c_open, c_close) + w_up
        c_low = min(c_open, c_close) - w_dn

        # Clamp low and high
        c_high = max(c_high, max(c_open, c_close) + 0.00001)
        c_low = min(c_low, min(c_open, c_close) - 0.00001)

        candles.append({
            "time": start_time + i * time_step,
            "open": round(c_open, decimals),
            "high": round(c_high, decimals),
            "low": round(c_low, decimals),
            "close": round(c_close, decimals)
        })
        curr_p = c_close

    return candles


def generate_base_m1_candles(
    start_time: int,
    total_count: int,
    base_price: float,
    volatility: float
) -> List[Dict[str, Any]]:
    """Generates continuous base M1 candlestick series (1200 candles) with clean fractal market structures.
    Total M1: 1200 candles (M5: 240 candles, M2: 600 candles).
    Macro M5 Swings:
      - Swing 1 (0..199 = M5 0..39): L0 -> H1
      - Swing 2 (200..349 = M5 40..69): H1 -> HL2 (smooth macro pullback, no LTF drawings here)
      - Swing 3 (350..599 = M5 70..119): HL2 -> HH3 (contains M5 FVG Imbalance and Finite POI)
      - Swing 4 (600..849 = M5 120..169): HH3 -> LL4 (contains 2 M5 Marubozu breakout candles breaking Key Level)
      - Swing 5 (850..1024 = M5 170..204): LL4 -> LH5 (Latest Pullback -> M2 forms internal rally into M5 Key Level at LH5)
      - Swing 6 (1025..1199 = M5 205..239): LH5 -> LL6 (Latest Impulse -> M2 breaks Key Level & M1 forms micro structure)
    """
    decimals = 5 if base_price < 20 else 2

    # Proportional price targets for M5 Macro Structure
    p_l0 = base_price
    p_h1 = base_price * 1.0055
    p_hl2 = base_price * 1.0022
    p_hh3 = base_price * 1.0090
    p_ll4 = base_price * 0.9960
    p_lh5 = base_price * 1.0015
    p_ll6 = base_price * 0.9935

    candles: List[Dict[str, Any]] = []

    # -------------------------------------------------------------
    # 1. Swing 1: M1 0..199 (M5 0..39) -> L0 to H1 (Impulse Up)
    # -------------------------------------------------------------
    sw1 = generate_smooth_swing(p_l0, p_h1, 200, volatility, decimals, start_time)
    candles.extend(sw1)

    # -------------------------------------------------------------
    # 2. Swing 2: M1 200..349 (M5 40..69) -> H1 to HL2 (Smooth Macro Pullback)
    # -------------------------------------------------------------
    t200 = start_time + 200 * 60
    sw2 = generate_smooth_swing(candles[-1]["close"], p_hl2, 150, volatility, decimals, t200)
    candles.extend(sw2)

    # -------------------------------------------------------------
    # 3. Swing 3: M1 350..599 (M5 70..119) -> HL2 to HH3 (Macro Rally Up)
    # Contains M5 FVG Imbalance and M5 Finite POI
    # -------------------------------------------------------------
    t350 = start_time + 350 * 60
    sw3 = generate_smooth_swing(candles[-1]["close"], p_hh3, 250, volatility, decimals, t350)
    candles.extend(sw3)

    # -------------------------------------------------------------
    # 4. Swing 4: M1 600..849 (M5 120..169) -> HH3 to LL4 (Macro Plunge Down)
    # Crosses M5 FVG, M5 POI, and breaks M5 Key Level (HL2) with 2 Marubozu candles
    # -------------------------------------------------------------
    t600 = start_time + 600 * 60
    sw4 = generate_smooth_swing(candles[-1]["close"], p_ll4, 250, volatility, decimals, t600)
    candles.extend(sw4)

    # -------------------------------------------------------------
    # 5. Swing 5 & 6: M1 850..1199 (M5 170..239, M2 425..599)
    # LATEST PULLBACK & LATEST IMPULSE WAVE:
    # Here, smaller timeframe M2 develops its structure at the latest M5 Key Level (LH5) and POI (LL4)!
    # -------------------------------------------------------------
    p_m2_h1 = base_price * 0.9990
    p_m2_hl2 = base_price * 0.9975
    p_m2_ll4 = base_price * 0.9955
    p_m2_lh5 = base_price * 0.9980

    # M2 Sw1: 850..899 (50 candles = M2 425..449) -> LL4 to M2 H1
    t850 = start_time + 850 * 60
    candles.extend(generate_smooth_swing(candles[-1]["close"], p_m2_h1, 50, volatility, decimals, t850))

    # M2 Sw2: 900..939 (40 candles = M2 450..469) -> M2 H1 to M2 HL2
    t900 = start_time + 900 * 60
    candles.extend(generate_smooth_swing(candles[-1]["close"], p_m2_hl2, 40, volatility, decimals, t900))

    # M2 Sw3: 940..1024 (85 candles = M2 470..512) -> M2 HL2 to M2 HH3 (= M5 LH5, testing M5 Key Level!)
    t940 = start_time + 940 * 60
    candles.extend(generate_smooth_swing(candles[-1]["close"], p_lh5, 85, volatility, decimals, t940))

    # M2 Sw4: 1025..1109 (85 candles = M2 513..554) -> M2 HH3 to M2 LL4 (Breakout plunge from M5 Key Level)
    t1025 = start_time + 1025 * 60
    candles.extend(generate_smooth_swing(candles[-1]["close"], p_m2_ll4, 85, volatility, decimals, t1025))

    # M2 Sw5: 1110..1159 (50 candles = M2 555..579) -> M2 LL4 to M2 LH5 (latest pullback wave of M2)
    # Inside this wave, M1 forms its micro structure!
    p_m1_h1 = base_price * 0.9968
    p_m1_hl2 = base_price * 0.9962
    p_m1_hh3 = p_m2_lh5
    p_m1_ll4 = base_price * 0.9958
    p_m1_lh5 = base_price * 0.9965
    t1110 = start_time + 1110 * 60
    candles.extend(generate_smooth_swing(candles[-1]["close"], p_m1_h1, 8, volatility * 0.5, decimals, t1110))
    candles.extend(generate_smooth_swing(candles[-1]["close"], p_m1_hl2, 8, volatility * 0.5, decimals, t1110 + 8 * 60))
    candles.extend(generate_smooth_swing(candles[-1]["close"], p_m1_hh3, 12, volatility * 0.5, decimals, t1110 + 16 * 60))
    candles.extend(generate_smooth_swing(candles[-1]["close"], p_m1_ll4, 10, volatility * 0.5, decimals, t1110 + 28 * 60))
    candles.extend(generate_smooth_swing(candles[-1]["close"], p_m1_lh5, 7, volatility * 0.5, decimals, t1110 + 38 * 60))
    candles.extend(generate_smooth_swing(candles[-1]["close"], p_m2_lh5, 5, volatility * 0.5, decimals, t1110 + 45 * 60))

    # M2 Sw6: 1160..1199 (40 candles = M2 580..599) -> M2 LH5 to M2 LL6 = M5 LL6 (Pulse wave continuation)
    t1160 = start_time + 1160 * 60
    candles.extend(generate_smooth_swing(candles[-1]["close"], p_ll6, 40, volatility, decimals, t1160))

    # =========================================================================
    # INJECT TEXTBOOK IMBALANCE (FAIR VALUE GAP - FVG)
    # Bullish FVG: Candle 1 High < Candle 3 Low (Displacement candle 2 creates untouched gap)
    # =========================================================================
    # 1. M5 Imbalance: M5 candles 90, 91, 92 (M1 candles 450..464)
    fvg_bottom_m5 = round(candles[449]["close"] + volatility * 1.5, decimals)
    for i in range(450, 455):
        candles[i]["high"] = min(candles[i]["high"], fvg_bottom_m5)
        candles[i]["open"] = min(candles[i]["open"], fvg_bottom_m5)
        candles[i]["close"] = min(candles[i]["close"], fvg_bottom_m5)
        candles[i]["low"] = min(candles[i]["low"], fvg_bottom_m5)
    candles[452]["high"] = fvg_bottom_m5  # Candle 1 High = fvg_bottom_m5

    curr_fvg = fvg_bottom_m5
    step_fvg = (volatility * 1.8)
    for i in range(455, 460):
        c_open = curr_fvg
        c_close = c_open + step_fvg
        candles[i]["open"] = round(c_open, decimals)
        candles[i]["high"] = round(c_close + volatility * 0.1, decimals)
        candles[i]["low"] = round(c_open - volatility * 0.05, decimals)
        candles[i]["close"] = round(c_close, decimals)
        curr_fvg = c_close

    fvg_top_m5 = round(fvg_bottom_m5 + volatility * 2.2, decimals)
    for i in range(460, 465):
        candles[i]["low"] = max(candles[i]["low"], fvg_top_m5)
        candles[i]["open"] = max(candles[i]["open"], fvg_top_m5)
        candles[i]["close"] = max(candles[i]["close"], fvg_top_m5)
        candles[i]["high"] = max(candles[i]["high"], fvg_top_m5 + volatility * 0.5)
    candles[461]["low"] = fvg_top_m5  # Candle 3 Low = fvg_top_m5

    # 2. M2 Imbalance: In the latest wave M2 Sw3, M2 candles 495, 496, 497 (M1 candles 990..995)
    fvg_bottom_m2 = round(candles[989]["close"] + volatility * 0.8, decimals)
    candles[990]["high"] = fvg_bottom_m2
    candles[991]["high"] = fvg_bottom_m2
    # Candle 496 displacement:
    candles[992]["open"] = round(fvg_bottom_m2 + volatility * 0.1, decimals)
    candles[992]["close"] = round(fvg_bottom_m2 + volatility * 1.6, decimals)
    candles[992]["high"] = candles[992]["close"]
    candles[992]["low"] = candles[992]["open"]
    candles[993]["open"] = candles[992]["close"]
    candles[993]["close"] = round(candles[992]["close"] + volatility * 1.2, decimals)
    candles[993]["high"] = candles[993]["close"]
    candles[993]["low"] = candles[993]["open"]
    # Candle 497:
    fvg_top_m2 = round(fvg_bottom_m2 + volatility * 1.4, decimals)
    candles[994]["low"] = max(candles[994]["low"], fvg_top_m2)
    candles[994]["open"] = max(candles[994]["open"], fvg_top_m2)
    candles[994]["close"] = max(candles[994]["close"], fvg_top_m2 + volatility * 0.4)
    candles[994]["high"] = max(candles[994]["high"], candles[994]["close"] + volatility * 0.2)
    candles[995]["low"] = max(candles[995]["low"], fvg_top_m2)
    candles[995]["open"] = candles[994]["close"]
    candles[995]["close"] = candles[995]["open"] + volatility * 0.2
    candles[995]["high"] = candles[995]["close"] + volatility * 0.1

    # 3. M1 Imbalance: In the latest wave M1 Sw3, M1 candles 1130, 1131, 1132
    fvg_bottom_m1 = round(candles[1129]["close"] + volatility * 0.4, decimals)
    candles[1130]["high"] = fvg_bottom_m1
    candles[1130]["close"] = round(fvg_bottom_m1 - volatility * 0.2, decimals)
    candles[1130]["open"] = round(fvg_bottom_m1 - volatility * 0.4, decimals)
    candles[1130]["low"] = candles[1130]["open"]

    fvg_top_m1 = round(fvg_bottom_m1 + volatility * 0.7, decimals)
    candles[1131]["open"] = round(fvg_bottom_m1 + volatility * 0.1, decimals)
    candles[1131]["close"] = round(fvg_top_m1 + volatility * 0.5, decimals)
    candles[1131]["high"] = candles[1131]["close"]
    candles[1131]["low"] = candles[1131]["open"]

    candles[1132]["low"] = fvg_top_m1
    candles[1132]["open"] = candles[1131]["close"]
    candles[1132]["close"] = round(candles[1132]["open"] + volatility * 0.2, decimals)
    candles[1132]["high"] = candles[1132]["close"]

    # =========================================================================
    # INJECT 2 CONSECUTIVE BEARISH MARUBOZU CANDLES AT KEY LEVEL BREAKOUT
    # (Solid red body, zero wicks: open == high, close == low)
    # =========================================================================
    # 1. M5 Breakout: M5 candles 149 & 150 (M1 candles 745..754)
    p_mb_start = candles[744]["close"]
    step_m5_mb = (volatility * 1.5)
    for i in range(745, 755):
        c_open = p_mb_start
        c_close = round(c_open - step_m5_mb, decimals)
        candles[i]["open"] = round(c_open, decimals)
        candles[i]["high"] = round(c_open, decimals)  # Zero upper wick
        candles[i]["low"] = round(c_close, decimals)   # Zero lower wick
        candles[i]["close"] = round(c_close, decimals)
        p_mb_start = c_close

    # 2. M2 Breakout: In latest pulse wave M2 Sw4, M2 candles 536 & 537 (M1 candles 1072..1075)
    p_mb2_start = candles[1071]["close"]
    step_m2_mb = (volatility * 1.8)
    for i in range(1072, 1076):
        c_open = p_mb2_start
        c_close = round(c_open - step_m2_mb, decimals)
        candles[i]["open"] = round(c_open, decimals)
        candles[i]["high"] = round(c_open, decimals)
        candles[i]["low"] = round(c_close, decimals)
        candles[i]["close"] = round(c_close, decimals)
        p_mb2_start = c_close

    # 3. M1 Breakout: In latest pulse wave M1 Sw4, M1 candles 1144 & 1145
    p_mb1_start = candles[1143]["close"]
    step_m1_mb = (volatility * 2.0)
    for i in range(1144, 1146):
        c_open = p_mb1_start
        c_close = round(c_open - step_m1_mb, decimals)
        candles[i]["open"] = round(c_open, decimals)
        candles[i]["high"] = round(c_open, decimals)
        candles[i]["low"] = round(c_close, decimals)
        candles[i]["close"] = round(c_close, decimals)
        p_mb1_start = c_close

    # Final sanitation: ensure all candles have valid OHLC
    for c in candles:
        c["high"] = max(c["high"], c["open"], c["close"])
        c["low"] = min(c["low"], c["open"], c["close"])

    return candles


def aggregate_chunk(chunk: List[Dict[str, Any]], decimals: int) -> Dict[str, Any]:
    """Aggregates a contiguous chunk of base candles into a single higher-TF candle."""
    c_time = chunk[0]["time"]
    c_open = chunk[0]["open"]
    c_high = max(c["high"] for c in chunk)
    c_low = min(c["low"] for c in chunk)
    c_close = chunk[-1]["close"]

    cand_data: Dict[str, Any] = {
        "time": c_time,
        "open": round(c_open, decimals),
        "high": round(c_high, decimals),
        "low": round(c_low, decimals),
        "close": round(c_close, decimals)
    }

    chunk_news = []
    for c in chunk:
        if "news" in c and c["news"]:
            chunk_news.extend(c["news"])
    if chunk_news:
        cand_data["news"] = chunk_news
    return cand_data


def aggregate_candles(
    base_candles: List[Dict[str, Any]],
    group_size: int,
    decimals: int
) -> List[Dict[str, Any]]:
    """Aggregates base smaller candles into larger timeframe candles (M1 -> M2 -> M5)."""
    aggregated = []
    for i in range(0, len(base_candles), group_size):
        chunk = base_candles[i:i + group_size]
        if chunk:
            aggregated.append(aggregate_chunk(chunk, decimals))
    return aggregated


NEWS_TEMPLATES = [
    {
        "title": "US Non-Farm Payrolls (NFP)",
        "impact": "high",
        "description": "Actual: 254K vs Forecast: 147K - employment surged."
    },
    {
        "title": "Fed Interest Rate Decision",
        "impact": "high",
        "description": "Fed maintains policy trajectory with 25 bps shift."
    },
    {
        "title": "US Core CPI Inflation MoM",
        "impact": "high",
        "description": "Core consumer prices rise 0.3% MoM."
    },
    {
        "title": "ECB Monetary Policy Statement",
        "impact": "high",
        "description": "President notes balanced risks to economic growth."
    },
    {
        "title": "Retail Sales MoM",
        "impact": "medium",
        "description": "Consumer spending advanced 0.4% in latest report."
    },
    {
        "title": "Initial Jobless Claims",
        "impact": "medium",
        "description": "Weekly claims dropped to 218K beating expectations."
    },
    {
        "title": "Manufacturing PMI",
        "impact": "medium",
        "description": "Survey indicates expansion above the 50 neutral mark."
    },
    {
        "title": "Services PMI",
        "impact": "medium",
        "description": "Business activity in the services sector strengthened."
    },
    {
        "title": "Trade Balance",
        "impact": "low",
        "description": "Goods and services trade gap narrowed moderately."
    },
    {
        "title": "Wholesale Inventories",
        "impact": "low",
        "description": "Inventories increased slightly by 0.2%."
    }
]

LABEL_TEMPLATES = [
    {"text": "Bullish Order Block (OB)", "position": "below"},
    {"text": "Bearish Order Block (OB)", "position": "above"},
    {"text": "Break of Structure (BOS)", "position": "above"},
    {"text": "Change of Character (CHoCH)", "position": "below"},
    {"text": "Liquidity Sweep (BSL)", "position": "above"},
    {"text": "Liquidity Sweep (SSL)", "position": "below"},
    {"text": "Fair Value Gap (FVG)", "position": "above"},
    {"text": "Asian Session High", "position": "above"},
    {"text": "New York Open", "position": "below"},
]


def inject_random_news_and_labels(
    m1_candles: List[Dict[str, Any]],
    m2_candles: List[Dict[str, Any]],
    m5_candles: List[Dict[str, Any]],
    rng: random.Random
):
    """Randomly injects 0, 1, or multiple news items and callout labels with true/false visibility."""
    # 1. Random News on M1 candles (some with 1, some with 2 or 3 items)
    news_indices = sorted(rng.sample(range(20, len(m1_candles) - 20), k=18))
    for idx in news_indices:
        num_items = rng.choices([1, 2, 3], weights=[0.65, 0.25, 0.10])[0]
        items = rng.sample(NEWS_TEMPLATES, k=min(num_items, len(NEWS_TEMPLATES)))
        m1_candles[idx]["news"] = [
            {
                "id": f"news-{m1_candles[idx]['time']}-{k+1}",
                "title": item["title"],
                "impact": item["impact"],
                "description": item["description"],
                "time": m1_candles[idx]["time"] + k * 60
            }
            for k, item in enumerate(items)
        ]

    # Re-aggregate news into M2 and M5
    for i, m2_c in enumerate(m2_candles):
        c_chunk = m1_candles[i * 2 : (i + 1) * 2]
        c_news = [n for c in c_chunk if "news" in c for n in c["news"]]
        if c_news:
            m2_c["news"] = c_news

    for i, m5_c in enumerate(m5_candles):
        c_chunk = m1_candles[i * 5 : (i + 1) * 5]
        c_news = [n for c in c_chunk if "news" in c for n in c["news"]]
        if c_news:
            m5_c["news"] = c_news

    # 2. Random Callout Labels across timeframes (with random true/false visibility)
    def add_labels_to_candles(c_list: List[Dict[str, Any]], count: int, tf: str):
        indices = sorted(rng.sample(range(10, len(c_list) - 10), k=min(count, len(c_list) - 20)))
        for k, idx in enumerate(indices):
            tmpl = LABEL_TEMPLATES[k % len(LABEL_TEMPLATES)]
            is_visible = (k % 3 != 0)  # 2/3 true, 1/3 false to test default true/false
            label_obj = {
                "id": f"label-{tf}-{c_list[idx]['time']}-{k+1}",
                "text": tmpl["text"],
                "position": tmpl.get("position", "auto"),
                "visible": is_visible,
                "timeframe": tf,
                "sourceTimeframe": tf
            }
            c_list[idx]["labels"] = [label_obj]
            c_list[idx]["label"] = label_obj

    add_labels_to_candles(m5_candles, 8, "M5")
    add_labels_to_candles(m2_candles, 10, "M2")
    add_labels_to_candles(m1_candles, 12, "M1")


MIN_REPLAY_STEP_COUNT = 600
MAX_REPLAY_STEP_COUNT = 1000


def build_replay_steps(
    base_m1_candles: List[Dict[str, Any]],
    pair_slug: str,
    volatility: float,
    decimals: int,
    seed: int,
    selected_timeframes: Optional[List[str]] = None,
) -> List[Dict[str, Any]]:
    """Builds random 50-200 cumulative replay steps with forming candles across selected timeframes and drawing/news/label mutations."""
    active_tfs = selected_timeframes if selected_timeframes else ["M5", "M2", "M1"]
    primary_tf = active_tfs[0]
    primary_prefix = primary_tf.lower()
    primary_unit = {"M5": 300, "M2": 120, "M1": 60}[primary_tf]

    rng = random.Random(seed + 777)
    step_count = rng.randint(MIN_REPLAY_STEP_COUNT, MAX_REPLAY_STEP_COUNT)
    candles_per_step = 3
    total_future_m1 = step_count * candles_per_step

    last_candle = base_m1_candles[-1]
    start_time = last_candle["time"] + 60
    start_price = last_candle["close"]

    future_m1: List[Dict[str, Any]] = []
    curr_p = start_price
    curr_t = start_time
    remaining = total_future_m1
    leg_idx = 0
    while remaining > 0:
        leg_len = min(remaining, rng.randint(24, 36))
        direction = 1 if leg_idx % 2 == 0 else -1
        target_p = curr_p + direction * volatility * rng.uniform(1.8, 4.2)
        leg = generate_smooth_swing(curr_p, target_p, leg_len, volatility * 0.9, decimals, curr_t, 60)
        future_m1.extend(leg)
        curr_p = leg[-1]["close"]
        curr_t = leg[-1]["time"] + 60
        remaining -= leg_len
        leg_idx += 1

    # Inject shaped swings for 24 position scenarios (8 order types x 3 variants)
    # Each scenario occupies a 7-step window (21 M1 candles), starting at step 8 (offset 21 M1).
    scenario_specs = [
        ("buy-market", "long", "cancelled"),
        ("buy-market", "long", "no-edit"),
        ("buy-market", "long", "edited"),
        ("sell-market", "short", "cancelled"),
        ("sell-market", "short", "no-edit"),
        ("sell-market", "short", "edited"),
        ("buy-instant", "long", "cancelled"),
        ("buy-instant", "long", "no-edit"),
        ("buy-instant", "long", "edited"),
        ("sell-instant", "short", "cancelled"),
        ("sell-instant", "short", "no-edit"),
        ("sell-instant", "short", "edited"),
        ("buy-limit", "long", "cancelled"),
        ("buy-limit", "long", "no-edit"),
        ("buy-limit", "long", "edited"),
        ("buy-stop", "long", "cancelled"),
        ("buy-stop", "long", "no-edit"),
        ("buy-stop", "long", "edited"),
        ("sell-limit", "short", "cancelled"),
        ("sell-limit", "short", "no-edit"),
        ("sell-limit", "short", "edited"),
        ("sell-stop", "short", "cancelled"),
        ("sell-stop", "short", "no-edit"),
        ("sell-stop", "short", "edited"),
    ]

    min_tick = 10 ** (-decimals)
    # Ensure each 54-M1 window has clean range on start candle & directional excursion on middle candles
    for sc_idx, (order_kind, _, _) in enumerate(scenario_specs):
        add_step_idx = 10 + sc_idx * 22
        base_m1_idx = (add_step_idx - 1) * candles_per_step
        if base_m1_idx + 53 >= len(future_m1):
            continue
        # Ensure start candle has enough wick range for instant-entry (entry != open, low <= entry <= high)
        c_start_m1 = future_m1[base_m1_idx]
        c_start_m1["high"] = round(max(c_start_m1["high"], c_start_m1["open"] + max(volatility * 1.2, min_tick * 6)), decimals)
        c_start_m1["low"] = round(min(c_start_m1["low"], c_start_m1["open"] - max(volatility * 1.2, min_tick * 6)), decimals)

        # Shape middle M1 candles (offset +24..+42) so pending orders always have clean excursion beyond start candle
        mid_start = base_m1_idx + 24
        mid_end = base_m1_idx + 42
        anchor_open = c_start_m1["open"]
        if order_kind in ("buy-limit", "sell-stop"):
            dip_low = round(anchor_open - max(volatility * 4.5, min_tick * 25), decimals)
            for m_i in range(mid_start, mid_end + 1):
                future_m1[m_i]["low"] = round(min(future_m1[m_i]["low"], dip_low), decimals)
                future_m1[m_i]["close"] = round(min(future_m1[m_i]["close"], dip_low + volatility * 0.5), decimals)
                future_m1[m_i]["high"] = max(future_m1[m_i]["high"], future_m1[m_i]["open"], future_m1[m_i]["close"])
                future_m1[m_i]["low"] = min(future_m1[m_i]["low"], future_m1[m_i]["open"], future_m1[m_i]["close"])
        elif order_kind in ("buy-stop", "sell-limit"):
            spike_high = round(anchor_open + max(volatility * 4.5, min_tick * 25), decimals)
            for m_i in range(mid_start, mid_end + 1):
                future_m1[m_i]["high"] = round(max(future_m1[m_i]["high"], spike_high), decimals)
                future_m1[m_i]["close"] = round(max(future_m1[m_i]["close"], spike_high - volatility * 0.5), decimals)
                future_m1[m_i]["high"] = max(future_m1[m_i]["high"], future_m1[m_i]["open"], future_m1[m_i]["close"])
                future_m1[m_i]["low"] = min(future_m1[m_i]["low"], future_m1[m_i]["open"], future_m1[m_i]["close"])

    if len(future_m1) >= 6:
        news_count = max(4, int(len(future_m1) * 0.12))
        news_indices = sorted(
            rng.sample(range(len(future_m1)), k=min(news_count, len(future_m1)))
        )
        for pos_idx, f_idx in enumerate(news_indices):
            if pos_idx == 0:
                num_items = 1
            elif pos_idx == 1:
                num_items = rng.choice([2, 3])
            else:
                num_items = rng.choices([1, 2, 3], weights=[0.65, 0.25, 0.10])[0]
            items = rng.sample(NEWS_TEMPLATES, k=min(num_items, len(NEWS_TEMPLATES)))
            future_m1[f_idx]["news"] = [
                {
                    "id": f"step-news-{pair_slug}-{future_m1[f_idx]['time']}-{k + 1}",
                    "title": item["title"],
                    "impact": item["impact"],
                    "description": item["description"],
                    "time": future_m1[f_idx]["time"] + k * 60,
                }
                for k, item in enumerate(items)
            ]

    all_m1 = base_m1_candles + future_m1
    base_len = len(base_m1_candles)
    cutoffs = [
        base_len + (idx + 1) * candles_per_step
        for idx in range(step_count)
    ]

    active_poi_id: Optional[str] = None
    tf_group_sizes = {"M5": 5, "M2": 2, "M1": 1}
    primary_group = tf_group_sizes[primary_tf]

    def compute_tf_delta(prev_c: int, curr_c: int, group_size: int) -> List[Dict[str, Any]]:
        if group_size == 1:
            delta_m1: List[Dict[str, Any]] = []
            for c in all_m1[prev_c:curr_c]:
                entry: Dict[str, Any] = {
                    "time": c["time"],
                    "open": c["open"],
                    "high": c["high"],
                    "low": c["low"],
                    "close": c["close"],
                }
                if c.get("news"):
                    entry["news"] = c["news"]
                delta_m1.append(entry)
            return delta_m1
        start_bucket = prev_c // group_size
        end_bucket = (curr_c - 1) // group_size
        return [
            aggregate_chunk(
                all_m1[b * group_size : min((b + 1) * group_size, curr_c)],
                decimals,
            )
            for b in range(start_bucket, end_bucket + 1)
        ]

    prev_cutoff = base_len
    prev_last_primary = aggregate_chunk(
        all_m1[((base_len - 1) // primary_group) * primary_group : base_len],
        decimals,
    )

    steps: List[Dict[str, Any]] = []
    for step_idx, cutoff in enumerate(cutoffs, start=1):
        step_time = all_m1[cutoff - 1]["time"]
        patches_by_tf = {
            tf: {"candles": compute_tf_delta(prev_cutoff, cutoff, tf_group_sizes[tf])}
            for tf in active_tfs
        }

        primary_patch = patches_by_tf[primary_tf]
        latest_primary = primary_patch["candles"][-1]
        prev_primary = prev_last_primary

        step_obj: Dict[str, Any] = {
            "id": f"step-{step_idx}",
            "time": step_time,
            "timeframes": patches_by_tf,
        }

        if step_idx == 1:
            # Step 1 intentionally omits title/description to test hidden label
            zone_low = round(latest_primary["low"], decimals)
            zone_high = round(latest_primary["high"] + volatility * 0.8, decimals)
            primary_patch["drawings"] = {
                "add": [
                    {
                        "id": f"{primary_prefix}-{pair_slug}-replay-zone-1",
                        "type": "zone",
                        "color": "#06b6d4",
                        "fillColor": "rgba(6, 182, 212, 0.16)",
                        "borderColor": "#06b6d4",
                        "element": "Replay Liquidity Zone",
                        "displayName": "Replay Liquidity Zone",
                        "sourceTimeframe": primary_tf,
                        "fromTime": latest_primary["time"],
                        "toTime": latest_primary["time"] + primary_unit * 3,
                        "topPrice": zone_high,
                        "bottomPrice": zone_low,
                        "label": "New Zone",
                        "showLabel": True,
                        "visible": True,
                    }
                ]
            }
            news_tpl = rng.choice(NEWS_TEMPLATES)
            primary_patch["candleUpdates"] = [
                {
                    "time": latest_primary["time"],
                    "addNews": [
                        {
                            "id": f"news-{pair_slug}-step1",
                            "title": news_tpl["title"],
                            "impact": news_tpl["impact"],
                            "description": news_tpl["description"],
                        }
                    ],
                }
            ]
        elif step_idx == 2:
            step_obj["title"] = "POI Infinite -> Finite"
            step_obj["description"] = f"{primary_tf} POI bị chạm và chuyển sang dạng hữu hạn, kèm nhãn mới."
            primary_patch["drawings"] = {
                "update": [
                    {
                        "id": f"{primary_prefix}-{pair_slug}-poi-infinite",
                        "mode": "finite",
                        "isInfinite": False,
                        "toTime": latest_primary["time"],
                        "text": "POI Mitigated (Finite)",
                    }
                ]
            }
            primary_patch["candleUpdates"] = [
                {
                    "time": latest_primary["time"],
                    "addLabels": [
                        {
                            "id": f"lbl-{pair_slug}-step2",
                            "text": "Mitigated",
                            "position": "above",
                            "pointPrice": "high",
                            "color": "#f59e0b",
                            "visible": True,
                        }
                    ],
                }
            ]
        elif step_idx == 3:
            # Step 3 omits title/description; hides old POI, bounds KeyLevel, adds line
            primary_patch["drawings"] = {
                "hide": [f"{primary_prefix}-{pair_slug}-poi-finite"],
                "update": [
                    {
                        "id": f"{primary_prefix}-{pair_slug}-kl-infinite",
                        "mode": "finite",
                        "isInfinite": False,
                        "toTime": latest_primary["time"],
                        "color": "#ef4444",
                        "text": "Key Level Ended",
                    }
                ],
                "add": [
                    {
                        "id": f"{primary_prefix}-{pair_slug}-replay-line-3",
                        "type": "line",
                        "direction": "up",
                        "color": "#10b981",
                        "element": "Replay Impulse Line",
                        "displayName": "Replay Impulse Line",
                        "sourceTimeframe": primary_tf,
                        "fromTime": prev_primary["time"],
                        "toTime": latest_primary["time"],
                        "fromPrice": "low",
                        "toPrice": "high",
                        "lineWidth": 2,
                        "visible": True,
                    }
                ],
            }
        elif step_idx == step_count:
            step_obj["title"] = "Final Target & News"
            poi_low = round(latest_primary["low"] - volatility * 0.6, decimals)
            poi_high = round(latest_primary["low"], decimals)
            primary_patch["drawings"] = {
                "add": [
                    {
                        "id": f"{primary_prefix}-{pair_slug}-replay-poi-final",
                        "type": "poi",
                        "mode": "infinite",
                        "isInfinite": True,
                        "color": "#ec4899",
                        "element": "Replay Final Target POI",
                        "displayName": "Replay Final Target POI",
                        "sourceTimeframe": primary_tf,
                        "fromTime": latest_primary["time"],
                        "topPrice": poi_high,
                        "bottomPrice": poi_low,
                        "text": "Final Target POI",
                        "visible": True,
                    }
                ]
            }
            news_tpl = rng.choice(NEWS_TEMPLATES)
            primary_patch["candleUpdates"] = [
                {
                    "time": latest_primary["time"],
                    "addNews": [
                        {
                            "id": f"news-{pair_slug}-step{step_idx}",
                            "title": news_tpl["title"],
                            "impact": news_tpl["impact"],
                            "description": news_tpl["description"],
                        }
                    ],
                }
            ]
        elif step_idx == 4:
            step_obj["title"] = "Target POI Created"
            poi_low = round(latest_primary["low"] - volatility * 0.6, decimals)
            poi_high = round(latest_primary["low"], decimals)
            active_poi_id = f"{primary_prefix}-{pair_slug}-replay-poi-4"
            primary_patch["drawings"] = {
                "add": [
                    {
                        "id": active_poi_id,
                        "type": "poi",
                        "mode": "infinite",
                        "isInfinite": True,
                        "color": "#a855f7",
                        "element": "Replay Target POI",
                        "displayName": "Replay Target POI",
                        "sourceTimeframe": primary_tf,
                        "fromTime": latest_primary["time"],
                        "topPrice": poi_high,
                        "bottomPrice": poi_low,
                        "text": "Target POI",
                        "visible": True,
                    }
                ]
            }
            news_tpl = rng.choice(NEWS_TEMPLATES)
            primary_patch["candleUpdates"] = [
                {
                    "time": latest_primary["time"],
                    "addNews": [
                        {
                            "id": f"news-{pair_slug}-step4",
                            "title": news_tpl["title"],
                            "impact": news_tpl["impact"],
                            "description": news_tpl["description"],
                        }
                    ],
                }
            ]
        elif step_idx % 12 == 5:
            step_obj["title"] = "Break of Structure (BOS)"
            primary_patch["drawings"] = {
                "add": [
                    {
                        "id": f"{primary_prefix}-{pair_slug}-replay-line-{step_idx}",
                        "type": "line",
                        "direction": "up",
                        "color": "#0ea5e9",
                        "element": "Replay Structure Line",
                        "displayName": "Replay Structure Line",
                        "sourceTimeframe": primary_tf,
                        "fromTime": prev_primary["time"],
                        "toTime": latest_primary["time"],
                        "fromPrice": "low",
                        "toPrice": "high",
                        "lineWidth": 2,
                        "visible": True,
                    }
                ]
            }
            primary_patch["candleUpdates"] = [
                {
                    "time": latest_primary["time"],
                    "addLabels": [
                        {
                            "id": f"lbl-{pair_slug}-step{step_idx}",
                            "text": "BOS",
                            "position": "above",
                            "pointPrice": "high",
                            "color": "#0ea5e9",
                            "visible": True,
                        }
                    ],
                }
            ]
        elif step_idx % 12 == 8 and active_poi_id:
            step_obj["title"] = "POI Mitigated"
            primary_patch["drawings"] = {
                "update": [
                    {
                        "id": active_poi_id,
                        "mode": "finite",
                        "isInfinite": False,
                        "toTime": latest_primary["time"],
                        "text": "POI Mitigated (Finite)",
                    }
                ]
            }
            active_poi_id = None
            primary_patch["candleUpdates"] = [
                {
                    "time": latest_primary["time"],
                    "addLabels": [
                        {
                            "id": f"lbl-{pair_slug}-step{step_idx}",
                            "text": "Mitigated",
                            "position": "below",
                            "pointPrice": "low",
                            "color": "#a855f7",
                            "visible": True,
                        }
                    ],
                }
            ]
        elif step_idx % 12 == 10:
            step_obj["title"] = "Liquidity Sweep & Fresh POI"
            poi_low = round(latest_primary["low"] - volatility * 0.5, decimals)
            poi_high = round(latest_primary["low"], decimals)
            active_poi_id = f"{primary_prefix}-{pair_slug}-replay-poi-{step_idx}"
            primary_patch["drawings"] = {
                "add": [
                    {
                        "id": active_poi_id,
                        "type": "poi",
                        "mode": "infinite",
                        "isInfinite": True,
                        "color": "#14b8a6",
                        "element": "Replay Demand POI",
                        "displayName": "Replay Demand POI",
                        "sourceTimeframe": primary_tf,
                        "fromTime": latest_primary["time"],
                        "topPrice": poi_high,
                        "bottomPrice": poi_low,
                        "text": "Fresh Demand POI",
                        "visible": True,
                    }
                ]
            }
            primary_patch["candleUpdates"] = [
                {
                    "time": latest_primary["time"],
                    "addLabels": [
                        {
                            "id": f"lbl-{pair_slug}-step{step_idx}",
                            "text": "Sweep",
                            "position": "below",
                            "pointPrice": "low",
                            "color": "#14b8a6",
                            "visible": True,
                        }
                    ],
                }
            ]
        elif step_idx % 10 == 7:
            news_tpl = rng.choice(NEWS_TEMPLATES)
            primary_patch["candleUpdates"] = [
                {
                    "time": latest_primary["time"],
                    "addNews": [
                        {
                            "id": f"news-{pair_slug}-step{step_idx}",
                            "title": news_tpl["title"],
                            "impact": news_tpl["impact"],
                            "description": news_tpl["description"],
                        }
                    ],
                }
            ]
        elif step_idx % 14 == 0:
            step_obj["title"] = "Order Block Zone"
            zone_low = round(latest_primary["low"], decimals)
            zone_high = round(latest_primary["high"] + volatility * 0.5, decimals)
            primary_patch["drawings"] = {
                "add": [
                    {
                        "id": f"{primary_prefix}-{pair_slug}-replay-zone-{step_idx}",
                        "type": "zone",
                        "color": "#f59e0b",
                        "fillColor": "rgba(245, 158, 11, 0.16)",
                        "borderColor": "#f59e0b",
                        "element": "Replay Order Block",
                        "displayName": "Replay Order Block",
                        "sourceTimeframe": primary_tf,
                        "fromTime": latest_primary["time"],
                        "toTime": latest_primary["time"] + primary_unit * 4,
                        "topPrice": zone_high,
                        "bottomPrice": zone_low,
                        "label": "OB Zone",
                        "showLabel": True,
                        "visible": True,
                    }
                ]
            }

        steps.append(step_obj)
        prev_cutoff = cutoff
        prev_last_primary = latest_primary

    # Inject 24 step-based position scenarios (8 order types x 3 variants) with guaranteed OHLC geometry
    all_primary_full = aggregate_candles(
        all_m1,
        primary_group,
        decimals,
    )
    primary_by_time = {c["time"]: c for c in all_primary_full}

    def merge_drawing_mutation(step_dict: Dict[str, Any], mut_key: str, item: Dict[str, Any]) -> None:
        tf_p = step_dict["timeframes"][primary_tf]
        drawings_p = tf_p.setdefault("drawings", {})
        drawings_p.setdefault(mut_key, []).append(item)

    def get_primary_last_time_at_step(s_idx_1based: int) -> int:
        cutoff_len = base_len + s_idx_1based * candles_per_step
        bucket_start = ((cutoff_len - 1) // primary_group) * primary_group
        return all_m1[bucket_start]["time"]

    for sc_idx, (order_kind, side, variant) in enumerate(scenario_specs):
        add_step_num = 10 + sc_idx * 22
        if add_step_num + 18 > len(steps):
            continue
        start_time_p = get_primary_last_time_at_step(add_step_num)
        start_c = primary_by_time[start_time_p]

        action_step_num = add_step_num + 8
        while action_step_num < len(steps) and get_primary_last_time_at_step(action_step_num) <= start_time_p:
            action_step_num += 1
        end_step_num = min(len(steps), max(add_step_num + 18, action_step_num + 6))

        action_time_p = get_primary_last_time_at_step(action_step_num)
        end_time_p = get_primary_last_time_at_step(end_step_num)

        window_candles = [
            c for c in all_primary_full
            if start_time_p <= c["time"] <= end_time_p
        ]
        later_candles = [c for c in window_candles if c["time"] > start_time_p]
        if not later_candles:
            continue

        pre_action_candles = [
            c for c in window_candles
            if start_time_p <= c["time"] <= action_time_p
        ]

        pos_id = f"{primary_prefix}-{pair_slug}-pos-{order_kind}-{variant}"
        color = "#22c55e" if side == "long" else "#ef4444"

        if order_kind in ("buy-market", "sell-market"):
            entry_p = round(start_c["open"], decimals)
        elif order_kind in ("buy-instant", "sell-instant"):
            cand_up = round((start_c["open"] + start_c["high"]) / 2.0, decimals)
            cand_dn = round((start_c["open"] + start_c["low"]) / 2.0, decimals)
            if abs(cand_up - start_c["open"]) > min_tick and start_c["low"] <= cand_up <= start_c["high"]:
                entry_p = cand_up
            elif abs(cand_dn - start_c["open"]) > min_tick and start_c["low"] <= cand_dn <= start_c["high"]:
                entry_p = cand_dn
            else:
                entry_p = round(
                    start_c["high"] if abs(start_c["high"] - start_c["open"]) > min_tick else start_c["low"],
                    decimals,
                )
        elif order_kind in ("buy-limit", "sell-stop"):
            if variant == "cancelled":
                min_pre = min(c["low"] for c in pre_action_candles)
                entry_p = round(min_pre - max(volatility * 3.0, min_tick * 15), decimals)
            else:
                min_later = min(c["low"] for c in later_candles)
                if min_later < start_c["low"] - min_tick * 2:
                    entry_p = round((min_later + min(start_c["low"] - min_tick * 2, max(c["high"] for c in later_candles))) / 2.0, decimals)
                    if not any(c["low"] <= entry_p <= c["high"] for c in later_candles) or entry_p >= start_c["low"]:
                        target_c = min(later_candles, key=lambda c: c["low"])
                        entry_p = round(min(start_c["low"] - min_tick * 2, (target_c["low"] + min(target_c["high"], start_c["low"] - min_tick)) / 2.0), decimals)
                else:
                    entry_p = round(start_c["low"] - max(volatility * 2.0, min_tick * 10), decimals)
        else:
            if variant == "cancelled":
                max_pre = max(c["high"] for c in pre_action_candles)
                entry_p = round(max_pre + max(volatility * 3.0, min_tick * 15), decimals)
            else:
                max_later = max(c["high"] for c in later_candles)
                if max_later > start_c["high"] + min_tick * 2:
                    target_c = max(later_candles, key=lambda c: c["high"])
                    entry_p = round(max(start_c["high"] + min_tick * 2, (target_c["high"] + max(target_c["low"], start_c["high"] + min_tick)) / 2.0), decimals)
                else:
                    entry_p = round(start_c["high"] + max(volatility * 2.0, min_tick * 10), decimals)

        sl_dist = max(volatility * 3.0, min_tick * 15)
        tp_dist = max(volatility * 6.0, min_tick * 30)
        sl_p = round(entry_p - sl_dist if side == "long" else entry_p + sl_dist, decimals)
        tp_p = round(entry_p + tp_dist if side == "long" else entry_p - tp_dist, decimals)

        add_drawing: Dict[str, Any] = {
            "id": pos_id,
            "type": "position",
            "side": side,
            "color": color,
            "element": f"{primary_tf} {order_kind.upper()} ({variant})",
            "displayName": f"{primary_tf} {order_kind.upper()} ({variant})",
            "description": f"Step replay {order_kind} order - {variant}",
            "timeframe": primary_tf,
            "sourceTimeframe": primary_tf,
            "fromTime": start_time_p,
            "toTime": end_time_p,
            "entryPrice": entry_p,
            "stopLoss": sl_p,
            "takeProfit": tp_p,
            "visible": True,
        }
        merge_drawing_mutation(steps[add_step_num - 1], "add", add_drawing)

        if variant == "cancelled":
            merge_drawing_mutation(
                steps[action_step_num - 1],
                "update",
                {
                    "id": pos_id,
                    "status": "cancelled",
                    "cancelledTime": action_time_p,
                    "editedAt": action_time_p,
                },
            )
        elif variant == "edited":
            new_sl = round(
                entry_p - sl_dist * 0.55 if side == "long" else entry_p + sl_dist * 0.55,
                decimals,
            )
            new_tp = round(
                entry_p + tp_dist * 1.35 if side == "long" else entry_p - tp_dist * 1.35,
                decimals,
            )
            merge_drawing_mutation(
                steps[action_step_num - 1],
                "update",
                {
                    "id": pos_id,
                    "stopLoss": new_sl,
                    "takeProfit": new_tp,
                    "editedAt": action_time_p,
                },
            )

    return steps


def create_forex_dataset(
    pair_name: str,
    base_price: float,
    volatility: float,
    title: Optional[str] = None,
    group: Optional[str] = None,
    extra_info: Optional[Dict[str, Any]] = None,
    case_num: int = 1,
    seed: Optional[int] = None,
    start_time: Optional[int] = None,
    include_steps: Optional[bool] = None,
    selected_timeframes: Optional[List[str]] = None,
) -> Dict[str, Any]:
    """Builds an aligned 1-timeframe or 3-timeframe (M5, M2, M1) dataset with clean SMC structure and 5 blocks per TF."""
    actual_seed = seed if seed is not None else ((hash(pair_name) + case_num * 99991) % 10000000)
    if selected_timeframes:
        active_tfs = list(selected_timeframes)
    else:
        tf_rng = random.Random(actual_seed + 131)
        if tf_rng.choice([True, False]):
            active_tfs = [tf_rng.choice(["M5", "M2", "M1"])]
        else:
            active_tfs = ["M5", "M2", "M1"]
    random.seed(actual_seed)
    base_start_time = start_time if start_time is not None else (1791158400 + (case_num - 1) * 86400)
    decimals = 5 if base_price < 20 else 2

    # 1. Base 1200 M1 candles (20 hours of continuous price action)
    total_m1 = 1200
    m1_candles = generate_base_m1_candles(base_start_time, total_m1, base_price, volatility)

    # 2. Synchronized Aggregations: M1 -> M2 (2x M1) and M1 -> M5 (5x M1)
    m2_candles = aggregate_candles(m1_candles, 2, decimals)  # 600 M2 candles
    m5_candles = aggregate_candles(m1_candles, 5, decimals)  # 240 M5 candles

    rng = random.Random(actual_seed + 42)
    inject_random_news_and_labels(m1_candles, m2_candles, m5_candles, rng)

    pair_slug = f"{pair_name.lower().replace('/', '_')}-c{case_num}"

    # ==========================================
    # SWING POINTS IDENTIFICATION
    # ==========================================
    # --- M5 Macro Structure Swing Points (Full dataset) ---
    m5_l0 = m5_candles[5]
    m5_h1 = m5_candles[39]
    m5_hl2 = m5_candles[69]   # Key Level trough
    m5_hh3 = m5_candles[119]  # Macro Higher High peak
    m5_ll4 = m5_candles[169]  # Macro Lower Low trough
    m5_lh5 = m5_candles[204]  # Macro Lower High peak
    m5_ll6 = m5_candles[239]  # Continuation Lower Low

    # --- M2 Internal Structure Swing Points (Nested in M5 latest pullback & pulse wave: M2 425..599) ---
    m2_l0 = m2_candles[425]
    m2_h1 = m2_candles[449]
    m2_hl2 = m2_candles[469]  # M2 Key Level trough
    m2_hh3 = m2_candles[512]  # M2 Higher High (reached M5 LH5 Key Level!)
    m2_ll4 = m2_candles[554]  # M2 Lower Low
    m2_lh5 = m2_candles[579]  # M2 Lower High
    m2_ll6 = m2_candles[599]  # M2 Continuation Low

    # --- M1 Micro Structure Swing Points (Nested in M2 latest pullback & pulse wave: M1 1110..1199) ---
    m1_l0 = m1_candles[1110]
    m1_h1 = m1_candles[1117]
    m1_hl2 = m1_candles[1125]  # M1 Key Level trough
    m1_hh3 = m1_candles[1138]  # M1 Higher High (Peak 1)
    m1_ll4 = m1_candles[1145]  # M1 Lower Low (Trough from 2 Marubozu breakout candles)
    m1_lh5 = m1_candles[1160]  # M1 Lower High (Peak 2 of retracement rally)
    m1_ll6 = m1_candles[1199]  # M1 Continuation Low (Lowest Low of downtrend plunge)

    # ==========================================
    # TIMEFRAME DRAWINGS
    # Exactly 6 Market Structure lines + Exactly 5 blocks per TF
    # ==========================================
    timeframes_dict = {
        # --- M5: Macro Market Structure ---
        "M5": {
            "candles": m5_candles,
            "drawings": [
                # 6 Market Structure Zigzag Lines (Grouped into 2 complete market structures: Bullish & Bearish)
                {
                    "id": f"m5-{pair_slug}-ms-leg1",
                    "type": "line",
                    "direction": "up",
                    "color": "#10b981",
                    "element": "M5 Bullish Market Structure",
                    "group": "M5 Bullish Market Structure",
                    "displayName": "M5 Leg 1 (L0 -> H1)",
                    "fromTime": m5_l0["time"],
                    "toTime": m5_h1["time"],
                    "lineWidth": 2.5,
                    "stretch": True,
                    "timeframe": "M5",
                    "sourceTimeframe": "M5",
                    "description": "M5 Impulse Swing Low to High (L0 -> H1)"
                },
                {
                    "id": f"m5-{pair_slug}-ms-leg2",
                    "type": "line",
                    "direction": "down",
                    "color": "#10b981",
                    "element": "M5 Bullish Market Structure",
                    "group": "M5 Bullish Market Structure",
                    "displayName": "M5 Leg 2 (H1 -> HL2)",
                    "fromTime": m5_h1["time"],
                    "toTime": m5_hl2["time"],
                    "lineWidth": 2.5,
                    "stretch": True,
                    "timeframe": "M5",
                    "sourceTimeframe": "M5",
                    "description": "M5 Pullback High to Higher Low (H1 -> HL2)"
                },
                {
                    "id": f"m5-{pair_slug}-ms-leg3",
                    "type": "line",
                    "direction": "up",
                    "color": "#10b981",
                    "element": "M5 Bullish Market Structure",
                    "group": "M5 Bullish Market Structure",
                    "displayName": "M5 Leg 3 (HL2 -> HH3)",
                    "fromTime": m5_hl2["time"],
                    "toTime": m5_hh3["time"],
                    "lineWidth": 2.5,
                    "stretch": True,
                    "timeframe": "M5",
                    "sourceTimeframe": "M5",
                    "description": "M5 Continuation Higher Low to Higher High (HL2 -> HH3)"
                },
                {
                    "id": f"m5-{pair_slug}-ms-leg4",
                    "type": "line",
                    "direction": "down",
                    "color": "#ef4444",
                    "element": "M5 Bearish Market Structure",
                    "group": "M5 Bearish Market Structure",
                    "displayName": "M5 Leg 4 (HH3 -> LL4)",
                    "fromTime": m5_hh3["time"],
                    "toTime": m5_ll4["time"],
                    "lineWidth": 2.5,
                    "stretch": True,
                    "timeframe": "M5",
                    "sourceTimeframe": "M5",
                    "description": "M5 Breakout Drop Higher High to Lower Low (HH3 -> LL4)"
                },
                {
                    "id": f"m5-{pair_slug}-ms-leg5",
                    "type": "line",
                    "direction": "up",
                    "color": "#f97316",
                    "element": "M5 Bearish Market Structure",
                    "group": "M5 Bearish Market Structure",
                    "displayName": "M5 Leg 5 (LL4 -> LH5)",
                    "fromTime": m5_ll4["time"],
                    "toTime": m5_lh5["time"],
                    "lineWidth": 2.5,
                    "stretch": True,
                    "timeframe": "M5",
                    "sourceTimeframe": "M5",
                    "description": "M5 Retracement Lower Low to Lower High (LL4 -> LH5)"
                },
                {
                    "id": f"m5-{pair_slug}-ms-leg6",
                    "type": "line",
                    "direction": "down",
                    "color": "#ef4444",
                    "element": "M5 Bearish Market Structure",
                    "group": "M5 Bearish Market Structure",
                    "displayName": "M5 Leg 6 (LH5 -> LL6)",
                    "fromTime": m5_lh5["time"],
                    "toTime": m5_ll6["time"],
                    "lineWidth": 2.5,
                    "stretch": True,
                    "timeframe": "M5",
                    "sourceTimeframe": "M5",
                    "description": "M5 Continuation Lower High to Lower Low (LH5 -> LL6)"
                },
                {
                    "id": f"m5-{pair_slug}-demand-zone",
                    "type": "zone",
                    "color": "#06b6d4",
                    "element": "M5 Market Structure Demand Zone",
                    "displayName": "M5 Demand Zone",
                    "fromTime": m5_candles[0]["time"],
                    "toTime": m5_candles[4]["time"],
                    "paddingRatio": 0.05,
                    "stretch": False,
                    "timeframe": "M5",
                    "sourceTimeframe": "M5",
                    "description": "M5 Demand Zone"
                },
                # Block 1: Key Level Finite (Originates at HL2, broken by 2 Marubozu candles 149 & 150)
                {
                    "id": f"m5-{pair_slug}-kl-finite",
                    "type": "poi",
                    "color": "#8a264c",
                    "element": "M5 Market Structure Key Level (Finite)",
                    "displayName": "M5 - KL (Finite)",
                    "description": "M5 - KL (Finite)",
                    "timeframe": "M5",
                    "sourceTimeframe": "M5",
                    "fromTime": m5_hl2["time"],
                    "topPrice": round(m5_hl2["low"] * 1.0004, decimals),
                    "bottomPrice": round(m5_hl2["low"] * 0.9996, decimals),
                    "candleCount": 82  # Spans M5 69 to 150 (ending at 2nd Marubozu breakout candle)
                },
                # Block 2: Key Level Infinite (Originates at LH5 lower high resistance)
                {
                    "id": f"m5-{pair_slug}-kl-infinite",
                    "type": "poi",
                    "color": "#8a264c",
                    "element": "M5 Market Structure Key Level (Infinite)",
                    "displayName": "M5 - KL (Infinite)",
                    "description": "M5 - KL (Infinite)",
                    "timeframe": "M5",
                    "sourceTimeframe": "M5",
                    "fromTime": m5_lh5["time"],
                    "topPrice": round(m5_lh5["high"] * 1.0004, decimals),
                    "bottomPrice": round(m5_lh5["high"] * 0.9996, decimals),
                    "isInfinite": True
                },
                # Block 3: POI Finite (Originates on Leg 3 rally, extends until Leg 4 cuts through)
                {
                    "id": f"m5-{pair_slug}-poi-finite",
                    "type": "poi",
                    "color": "#0d9488",
                    "element": "M5 Market Structure POI (Finite)",
                    "displayName": "M5 - POI (Finite)",
                    "description": "M5 - POI (Finite)",
                    "timeframe": "M5",
                    "sourceTimeframe": "M5",
                    "fromTime": m5_candles[82]["time"],
                    "topPrice": round(m5_candles[82]["high"] * 1.0003, decimals),
                    "bottomPrice": round(m5_candles[82]["high"] * 0.9997, decimals),
                    "candleCount": 59  # Spans M5 82 to 140
                },
                # Block 4: POI Infinite (Originates at LL4 level on downward leg, extends infinitely right)
                {
                    "id": f"m5-{pair_slug}-poi-infinite",
                    "type": "poi",
                    "color": "#0d9488",
                    "element": "M5 Market Structure POI (Infinite)",
                    "displayName": "M5 - POI (Infinite)",
                    "description": "M5 - POI (Infinite)",
                    "timeframe": "M5",
                    "sourceTimeframe": "M5",
                    "fromTime": m5_candles[222]["time"],
                    "topPrice": round(m5_ll4["low"] * 1.0004, decimals),
                    "bottomPrice": round(m5_ll4["low"] * 0.9996, decimals),
                    "isInfinite": True
                },
                # Block 5: Imbalance (Textbook 3-candle Fair Value Gap [Candle 90 High < Candle 92 Low])
                {
                    "id": f"m5-{pair_slug}-imbalance",
                    "type": "poi",
                    "color": "#0284c7",
                    "element": "M5 Market Structure Imbalance",
                    "displayName": "M5 - Imbalance",
                    "description": "M5 - Imbalance",
                    "timeframe": "M5",
                    "sourceTimeframe": "M5",
                    "fromTime": m5_candles[91]["time"],
                    "topPrice": round(m5_candles[92]["low"], decimals),
                    "bottomPrice": round(m5_candles[90]["high"], decimals),
                    "candleCount": 5
                },
                # Pibonacci for POI Wave (Leg 3: HL2 -> HH3)
                {
                    "id": f"m5-{pair_slug}-pibo-leg3",
                    "type": "pibo",
                    "color": "#38bdf8",
                    "lineColor": "#38bdf8",
                    "zoneColor": "#ef4444",
                    "element": "M5 Market Structure Pibo Leg 3 (0.618-0.8)",
                    "displayName": "M5 Pibo Leg 3 (0.618 - 0.8)",
                    "description": "M5 Fibonacci Retracement on POI leg HL2 -> HH3",
                    "timeframe": "M5",
                    "sourceTimeframe": "M5",
                    "fromTime": m5_hl2["time"],
                    "toTime": m5_hh3["time"],
                    "fromPrice": round(m5_hl2["low"], decimals),
                    "toPrice": round(m5_hh3["high"], decimals),
                    "startLevel": 0,
                    "endLevel": 1,
                    "zones": [
                        {
                            "fromLevel": 0.618,
                            "toLevel": 0.8,
                            "color": "#ef4444"
                        }
                    ]
                },
                # Pibonacci for POI Wave (Leg 6: LH5 -> LL6)
                {
                    "id": f"m5-{pair_slug}-pibo-leg6",
                    "type": "pibo",
                    "color": "#fb7185",
                    "lineColor": "#fb7185",
                    "zoneColor": "#ef4444",
                    "element": "M5 Market Structure Pibo Leg 6 (0.618-0.8)",
                    "displayName": "M5 Pibo Leg 6 (0.618 - 0.8)",
                    "description": "M5 Fibonacci Retracement on POI leg LH5 -> LL6",
                    "timeframe": "M5",
                    "sourceTimeframe": "M5",
                    "fromTime": m5_lh5["time"],
                    "toTime": m5_ll6["time"],
                    "fromPrice": round(m5_lh5["high"], decimals),
                    "toPrice": round(m5_ll6["low"], decimals),
                    "startLevel": 0,
                    "endLevel": 1,
                    "zones": [
                        {
                            "fromLevel": 0.618,
                            "toLevel": 0.8,
                            "color": "#ef4444"
                        }
                    ]
                }
            ]
        },

        # --- M2: Internal Market Structure (STRICTLY in M5 LATEST Pullback & Pulse Wave: M2 425..599) ---
        "M2": {
            "candles": m2_candles,
            "drawings": [
                # 6 Market Structure Zigzag Lines (Grouped into 2 complete market structures: Bullish & Bearish)
                {
                    "id": f"m2-{pair_slug}-ms-leg1",
                    "type": "line",
                    "direction": "up",
                    "color": "#10b981",
                    "element": "M2 Bullish Market Structure",
                    "group": "M2 Bullish Market Structure",
                    "displayName": "M2 Leg 1 (L0 -> H1)",
                    "fromTime": m2_l0["time"],
                    "toTime": m2_h1["time"],
                    "lineWidth": 2,
                    "stretch": True,
                    "timeframe": "M2",
                    "sourceTimeframe": "M2",
                    "description": "M2 Impulse Low to High (L0 -> H1)"
                },
                {
                    "id": f"m2-{pair_slug}-ms-leg2",
                    "type": "line",
                    "direction": "down",
                    "color": "#10b981",
                    "element": "M2 Bullish Market Structure",
                    "group": "M2 Bullish Market Structure",
                    "displayName": "M2 Leg 2 (H1 -> HL2)",
                    "fromTime": m2_h1["time"],
                    "toTime": m2_hl2["time"],
                    "lineWidth": 2,
                    "stretch": True,
                    "timeframe": "M2",
                    "sourceTimeframe": "M2",
                    "description": "M2 Pullback High to Higher Low (H1 -> HL2)"
                },
                {
                    "id": f"m2-{pair_slug}-ms-leg3",
                    "type": "line",
                    "direction": "up",
                    "color": "#10b981",
                    "element": "M2 Bullish Market Structure",
                    "group": "M2 Bullish Market Structure",
                    "displayName": "M2 Leg 3 (HL2 -> HH3)",
                    "fromTime": m2_hl2["time"],
                    "toTime": m2_hh3["time"],
                    "lineWidth": 2,
                    "stretch": True,
                    "timeframe": "M2",
                    "sourceTimeframe": "M2",
                    "description": "M2 Continuation Higher Low to Higher High (HL2 -> HH3)"
                },
                {
                    "id": f"m2-{pair_slug}-ms-leg4",
                    "type": "line",
                    "direction": "down",
                    "color": "#ef4444",
                    "element": "M2 Bearish Market Structure",
                    "group": "M2 Bearish Market Structure",
                    "displayName": "M2 Leg 4 (HH3 -> LL4)",
                    "fromTime": m2_hh3["time"],
                    "toTime": m2_ll4["time"],
                    "lineWidth": 2,
                    "stretch": True,
                    "timeframe": "M2",
                    "sourceTimeframe": "M2",
                    "description": "M2 Breakout Drop Higher High to Lower Low (HH3 -> LL4)"
                },
                {
                    "id": f"m2-{pair_slug}-ms-leg5",
                    "type": "line",
                    "direction": "up",
                    "color": "#f97316",
                    "element": "M2 Bearish Market Structure",
                    "group": "M2 Bearish Market Structure",
                    "displayName": "M2 Leg 5 (LL4 -> LH5)",
                    "fromTime": m2_ll4["time"],
                    "toTime": m2_lh5["time"],
                    "lineWidth": 2,
                    "stretch": True,
                    "timeframe": "M2",
                    "sourceTimeframe": "M2",
                    "description": "M2 Retracement Lower Low to Lower High (LL4 -> LH5)"
                },
                {
                    "id": f"m2-{pair_slug}-ms-leg6",
                    "type": "line",
                    "direction": "down",
                    "color": "#ef4444",
                    "element": "M2 Bearish Market Structure",
                    "group": "M2 Bearish Market Structure",
                    "displayName": "M2 Leg 6 (LH5 -> LL6)",
                    "fromTime": m2_lh5["time"],
                    "toTime": m2_ll6["time"],
                    "lineWidth": 2,
                    "stretch": True,
                    "timeframe": "M2",
                    "sourceTimeframe": "M2",
                    "description": "M2 Continuation Lower High to Lower Low (LH5 -> LL6)"
                },
                {
                    "id": f"m2-{pair_slug}-scalp-box",
                    "type": "box",
                    "color": "#ec4899",
                    "element": "M2 Market Structure Scalp Box",
                    "displayName": "M2 Scalp Box",
                    "fromTime": m2_candles[425]["time"],
                    "toTime": m2_candles[428]["time"],
                    "paddingRatio": 0.05,
                    "stretch": False,
                    "timeframe": "M2",
                    "sourceTimeframe": "M2",
                    "description": "M2 Scalp Box"
                },
                # Block 1: Key Level Finite (Originates at M2 HL2, broken by 2 Marubozu candles 536 & 537)
                {
                    "id": f"m2-{pair_slug}-kl-finite",
                    "type": "poi",
                    "color": "#8a264c",
                    "element": "M2 Market Structure Key Level (Finite)",
                    "displayName": "M2 - KL (Finite)",
                    "description": "M2 - KL (Finite)",
                    "timeframe": "M2",
                    "sourceTimeframe": "M2",
                    "fromTime": m2_hl2["time"],
                    "topPrice": round(m2_hl2["low"] * 1.0003, decimals),
                    "bottomPrice": round(m2_hl2["low"] * 0.9997, decimals),
                    "candleCount": 69  # Spans M2 469 to 537
                },
                # Block 2: Key Level Infinite (Originates at M2 LH5 lower high)
                {
                    "id": f"m2-{pair_slug}-kl-infinite",
                    "type": "poi",
                    "color": "#8a264c",
                    "element": "M2 Market Structure Key Level (Infinite)",
                    "displayName": "M2 - KL (Infinite)",
                    "description": "M2 - KL (Infinite)",
                    "timeframe": "M2",
                    "sourceTimeframe": "M2",
                    "fromTime": m2_lh5["time"],
                    "topPrice": round(m2_lh5["high"] * 1.0003, decimals),
                    "bottomPrice": round(m2_lh5["high"] * 0.9997, decimals),
                    "isInfinite": True
                },
                # Block 3: POI Finite (Originates on Leg 3 rally, extends until Leg 4 cuts through)
                {
                    "id": f"m2-{pair_slug}-poi-finite",
                    "type": "poi",
                    "color": "#0d9488",
                    "element": "M2 Market Structure POI (Finite)",
                    "displayName": "M2 - POI (Finite)",
                    "description": "M2 - POI (Finite)",
                    "timeframe": "M2",
                    "sourceTimeframe": "M2",
                    "fromTime": m2_candles[485]["time"],
                    "topPrice": round(m2_candles[485]["high"] * 1.0003, decimals),
                    "bottomPrice": round(m2_candles[485]["high"] * 0.9997, decimals),
                    "candleCount": 46  # Spans M2 485 to 530
                },
                # Block 4: POI Infinite (Originates at M2 LL4 level, extends infinitely right)
                {
                    "id": f"m2-{pair_slug}-poi-infinite",
                    "type": "poi",
                    "color": "#0d9488",
                    "element": "M2 Market Structure POI (Infinite)",
                    "displayName": "M2 - POI (Infinite)",
                    "description": "M2 - POI (Infinite)",
                    "timeframe": "M2",
                    "sourceTimeframe": "M2",
                    "fromTime": m2_candles[588]["time"],
                    "topPrice": round(m2_ll4["low"] * 1.0003, decimals),
                    "bottomPrice": round(m2_ll4["low"] * 0.9997, decimals),
                    "isInfinite": True
                },
                # Block 5: Imbalance (Textbook 3-candle Fair Value Gap at M2 495..497)
                {
                    "id": f"m2-{pair_slug}-imbalance",
                    "type": "poi",
                    "color": "#0284c7",
                    "element": "M2 Market Structure Imbalance",
                    "displayName": "M2 - Imbalance",
                    "description": "M2 - Imbalance",
                    "timeframe": "M2",
                    "sourceTimeframe": "M2",
                    "fromTime": m2_candles[496]["time"],
                    "topPrice": round(m2_candles[497]["low"], decimals),
                    "bottomPrice": round(m2_candles[495]["high"], decimals),
                    "candleCount": 5
                },
                # Pibonacci for POI Wave (Leg 3: HL2 -> HH3)
                {
                    "id": f"m2-{pair_slug}-pibo-leg3",
                    "type": "pibo",
                    "color": "#38bdf8",
                    "lineColor": "#38bdf8",
                    "zoneColor": "#ef4444",
                    "element": "M2 Market Structure Pibo Leg 3 (0.618-0.8)",
                    "displayName": "M2 Pibo Leg 3 (0.618 - 0.8)",
                    "description": "M2 Fibonacci Retracement on POI leg HL2 -> HH3",
                    "timeframe": "M2",
                    "sourceTimeframe": "M2",
                    "fromTime": m2_hl2["time"],
                    "toTime": m2_hh3["time"],
                    "fromPrice": round(m2_hl2["low"], decimals),
                    "toPrice": round(m2_hh3["high"], decimals),
                    "startLevel": 0,
                    "endLevel": 1,
                    "zones": [
                        {
                            "fromLevel": 0.618,
                            "toLevel": 0.8,
                            "color": "#ef4444"
                        }
                    ]
                },
                # Pibonacci for POI Wave (Leg 6: LH5 -> LL6)
                {
                    "id": f"m2-{pair_slug}-pibo-leg6",
                    "type": "pibo",
                    "color": "#fb7185",
                    "lineColor": "#fb7185",
                    "zoneColor": "#ef4444",
                    "element": "M2 Market Structure Pibo Leg 6 (0.618-0.8)",
                    "displayName": "M2 Pibo Leg 6 (0.618 - 0.8)",
                    "description": "M2 Fibonacci Retracement on POI leg LH5 -> LL6",
                    "timeframe": "M2",
                    "sourceTimeframe": "M2",
                    "fromTime": m2_lh5["time"],
                    "toTime": m2_ll6["time"],
                    "fromPrice": round(m2_lh5["high"], decimals),
                    "toPrice": round(m2_ll6["low"], decimals),
                    "startLevel": 0,
                    "endLevel": 1,
                    "zones": [
                        {
                            "fromLevel": 0.618,
                            "toLevel": 0.8,
                            "color": "#ef4444"
                        }
                    ]
                }
            ]
        },

        # --- M1: Micro Market Structure (STRICTLY in M2 LATEST Pullback Wave: M1 1110..1159) ---
        "M1": {
            "candles": m1_candles,
            "drawings": [
                # 6 Market Structure Zigzag Lines (Grouped into 2 complete market structures: Bullish & Bearish)
                {
                    "id": f"m1-{pair_slug}-ms-leg1",
                    "type": "line",
                    "direction": "up",
                    "color": "#10b981",
                    "element": "M1 Bullish Market Structure",
                    "group": "M1 Bullish Market Structure",
                    "displayName": "M1 Leg 1 (L0 -> H1)",
                    "fromTime": m1_l0["time"],
                    "toTime": m1_h1["time"],
                    "lineWidth": 1.5,
                    "stretch": True,
                    "timeframe": "M1",
                    "sourceTimeframe": "M1",
                    "description": "M1 Impulse Low to High (L0 -> H1)"
                },
                {
                    "id": f"m1-{pair_slug}-ms-leg2",
                    "type": "line",
                    "direction": "down",
                    "color": "#10b981",
                    "element": "M1 Bullish Market Structure",
                    "group": "M1 Bullish Market Structure",
                    "displayName": "M1 Leg 2 (H1 -> HL2)",
                    "fromTime": m1_h1["time"],
                    "toTime": m1_hl2["time"],
                    "lineWidth": 1.5,
                    "stretch": True,
                    "timeframe": "M1",
                    "sourceTimeframe": "M1",
                    "description": "M1 Pullback High to Higher Low (H1 -> HL2)"
                },
                {
                    "id": f"m1-{pair_slug}-ms-leg3",
                    "type": "line",
                    "direction": "up",
                    "color": "#10b981",
                    "element": "M1 Bullish Market Structure",
                    "group": "M1 Bullish Market Structure",
                    "displayName": "M1 Leg 3 (HL2 -> HH3)",
                    "fromTime": m1_hl2["time"],
                    "toTime": m1_hh3["time"],
                    "lineWidth": 1.5,
                    "stretch": True,
                    "timeframe": "M1",
                    "sourceTimeframe": "M1",
                    "description": "M1 Continuation Higher Low to Higher High (HL2 -> HH3)"
                },
                {
                    "id": f"m1-{pair_slug}-ms-leg4",
                    "type": "line",
                    "direction": "down",
                    "color": "#ef4444",
                    "element": "M1 Bearish Market Structure",
                    "group": "M1 Bearish Market Structure",
                    "displayName": "M1 Leg 4 (HH3 -> LL4)",
                    "fromTime": m1_hh3["time"],
                    "toTime": m1_ll4["time"],
                    "lineWidth": 1.5,
                    "stretch": True,
                    "timeframe": "M1",
                    "sourceTimeframe": "M1",
                    "description": "M1 Breakout Drop Higher High to Lower Low (HH3 -> LL4)"
                },
                {
                    "id": f"m1-{pair_slug}-ms-leg5",
                    "type": "line",
                    "direction": "up",
                    "color": "#f97316",
                    "element": "M1 Bearish Market Structure",
                    "group": "M1 Bearish Market Structure",
                    "displayName": "M1 Leg 5 (LL4 -> LH5)",
                    "fromTime": m1_ll4["time"],
                    "toTime": m1_lh5["time"],
                    "lineWidth": 1.5,
                    "stretch": True,
                    "timeframe": "M1",
                    "sourceTimeframe": "M1",
                    "description": "M1 Retracement Lower Low to Lower High (LL4 -> LH5)"
                },
                {
                    "id": f"m1-{pair_slug}-ms-leg6",
                    "type": "line",
                    "direction": "down",
                    "color": "#ef4444",
                    "element": "M1 Bearish Market Structure",
                    "group": "M1 Bearish Market Structure",
                    "displayName": "M1 Leg 6 (LH5 -> LL6)",
                    "fromTime": m1_lh5["time"],
                    "toTime": m1_ll6["time"],
                    "lineWidth": 1.5,
                    "stretch": True,
                    "timeframe": "M1",
                    "sourceTimeframe": "M1",
                    "description": "M1 Continuation Lower High to Lower Low (LH5 -> LL6)"
                },
                # Block 1: Key Level Finite (Originates at M1 HL2, broken by 2 Marubozu candles 1144 & 1145)
                {
                    "id": f"m1-{pair_slug}-kl-finite",
                    "type": "poi",
                    "color": "#8a264c",
                    "element": "M1 Market Structure Key Level (Finite)",
                    "displayName": "M1 - KL (Finite)",
                    "description": "M1 - KL (Finite)",
                    "timeframe": "M1",
                    "sourceTimeframe": "M1",
                    "fromTime": m1_hl2["time"],
                    "topPrice": round(m1_hl2["low"] * 1.0002, decimals),
                    "bottomPrice": round(m1_hl2["low"] * 0.9998, decimals),
                    "candleCount": 21  # Spans M1 1125 to 1145
                },
                # Block 2: Key Level Infinite (Originates at M1 LH5 lower high)
                {
                    "id": f"m1-{pair_slug}-kl-infinite",
                    "type": "poi",
                    "color": "#8a264c",
                    "element": "M1 Market Structure Key Level (Infinite)",
                    "displayName": "M1 - KL (Infinite)",
                    "description": "M1 - KL (Infinite)",
                    "timeframe": "M1",
                    "sourceTimeframe": "M1",
                    "fromTime": m1_lh5["time"],
                    "topPrice": round(m1_lh5["high"] * 1.0002, decimals),
                    "bottomPrice": round(m1_lh5["high"] * 0.9998, decimals),
                    "isInfinite": True
                },
                # Block 3: POI Finite (Originates on Leg 3 rally, extends until Leg 4 cuts through)
                {
                    "id": f"m1-{pair_slug}-poi-finite",
                    "type": "poi",
                    "color": "#0d9488",
                    "element": "M1 Market Structure POI (Finite)",
                    "displayName": "M1 - POI (Finite)",
                    "description": "M1 - POI (Finite)",
                    "timeframe": "M1",
                    "sourceTimeframe": "M1",
                    "fromTime": m1_candles[1128]["time"],
                    "topPrice": round(m1_candles[1128]["high"] * 1.0002, decimals),
                    "bottomPrice": round(m1_candles[1128]["high"] * 0.9998, decimals),
                    "candleCount": 15  # Spans M1 1128 to 1142
                },
                # Block 4: POI Infinite (Originates at M1 LL4 level when downtrend continuation breaks through LL4 at candle 1179)
                {
                    "id": f"m1-{pair_slug}-poi-infinite",
                    "type": "poi",
                    "color": "#0d9488",
                    "element": "M1 Market Structure POI (Infinite)",
                    "displayName": "M1 - POI (Infinite)",
                    "description": "M1 - POI (Infinite)",
                    "timeframe": "M1",
                    "sourceTimeframe": "M1",
                    "fromTime": m1_candles[1179]["time"],
                    "topPrice": round(m1_ll4["low"] * 1.0002, decimals),
                    "bottomPrice": round(m1_ll4["low"] * 0.9998, decimals),
                    "isInfinite": True
                },
                # Block 5: Imbalance (Textbook 3-candle Fair Value Gap at M1 1130..1132)
                {
                    "id": f"m1-{pair_slug}-imbalance",
                    "type": "poi",
                    "color": "#0284c7",
                    "element": "M1 Market Structure Imbalance",
                    "displayName": "M1 - Imbalance",
                    "description": "M1 - Imbalance",
                    "timeframe": "M1",
                    "sourceTimeframe": "M1",
                    "fromTime": m1_candles[1131]["time"],
                    "topPrice": round(m1_candles[1132]["low"], decimals),
                    "bottomPrice": round(m1_candles[1130]["high"], decimals),
                    "candleCount": 4
                },
                # Pibonacci for POI Wave (Leg 3: HL2 -> HH3)
                {
                    "id": f"m1-{pair_slug}-pibo-leg3",
                    "type": "pibo",
                    "color": "#38bdf8",
                    "lineColor": "#38bdf8",
                    "zoneColor": "#ef4444",
                    "element": "M1 Market Structure Pibo Leg 3 (0.618-0.8)",
                    "displayName": "M1 Pibo Leg 3 (0.618 - 0.8)",
                    "description": "M1 Fibonacci Retracement on POI leg HL2 -> HH3",
                    "timeframe": "M1",
                    "sourceTimeframe": "M1",
                    "fromTime": m1_hl2["time"],
                    "toTime": m1_hh3["time"],
                    "fromPrice": round(m1_hl2["low"], decimals),
                    "toPrice": round(m1_hh3["high"], decimals),
                    "startLevel": 0,
                    "endLevel": 1,
                    "zones": [
                        {
                            "fromLevel": 0.618,
                            "toLevel": 0.8,
                            "color": "#ef4444"
                        }
                    ]
                },
                # Pibonacci for POI Wave (Leg 6: LH5 -> LL6)
                {
                    "id": f"m1-{pair_slug}-pibo-leg6",
                    "type": "pibo",
                    "color": "#fb7185",
                    "lineColor": "#fb7185",
                    "zoneColor": "#ef4444",
                    "element": "M1 Market Structure Pibo Leg 6 (0.618-0.8)",
                    "displayName": "M1 Pibo Leg 6 (0.618 - 0.8)",
                    "description": "M1 Fibonacci Retracement on POI leg LH5 -> LL6",
                    "timeframe": "M1",
                    "sourceTimeframe": "M1",
                    "fromTime": m1_lh5["time"],
                    "toTime": m1_ll6["time"],
                    "fromPrice": round(m1_lh5["high"], decimals),
                    "toPrice": round(m1_ll6["low"], decimals),
                    "startLevel": 0,
                    "endLevel": 1,
                    "zones": [
                        {
                            "fromLevel": 0.618,
                            "toLevel": 0.8,
                            "color": "#ef4444"
                        }
                    ]
                }
            ]
        }
    }

    all_timeframe_units = {
        "M5": 300,
        "M2": 120,
        "M1": 60
    }
    filtered_timeframes = {tf: timeframes_dict[tf] for tf in active_tfs if tf in timeframes_dict}
    filtered_units = {tf: all_timeframe_units[tf] for tf in active_tfs if tf in all_timeframe_units}

    is_single_tf = len(active_tfs) == 1
    structure_text = (
        f"{active_tfs[0]} Market Structure"
        if is_single_tf
        else "M5 Macro / M2 Internal / M1 Micro"
    )
    description_text = (
        f"{active_tfs[0]} Market Structure with POI, Key Level, and Imbalance blocks."
        if is_single_tf
        else "M5/M2/M1 Hierarchical Market Structure with POI, Key Level, and Imbalance blocks."
    )

    info_dict: Dict[str, Any] = {
        "Strategy": "Smart Money Concepts (SMC)",
        "Structure": structure_text,
        "Risk / Reward": "1:3.5",
    }
    if extra_info:
        info_dict.update(extra_info)

    res = {
        "symbol": pair_name,
        "title": title or f"{pair_name} Multi-Timeframe Market Structure & POI / Key Levels",
        "description": description_text,
        "info": info_dict,
        "timeframeUnits": filtered_units,
        "timeframes": filtered_timeframes
    }
    if group:
        res["group"] = group

    should_include_steps = (
        include_steps
        if include_steps is not None
        else random.Random(actual_seed + 99).choice([True, False])
    )
    if should_include_steps:
        res["steps"] = build_replay_steps(
            base_m1_candles=m1_candles,
            pair_slug=pair_slug,
            volatility=volatility,
            decimals=decimals,
            seed=actual_seed,
            selected_timeframes=active_tfs,
        )

    primary_tf = active_tfs[0]
    base_primary_candles = filtered_timeframes[primary_tf]["candles"]
    all_primary_by_time = {c["time"]: c for c in base_primary_candles}
    for step in res.get("steps", []):
        tf_patch = step.get("timeframes", {}).get(primary_tf, {})
        for c in tf_patch.get("candles", []):
            all_primary_by_time[c["time"]] = c
    all_primary_candles = sorted(all_primary_by_time.values(), key=lambda c: c["time"])

    pos_drawings = build_position_scenario_drawings(
        primary_tf=primary_tf,
        base_candles=base_primary_candles,
        all_candles=all_primary_candles,
        pair_slug=pair_slug,
        volatility=volatility,
        decimals=decimals,
    )
    filtered_timeframes[primary_tf].setdefault("drawings", []).extend(pos_drawings)

    return res


def build_position_scenario_drawings(
    primary_tf: str,
    base_candles: List[Dict[str, Any]],
    all_candles: List[Dict[str, Any]],
    pair_slug: str,
    volatility: float,
    decimals: int,
) -> List[Dict[str, Any]]:
    """Builds all 5 required Long/Short position scenarios in the same case item."""
    if len(base_candles) < 30:
        return []

    tf_prefix = primary_tf.lower()
    min_tick = 10 ** (-decimals)
    positions: List[Dict[str, Any]] = []

    # 1. Lệnh mở ngay tại đúng vị trí mở giá (BUY MARKET)
    s1_start_idx = min(20, len(base_candles) - 10)
    s1_end_idx = min(s1_start_idx + 25, len(base_candles) - 2)
    s1_c = base_candles[s1_start_idx]
    s1_entry = round(s1_c["open"], decimals)
    positions.append({
        "id": f"{tf_prefix}-{pair_slug}-pos-immediate-open",
        "type": "position",
        "side": "long",
        "color": "#22c55e",
        "element": f"{primary_tf} Pos 1: Immediate Open (Market)",
        "displayName": f"{primary_tf} Pos 1: Immediate Open",
        "description": "Order placed at candle open price (Market, fills immediately)",
        "timeframe": primary_tf,
        "sourceTimeframe": primary_tf,
        "fromTime": s1_c["time"],
        "toTime": base_candles[s1_end_idx]["time"],
        "entryPrice": s1_entry,
        "stopLoss": round(s1_entry - volatility * 3.0, decimals),
        "takeProfit": round(s1_entry + volatility * 6.0, decimals),
        "visible": True,
    })

    # 2. Lệnh chờ nhưng không mở được (Missed in base candles)
    s2_start_idx = min(15, len(base_candles) - 20)
    s2_end_idx = min(s2_start_idx + 18, len(base_candles) - 2)
    s2_win = base_candles[s2_start_idx : s2_end_idx + 1]
    s2_min_low = min(c["low"] for c in s2_win)
    s2_entry = round(s2_min_low - max(volatility * 6.0, min_tick * 20), decimals)
    positions.append({
        "id": f"{tf_prefix}-{pair_slug}-pos-pending-missed-base",
        "type": "position",
        "side": "long",
        "color": "#22c55e",
        "element": f"{primary_tf} Pos 2: Pending Missed (Base)",
        "displayName": f"{primary_tf} Pos 2: Pending Missed (Base)",
        "description": "Pending Buy Limit in base candles that expires unfilled",
        "timeframe": primary_tf,
        "sourceTimeframe": primary_tf,
        "fromTime": s2_win[0]["time"],
        "toTime": s2_win[-1]["time"],
        "entryPrice": s2_entry,
        "stopLoss": round(s2_entry - volatility * 3.0, decimals),
        "takeProfit": round(s2_entry + volatility * 6.0, decimals),
        "visible": True,
    })

    # 3. Lệnh chờ nhưng mở được (Pending filled on subsequent base candle)
    s3_first_idx = 5
    s3_end_idx = min(20, len(base_candles) - 2)
    s3_entry: Optional[float] = None
    s3_side = "short"
    for i in range(5, len(base_candles) - 15):
        fc = base_candles[i]
        for j in range(i + 1, min(i + 12, len(base_candles) - 2)):
            sc = base_candles[j]
            if sc["high"] > fc["high"] + min_tick * 4:
                low_bound = max(fc["high"] + min_tick * 2, sc["low"])
                if low_bound <= sc["high"]:
                    s3_first_idx = i
                    s3_end_idx = min(j + 8, len(base_candles) - 2)
                    s3_entry = round((low_bound + sc["high"]) / 2.0, decimals)
                    s3_side = "short"
                    break
            elif sc["low"] < fc["low"] - min_tick * 4:
                high_bound = min(fc["low"] - min_tick * 2, sc["high"])
                if sc["low"] <= high_bound:
                    s3_first_idx = i
                    s3_end_idx = min(j + 8, len(base_candles) - 2)
                    s3_entry = round((sc["low"] + high_bound) / 2.0, decimals)
                    s3_side = "long"
                    break
        if s3_entry is not None:
            break

    if s3_entry is None:
        fc = base_candles[s3_first_idx]
        s3_entry = round(fc["high"] + max(volatility, min_tick * 5), decimals)

    positions.append({
        "id": f"{tf_prefix}-{pair_slug}-pos-pending-filled-base",
        "type": "position",
        "side": s3_side,
        "color": "#22c55e" if s3_side == "long" else "#ef4444",
        "element": f"{primary_tf} Pos 3: Pending Filled (Base)",
        "displayName": f"{primary_tf} Pos 3: Pending Filled (Base)",
        "description": "Pending order not touched on placement candle, filled on later base candle",
        "timeframe": primary_tf,
        "sourceTimeframe": primary_tf,
        "fromTime": base_candles[s3_first_idx]["time"],
        "toTime": base_candles[s3_end_idx]["time"],
        "entryPrice": s3_entry,
        "stopLoss": round(
            s3_entry - volatility * 3.0 if s3_side == "long" else s3_entry + volatility * 3.0,
            decimals,
        ),
        "takeProfit": round(
            s3_entry + volatility * 6.0 if s3_side == "long" else s3_entry - volatility * 6.0,
            decimals,
        ),
        "visible": True,
    })

    # 4 & 5. Kịch bản ở các replay step sau (khi có future candles)
    if len(all_candles) > len(base_candles):
        tail_start_idx = len(base_candles) - 2
        base_tail = base_candles[tail_start_idx:]
        tail_min = min(c["low"] for c in base_tail)
        tail_max = max(c["high"] for c in base_tail)
        future_candles = all_candles[len(base_candles):]

        s4_entry: Optional[float] = None
        s4_side = "short"
        for fc in future_candles:
            if fc["high"] > tail_max + min_tick * 4:
                low_bound = max(tail_max + min_tick * 2, fc["low"])
                if low_bound <= fc["high"]:
                    s4_entry = round((low_bound + fc["high"]) / 2.0, decimals)
                    s4_side = "short"
                    break
            elif fc["low"] < tail_min - min_tick * 4:
                high_bound = min(tail_min - min_tick * 2, fc["high"])
                if fc["low"] <= high_bound:
                    s4_entry = round((fc["low"] + high_bound) / 2.0, decimals)
                    s4_side = "long"
                    break

        if s4_entry is None:
            mid_fc = future_candles[len(future_candles) // 2]
            s4_entry = round(mid_fc["close"], decimals)

        positions.append({
            "id": f"{tf_prefix}-{pair_slug}-pos-pending-filled-future-step",
            "type": "position",
            "side": s4_side,
            "color": "#22c55e" if s4_side == "long" else "#ef4444",
            "element": f"{primary_tf} Pos 4: Pending Filled (Future Steps)",
            "displayName": f"{primary_tf} Pos 4: Pending Filled (Future Steps)",
            "description": "Pending at Step 0, filled in later replay steps",
            "timeframe": primary_tf,
            "sourceTimeframe": primary_tf,
            "fromTime": base_candles[tail_start_idx]["time"],
            "toTime": all_candles[-1]["time"],
            "entryPrice": s4_entry,
            "stopLoss": round(
                s4_entry - volatility * 3.0 if s4_side == "long" else s4_entry + volatility * 3.0,
                decimals,
            ),
            "takeProfit": round(
                s4_entry + volatility * 6.0 if s4_side == "long" else s4_entry - volatility * 6.0,
                decimals,
            ),
            "visible": True,
        })

        # 5. Lệnh chờ nhưng không mở được ở những step sau
        s5_end_idx = max(len(base_candles), len(all_candles) - 2)
        s5_win = all_candles[tail_start_idx : s5_end_idx + 1]
        s5_max_high = max(c["high"] for c in s5_win)
        s5_entry = round(s5_max_high + max(volatility * 8.0, min_tick * 30), decimals)
        positions.append({
            "id": f"{tf_prefix}-{pair_slug}-pos-pending-missed-future-step",
            "type": "position",
            "side": "short",
            "color": "#ef4444",
            "element": f"{primary_tf} Pos 5: Pending Missed (Future Steps)",
            "displayName": f"{primary_tf} Pos 5: Pending Missed (Future Steps)",
            "description": "Pending at Step 0 and early steps, expires unfilled after toTime in future steps",
            "timeframe": primary_tf,
            "sourceTimeframe": primary_tf,
            "fromTime": base_candles[tail_start_idx]["time"],
            "toTime": all_candles[s5_end_idx]["time"],
            "entryPrice": s5_entry,
            "stopLoss": round(s5_entry + volatility * 3.0, decimals),
            "takeProfit": round(s5_entry - volatility * 6.0, decimals),
            "visible": True,
        })

    # 6. Mẫu ghi đè cờ visible=False
    positions.append({
        "id": f"{tf_prefix}-{pair_slug}-pos-hidden-override",
        "type": "short",
        "side": "short",
        "color": "#ef4444",
        "element": f"{primary_tf} Pos (Hidden Override)",
        "displayName": f"{primary_tf} Pos (Hidden Override)",
        "description": "Position with visible=False default override",
        "timeframe": primary_tf,
        "sourceTimeframe": primary_tf,
        "fromTime": s1_c["time"],
        "toTime": base_candles[s1_end_idx]["time"],
        "entryPrice": s1_entry,
        "stopLoss": round(s1_entry + volatility * 3.0, decimals),
        "takeProfit": round(s1_entry - volatility * 6.0, decimals),
        "visible": False,
    })

    return positions


def save_test_dataset(data: Dict[str, Any], output_dir: str) -> str:
    """Saves ONLY compressed .json.gz files (no raw .json files generated)."""
    os.makedirs(output_dir, exist_ok=True)
    symbol_slug = data["symbol"].replace("/", "_")

    json_filename = f"{symbol_slug}_test_data.json"
    gz_filename = f"{symbol_slug}_test_data.json.gz"

    json_path = os.path.join(output_dir, json_filename)
    gz_path = os.path.join(output_dir, gz_filename)

    if os.path.exists(json_path):
        try:
            os.remove(json_path)
        except OSError:
            pass

    json_bytes = json.dumps(data, separators=(",", ":")).encode("utf-8")
    with gzip.open(gz_path, "wb", compresslevel=9) as gz_f:
        gz_f.write(json_bytes)

    gz_size = os.path.getsize(gz_path) / 1024.0
    orig_size = len(json_bytes) / 1024.0
    ratio = (1.0 - (gz_size / orig_size)) * 100.0 if orig_size > 0 else 0.0

    print(f"Generated: {data['symbol']}")
    print(f"   -> GZIP ONLY: {gz_filename} ({gz_size:.1f} KB, -{ratio:.1f}% compression)")
    return gz_path


def main():
    root_dir = os.path.dirname(os.path.abspath(__file__))
    args = sys.argv[1:]
    for i, arg in enumerate(args):
        if arg == "--output-dir" and i + 1 < len(args):
            root_dir = os.path.abspath(args[i + 1])
            break
        if arg.startswith("--output-dir="):
            root_dir = os.path.abspath(arg.split("=", 1)[1])
            break

    if os.path.isdir(root_dir):
        for f in os.listdir(root_dir):
            if f.endswith(".json") and not f.endswith(".json.gz"):
                try:
                    os.remove(os.path.join(root_dir, f))
                except OSError:
                    pass

    cases_config = [
        {
            "pair": "EUR/USD",
            "price": 1.08200,
            "vol": 0.00030,
            "title": "Asian Liquidity Sweep & London Expansion",
            "group": "Forex Majors",
            "extra_info": {
                "Setup": "Asian Liquidity Sweep",
            },
            "case_num": 1,
            "seed": 101,
        },
        {
            "pair": "GBP/USD",
            "price": 1.26500,
            "vol": 0.00035,
            "title": "Marubozu Key Level Breakout & Retest",
            "group": "Forex Majors",
            "extra_info": {
                "Setup": "Marubozu Key Level Breakout",
            },
            "case_num": 2,
            "seed": 102,
        },
        {
            "pair": "USD/JPY",
            "price": 154.20,
            "vol": 0.05,
            "title": "Order Block Mitigation & Trend Continuation",
            "group": None,
            "extra_info": {
                "Setup": "Order Block Mitigation",
            },
            "case_num": 3,
            "seed": 103,
        },
        {
            "pair": "XAU/USD",
            "price": 2650.00,
            "vol": 1.2,
            "title": "High Volatility FVG Imbalance Fill",
            "group": "Commodities & Metals",
            "extra_info": {
                "Setup": "FVG Imbalance Fill",
            },
            "case_num": 4,
            "seed": 104,
        },
    ]

    print("=" * 70)
    print("Forex Multi-Timeframe M5 / M2 / M1 Hierarchical Market Structure")
    print("5 Blocks per Timeframe: KL (Finite/Infinite), POI (Finite/Infinite), Imbalance (FVG)")
    print("Breakout with 2 Consecutive Marubozu Candles at Key Levels")
    print("Smaller Timeframes strictly in LATEST Pulse Wave / Pullback")
    print("=" * 70)

    for item in cases_config:
        dataset = create_forex_dataset(
            pair_name=item["pair"],
            base_price=item["price"],
            volatility=item["vol"],
            title=item["title"],
            group=item["group"],
            extra_info=item.get("extra_info"),
            case_num=item["case_num"],
            seed=item["seed"],
            include_steps=True,
            selected_timeframes=["M5", "M2", "M1"],
        )
        save_test_dataset(dataset, root_dir)

    print("\n" + "=" * 70)
    print("All test dataset files successfully updated in tests/fixtures/!")
    print("=" * 70)


if __name__ == "__main__":
    main()
