import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

export interface GeneratedNewsItem {
  id: string;
  title: string;
  impact: string;
  description: string;
  time?: number;
}

export interface GeneratedLabelItem {
  id: string;
  text: string;
  position: string;
  pointPrice?: string;
  color?: string;
  visible: boolean;
  timeframe?: string;
  sourceTimeframe?: string;
}

export interface GeneratedCandle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  news?: GeneratedNewsItem[];
  labels?: GeneratedLabelItem[];
  label?: GeneratedLabelItem;
}

export type GeneratedDrawing = Record<string, unknown>;

export interface GeneratedCandleUpdate {
  time: number;
  addNews?: GeneratedNewsItem[];
  addLabels?: GeneratedLabelItem[];
}

export interface GeneratedTimeframePatch {
  candles: GeneratedCandle[];
  drawings?: {
    add?: GeneratedDrawing[];
    update?: GeneratedDrawing[];
    hide?: string[];
  };
  candleUpdates?: GeneratedCandleUpdate[];
}

export interface GeneratedReplayStep {
  id: string;
  time: number;
  title?: string;
  description?: string;
  timeframes: Record<string, GeneratedTimeframePatch>;
}

export interface GeneratedTimeframeData {
  candles: GeneratedCandle[];
  drawings: GeneratedDrawing[];
}

export interface GeneratedDataset {
  symbol: string;
  title: string;
  description: string;
  info: Record<string, string>;
  timeframeUnits: Record<string, number>;
  timeframes: Record<string, GeneratedTimeframeData>;
  group?: string;
  steps?: GeneratedReplayStep[];
}

export class SeededRandom {
  private state: number;
  private spareGauss: number | null = null;

  constructor(seed: number) {
    this.state = seed >>> 0 || 1;
  }

  random(): number {
    let t = (this.state += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  uniform(min: number, max: number): number {
    return min + (max - min) * this.random();
  }

  randint(min: number, max: number): number {
    return Math.floor(this.random() * (max - min + 1)) + min;
  }

  gauss(mean = 0, stdDev = 1): number {
    if (this.spareGauss !== null) {
      const val = this.spareGauss;
      this.spareGauss = null;
      return mean + stdDev * val;
    }
    let u = 0;
    let v = 0;
    while (u === 0) u = this.random();
    while (v === 0) v = this.random();
    const mag = Math.sqrt(-2.0 * Math.log(u));
    const z0 = mag * Math.cos(2.0 * Math.PI * v);
    const z1 = mag * Math.sin(2.0 * Math.PI * v);
    this.spareGauss = z1;
    return mean + stdDev * z0;
  }

  choice<T>(items: readonly T[]): T {
    if (items.length === 0) {
      throw new Error('Cannot choose from an empty array');
    }
    return items[Math.floor(this.random() * items.length)]!;
  }

  sample<T>(items: readonly T[], k: number): T[] {
    const copy = [...items];
    const limit = Math.min(k, copy.length);
    for (let i = 0; i < limit; i++) {
      const j = i + Math.floor(this.random() * (copy.length - i));
      const tmp = copy[i]!;
      copy[i] = copy[j]!;
      copy[j] = tmp;
    }
    return copy.slice(0, limit);
  }

  weightedChoice<T>(items: readonly T[], weights: readonly number[]): T {
    const total = weights.reduce((acc, w) => acc + w, 0);
    let r = this.random() * total;
    for (let i = 0; i < items.length; i++) {
      r -= weights[i] ?? 0;
      if (r <= 0) {
        return items[i]!;
      }
    }
    return items[items.length - 1]!;
  }
}

export function roundTo(value: number, decimals: number): number {
  return Number(value.toFixed(decimals));
}

export function hashString(value: string): number {
  let h = 2166136261;
  for (let i = 0; i < value.length; i++) {
    h ^= value.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function minCandleField(
  candles: readonly GeneratedCandle[],
  field: 'low' | 'high',
): number {
  let best = candles[0]![field];
  for (let i = 1; i < candles.length; i++) {
    const v = candles[i]![field];
    if (v < best) best = v;
  }
  return best;
}

function maxCandleField(
  candles: readonly GeneratedCandle[],
  field: 'low' | 'high',
): number {
  let best = candles[0]![field];
  for (let i = 1; i < candles.length; i++) {
    const v = candles[i]![field];
    if (v > best) best = v;
  }
  return best;
}

export function generateSmoothSwing(
  startP: number,
  endP: number,
  count: number,
  vol: number,
  decimals: number,
  startTime: number,
  rng: SeededRandom,
  timeStep = 60,
): GeneratedCandle[] {
  const candles: GeneratedCandle[] = [];
  let currP = startP;

  for (let i = 0; i < count; i++) {
    const remaining = count - i;
    const stepTarget = (endP - currP) / remaining;
    const cOpen = currP;
    const drift = stepTarget + (rng.random() - 0.48) * (vol * 0.45);
    const cClose = cOpen + drift;

    const wUp = Math.min(Math.abs(rng.gauss(0, vol * 0.35)), vol * 0.9);
    const wDn = Math.min(Math.abs(rng.gauss(0, vol * 0.35)), vol * 0.9);
    let cHigh = Math.max(cOpen, cClose) + wUp;
    let cLow = Math.min(cOpen, cClose) - wDn;

    cHigh = Math.max(cHigh, Math.max(cOpen, cClose) + 0.00001);
    cLow = Math.min(cLow, Math.min(cOpen, cClose) - 0.00001);

    candles.push({
      time: startTime + i * timeStep,
      open: roundTo(cOpen, decimals),
      high: roundTo(cHigh, decimals),
      low: roundTo(cLow, decimals),
      close: roundTo(cClose, decimals),
    });
    currP = cClose;
  }

  return candles;
}

export function generateBaseM1Candles(
  startTime: number,
  _totalCount: number,
  basePrice: number,
  volatility: number,
  rng: SeededRandom,
): GeneratedCandle[] {
  const decimals = basePrice < 20 ? 5 : 2;

  const pL0 = basePrice;
  const pH1 = basePrice * 1.0055;
  const pHl2 = basePrice * 1.0022;
  const pHh3 = basePrice * 1.009;
  const pLl4 = basePrice * 0.996;
  const pLh5 = basePrice * 1.0015;
  const pLl6 = basePrice * 0.9935;

  const candles: GeneratedCandle[] = [];

  candles.push(
    ...generateSmoothSwing(pL0, pH1, 200, volatility, decimals, startTime, rng),
  );

  const t200 = startTime + 200 * 60;
  candles.push(
    ...generateSmoothSwing(
      candles[candles.length - 1]!.close,
      pHl2,
      150,
      volatility,
      decimals,
      t200,
      rng,
    ),
  );

  const t350 = startTime + 350 * 60;
  candles.push(
    ...generateSmoothSwing(
      candles[candles.length - 1]!.close,
      pHh3,
      250,
      volatility,
      decimals,
      t350,
      rng,
    ),
  );

  const t600 = startTime + 600 * 60;
  candles.push(
    ...generateSmoothSwing(
      candles[candles.length - 1]!.close,
      pLl4,
      250,
      volatility,
      decimals,
      t600,
      rng,
    ),
  );

  const pM2H1 = basePrice * 0.999;
  const pM2Hl2 = basePrice * 0.9975;
  const pM2Ll4 = basePrice * 0.9955;
  const pM2Lh5 = basePrice * 0.998;

  const t850 = startTime + 850 * 60;
  candles.push(
    ...generateSmoothSwing(
      candles[candles.length - 1]!.close,
      pM2H1,
      50,
      volatility,
      decimals,
      t850,
      rng,
    ),
  );

  const t900 = startTime + 900 * 60;
  candles.push(
    ...generateSmoothSwing(
      candles[candles.length - 1]!.close,
      pM2Hl2,
      40,
      volatility,
      decimals,
      t900,
      rng,
    ),
  );

  const t940 = startTime + 940 * 60;
  candles.push(
    ...generateSmoothSwing(
      candles[candles.length - 1]!.close,
      pLh5,
      85,
      volatility,
      decimals,
      t940,
      rng,
    ),
  );

  const t1025 = startTime + 1025 * 60;
  candles.push(
    ...generateSmoothSwing(
      candles[candles.length - 1]!.close,
      pM2Ll4,
      85,
      volatility,
      decimals,
      t1025,
      rng,
    ),
  );

  const pM1H1 = basePrice * 0.9968;
  const pM1Hl2 = basePrice * 0.9962;
  const pM1Hh3 = pM2Lh5;
  const pM1Ll4 = basePrice * 0.9958;
  const pM1Lh5 = basePrice * 0.9965;
  const t1110 = startTime + 1110 * 60;

  candles.push(
    ...generateSmoothSwing(
      candles[candles.length - 1]!.close,
      pM1H1,
      8,
      volatility * 0.5,
      decimals,
      t1110,
      rng,
    ),
  );
  candles.push(
    ...generateSmoothSwing(
      candles[candles.length - 1]!.close,
      pM1Hl2,
      8,
      volatility * 0.5,
      decimals,
      t1110 + 8 * 60,
      rng,
    ),
  );
  candles.push(
    ...generateSmoothSwing(
      candles[candles.length - 1]!.close,
      pM1Hh3,
      12,
      volatility * 0.5,
      decimals,
      t1110 + 16 * 60,
      rng,
    ),
  );
  candles.push(
    ...generateSmoothSwing(
      candles[candles.length - 1]!.close,
      pM1Ll4,
      10,
      volatility * 0.5,
      decimals,
      t1110 + 28 * 60,
      rng,
    ),
  );
  candles.push(
    ...generateSmoothSwing(
      candles[candles.length - 1]!.close,
      pM1Lh5,
      7,
      volatility * 0.5,
      decimals,
      t1110 + 38 * 60,
      rng,
    ),
  );
  candles.push(
    ...generateSmoothSwing(
      candles[candles.length - 1]!.close,
      pM2Lh5,
      5,
      volatility * 0.5,
      decimals,
      t1110 + 45 * 60,
      rng,
    ),
  );

  const t1160 = startTime + 1160 * 60;
  candles.push(
    ...generateSmoothSwing(
      candles[candles.length - 1]!.close,
      pLl6,
      40,
      volatility,
      decimals,
      t1160,
      rng,
    ),
  );

  const smoothGapAfter = (
    endIdx: number,
    prevClose: number,
    blendLen: number,
  ): void => {
    if (endIdx >= candles.length) return;
    const gap = prevClose - candles[endIdx]!.open;
    if (Math.abs(gap) < 1e-12) return;
    for (let k = 0; k < blendLen && endIdx + k < candles.length; k++) {
      const c = candles[endIdx + k]!;
      const shiftOpen = gap * (1 - k / blendLen);
      const shiftClose = gap * (1 - (k + 1) / blendLen);
      const shiftMid = (shiftOpen + shiftClose) / 2;
      c.open = roundTo(c.open + shiftOpen, decimals);
      c.close = roundTo(c.close + shiftClose, decimals);
      c.high = roundTo(Math.max(c.high + shiftMid, c.open, c.close), decimals);
      c.low = roundTo(Math.min(c.low + shiftMid, c.open, c.close), decimals);
    }
  };

  const fvgBottomM5 = roundTo(candles[449]!.close + volatility * 0.2, decimals);
  for (let i = 450; i < 455; i++) {
    const c = candles[i]!;
    c.high = Math.min(c.high, fvgBottomM5);
    c.open = Math.min(c.open, fvgBottomM5);
    c.close = Math.min(c.close, fvgBottomM5);
    c.low = Math.min(c.low, fvgBottomM5);
  }
  candles[452]!.high = fvgBottomM5;

  let currFvg = fvgBottomM5;
  const stepFvg = volatility * 0.25;
  for (let i = 455; i < 460; i++) {
    const cOpen = currFvg;
    const cClose = cOpen + stepFvg;
    const c = candles[i]!;
    c.open = roundTo(cOpen, decimals);
    c.high = roundTo(cClose + volatility * 0.08, decimals);
    c.low = roundTo(cOpen - volatility * 0.04, decimals);
    c.close = roundTo(cClose, decimals);
    currFvg = cClose;
  }

  const fvgTopM5 = roundTo(fvgBottomM5 + volatility * 0.8, decimals);
  for (let i = 460; i < 465; i++) {
    const c = candles[i]!;
    c.low = Math.max(c.low, fvgTopM5);
    c.open = Math.max(c.open, fvgTopM5);
    c.close = Math.max(c.close, fvgTopM5);
    c.high = Math.max(c.high, fvgTopM5 + volatility * 0.2);
  }
  candles[461]!.low = fvgTopM5;
  smoothGapAfter(465, candles[464]!.close, 8);

  const fvgBottomM2 = roundTo(candles[989]!.close + volatility * 0.2, decimals);
  candles[990]!.high = fvgBottomM2;
  candles[991]!.high = fvgBottomM2;
  candles[992]!.open = roundTo(fvgBottomM2 + volatility * 0.05, decimals);
  candles[992]!.close = roundTo(fvgBottomM2 + volatility * 0.5, decimals);
  candles[992]!.high = candles[992]!.close;
  candles[992]!.low = candles[992]!.open;
  candles[993]!.open = candles[992]!.close;
  candles[993]!.close = roundTo(
    candles[992]!.close + volatility * 0.4,
    decimals,
  );
  candles[993]!.high = candles[993]!.close;
  candles[993]!.low = candles[993]!.open;

  const fvgTopM2 = roundTo(fvgBottomM2 + volatility * 0.55, decimals);
  candles[994]!.low = Math.max(candles[994]!.low, fvgTopM2);
  candles[994]!.open = Math.max(candles[994]!.open, fvgTopM2);
  candles[994]!.close = Math.max(
    candles[994]!.close,
    fvgTopM2 + volatility * 0.2,
  );
  candles[994]!.high = Math.max(
    candles[994]!.high,
    candles[994]!.close + volatility * 0.1,
  );
  candles[995]!.low = Math.max(candles[995]!.low, fvgTopM2);
  candles[995]!.open = candles[994]!.close;
  candles[995]!.close = candles[995]!.open + volatility * 0.15;
  candles[995]!.high = candles[995]!.close + volatility * 0.08;
  smoothGapAfter(996, candles[995]!.close, 6);

  const fvgBottomM1 = roundTo(
    candles[1129]!.close + volatility * 0.15,
    decimals,
  );
  candles[1130]!.high = fvgBottomM1;
  candles[1130]!.close = roundTo(fvgBottomM1 - volatility * 0.15, decimals);
  candles[1130]!.open = roundTo(fvgBottomM1 - volatility * 0.3, decimals);
  candles[1130]!.low = candles[1130]!.open;

  const fvgTopM1 = roundTo(fvgBottomM1 + volatility * 0.35, decimals);
  candles[1131]!.open = roundTo(fvgBottomM1 + volatility * 0.05, decimals);
  candles[1131]!.close = roundTo(fvgTopM1 + volatility * 0.2, decimals);
  candles[1131]!.high = candles[1131]!.close;
  candles[1131]!.low = candles[1131]!.open;

  candles[1132]!.low = fvgTopM1;
  candles[1132]!.open = candles[1131]!.close;
  candles[1132]!.close = roundTo(
    candles[1132]!.open + volatility * 0.12,
    decimals,
  );
  candles[1132]!.high = candles[1132]!.close;
  smoothGapAfter(1133, candles[1132]!.close, 4);

  let pMbStart = candles[744]!.close;
  const stepM5Mb = volatility * 0.22;
  for (let i = 745; i < 755; i++) {
    const cOpen = pMbStart;
    const cClose = roundTo(cOpen - stepM5Mb, decimals);
    const c = candles[i]!;
    c.open = roundTo(cOpen, decimals);
    c.high = roundTo(cOpen, decimals);
    c.low = roundTo(cClose, decimals);
    c.close = roundTo(cClose, decimals);
    pMbStart = cClose;
  }
  smoothGapAfter(755, pMbStart, 10);

  let pMb2Start = candles[1071]!.close;
  const stepM2Mb = volatility * 0.3;
  for (let i = 1072; i < 1076; i++) {
    const cOpen = pMb2Start;
    const cClose = roundTo(cOpen - stepM2Mb, decimals);
    const c = candles[i]!;
    c.open = roundTo(cOpen, decimals);
    c.high = roundTo(cOpen, decimals);
    c.low = roundTo(cClose, decimals);
    c.close = roundTo(cClose, decimals);
    pMb2Start = cClose;
  }
  smoothGapAfter(1076, pMb2Start, 6);

  let pMb1Start = candles[1143]!.close;
  const stepM1Mb = volatility * 0.4;
  for (let i = 1144; i < 1146; i++) {
    const cOpen = pMb1Start;
    const cClose = roundTo(cOpen - stepM1Mb, decimals);
    const c = candles[i]!;
    c.open = roundTo(cOpen, decimals);
    c.high = roundTo(cOpen, decimals);
    c.low = roundTo(cClose, decimals);
    c.close = roundTo(cClose, decimals);
    pMb1Start = cClose;
  }
  smoothGapAfter(1146, pMb1Start, 4);

  for (const c of candles) {
    c.high = Math.max(c.high, c.open, c.close);
    c.low = Math.min(c.low, c.open, c.close);
  }

  return candles;
}

export function aggregateChunk(
  chunk: readonly GeneratedCandle[],
  decimals: number,
): GeneratedCandle {
  const first = chunk[0]!;
  const last = chunk[chunk.length - 1]!;
  const cHigh = maxCandleField(chunk, 'high');
  const cLow = minCandleField(chunk, 'low');

  const candData: GeneratedCandle = {
    time: first.time,
    open: roundTo(first.open, decimals),
    high: roundTo(cHigh, decimals),
    low: roundTo(cLow, decimals),
    close: roundTo(last.close, decimals),
  };

  const chunkNews: GeneratedNewsItem[] = [];
  for (const c of chunk) {
    if (c.news && c.news.length > 0) {
      chunkNews.push(...c.news);
    }
  }
  if (chunkNews.length > 0) {
    candData.news = chunkNews;
  }
  return candData;
}

export function aggregateCandles(
  baseCandles: readonly GeneratedCandle[],
  groupSize: number,
  decimals: number,
): GeneratedCandle[] {
  const aggregated: GeneratedCandle[] = [];
  for (let i = 0; i < baseCandles.length; i += groupSize) {
    const chunk = baseCandles.slice(i, i + groupSize);
    if (chunk.length > 0) {
      aggregated.push(aggregateChunk(chunk, decimals));
    }
  }
  return aggregated;
}

export const NEWS_TEMPLATES: readonly Omit<GeneratedNewsItem, 'id' | 'time'>[] =
  [
    {
      title: 'US Non-Farm Payrolls (NFP)',
      impact: 'high',
      description: 'Actual: 254K vs Forecast: 147K - employment surged.',
    },
    {
      title: 'Fed Interest Rate Decision',
      impact: 'high',
      description: 'Fed maintains policy trajectory with 25 bps shift.',
    },
    {
      title: 'US Core CPI Inflation MoM',
      impact: 'high',
      description: 'Core consumer prices rise 0.3% MoM.',
    },
    {
      title: 'ECB Monetary Policy Statement',
      impact: 'high',
      description: 'President notes balanced risks to economic growth.',
    },
    {
      title: 'Retail Sales MoM',
      impact: 'medium',
      description: 'Consumer spending advanced 0.4% in latest report.',
    },
    {
      title: 'Initial Jobless Claims',
      impact: 'medium',
      description: 'Weekly claims dropped to 218K beating expectations.',
    },
    {
      title: 'Manufacturing PMI',
      impact: 'medium',
      description: 'Survey indicates expansion above the 50 neutral mark.',
    },
    {
      title: 'Services PMI',
      impact: 'medium',
      description: 'Business activity in the services sector strengthened.',
    },
    {
      title: 'Trade Balance',
      impact: 'low',
      description: 'Goods and services trade gap narrowed moderately.',
    },
    {
      title: 'Wholesale Inventories',
      impact: 'low',
      description: 'Inventories increased slightly by 0.2%.',
    },
  ];

export const LABEL_TEMPLATES: readonly { text: string; position: string }[] = [
  { text: 'Bullish Order Block (OB)', position: 'below' },
  { text: 'Bearish Order Block (OB)', position: 'above' },
  { text: 'Break of Structure (BOS)', position: 'above' },
  { text: 'Change of Character (CHoCH)', position: 'below' },
  { text: 'Liquidity Sweep (BSL)', position: 'above' },
  { text: 'Liquidity Sweep (SSL)', position: 'below' },
  { text: 'Fair Value Gap (FVG)', position: 'above' },
  { text: 'Asian Session High', position: 'above' },
  { text: 'New York Open', position: 'below' },
];

export function injectRandomNewsAndLabels(
  m1Candles: GeneratedCandle[],
  m2Candles: GeneratedCandle[],
  m5Candles: GeneratedCandle[],
  rng: SeededRandom,
): void {
  const m1IndexRange: number[] = [];
  for (let i = 20; i < m1Candles.length - 20; i++) {
    m1IndexRange.push(i);
  }
  const newsIndices = rng.sample(m1IndexRange, 18).sort((a, b) => a - b);

  for (const idx of newsIndices) {
    const numItems = rng.weightedChoice([1, 2, 3], [0.65, 0.25, 0.1]);
    const items = rng.sample(
      NEWS_TEMPLATES,
      Math.min(numItems, NEWS_TEMPLATES.length),
    );
    const candle = m1Candles[idx]!;
    candle.news = items.map((item, k) => ({
      id: `news-${candle.time}-${k + 1}`,
      title: item.title,
      impact: item.impact,
      description: item.description,
      time: candle.time + k * 60,
    }));
  }

  for (let i = 0; i < m2Candles.length; i++) {
    const chunk = m1Candles.slice(i * 2, (i + 1) * 2);
    const cNews: GeneratedNewsItem[] = [];
    for (const c of chunk) {
      if (c.news) cNews.push(...c.news);
    }
    if (cNews.length > 0) {
      m2Candles[i]!.news = cNews;
    }
  }

  for (let i = 0; i < m5Candles.length; i++) {
    const chunk = m1Candles.slice(i * 5, (i + 1) * 5);
    const cNews: GeneratedNewsItem[] = [];
    for (const c of chunk) {
      if (c.news) cNews.push(...c.news);
    }
    if (cNews.length > 0) {
      m5Candles[i]!.news = cNews;
    }
  }

  const addLabelsToCandles = (
    cList: GeneratedCandle[],
    count: number,
    tf: string,
  ): void => {
    const rangeIndices: number[] = [];
    for (let i = 10; i < cList.length - 10; i++) {
      rangeIndices.push(i);
    }
    const indices = rng
      .sample(rangeIndices, Math.min(count, Math.max(0, cList.length - 20)))
      .sort((a, b) => a - b);

    indices.forEach((idx, k) => {
      const tmpl = LABEL_TEMPLATES[k % LABEL_TEMPLATES.length]!;
      const isVisible = k % 3 !== 0;
      const candle = cList[idx]!;
      const labelObj: GeneratedLabelItem = {
        id: `label-${tf}-${candle.time}-${k + 1}`,
        text: tmpl.text,
        position: tmpl.position || 'auto',
        visible: isVisible,
        timeframe: tf,
        sourceTimeframe: tf,
      };
      candle.labels = [labelObj];
      candle.label = labelObj;
    });
  };

  addLabelsToCandles(m5Candles, 8, 'M5');
  addLabelsToCandles(m2Candles, 10, 'M2');
  addLabelsToCandles(m1Candles, 12, 'M1');
}

export const MIN_REPLAY_STEP_COUNT = 600;
export const MAX_REPLAY_STEP_COUNT = 1000;

export function buildReplaySteps(
  baseM1Candles: readonly GeneratedCandle[],
  pairSlug: string,
  volatility: number,
  decimals: number,
  seed: number,
  selectedTimeframes?: readonly string[],
): GeneratedReplayStep[] {
  const activeTfs =
    selectedTimeframes && selectedTimeframes.length > 0
      ? [...selectedTimeframes]
      : ['M5', 'M2', 'M1'];
  const primaryTf = activeTfs[0]!;
  const primaryPrefix = primaryTf.toLowerCase();
  const tfUnits: Record<string, number> = { M5: 300, M2: 120, M1: 60 };
  const primaryUnit = tfUnits[primaryTf] ?? 60;

  const rng = new SeededRandom(seed + 777);
  const stepCount = rng.randint(MIN_REPLAY_STEP_COUNT, MAX_REPLAY_STEP_COUNT);
  const candlesPerStep = 3;
  const totalFutureM1 = stepCount * candlesPerStep;

  const lastCandle = baseM1Candles[baseM1Candles.length - 1]!;
  const startTime = lastCandle.time + 60;
  const startPrice = lastCandle.close;

  const futureM1: GeneratedCandle[] = [];
  let currP = startPrice;
  let currT = startTime;
  let remaining = totalFutureM1;
  let legIdx = 0;

  while (remaining > 0) {
    const legLen = Math.min(remaining, rng.randint(24, 36));
    const direction = legIdx % 2 === 0 ? 1 : -1;
    const targetP = currP + direction * volatility * rng.uniform(1.8, 4.2);
    const leg = generateSmoothSwing(
      currP,
      targetP,
      legLen,
      volatility * 0.9,
      decimals,
      currT,
      rng,
      60,
    );
    futureM1.push(...leg);
    const lastLeg = leg[leg.length - 1]!;
    currP = lastLeg.close;
    currT = lastLeg.time + 60;
    remaining -= legLen;
    legIdx += 1;
  }

  const scenarioSpecs: readonly [
    string,
    'long' | 'short',
    string,
    'cancelled' | 'tp' | 'sl',
  ][] = [
    ['buy-market', 'long', 'partial-half', 'tp'],
    ['sell-limit', 'short', 'partial-third', 'tp'],
    ['buy-market', 'long', 'no-edit', 'tp'],
    ['buy-market', 'long', 'edited', 'sl'],
    ['sell-market', 'short', 'cancelled', 'cancelled'],
    ['sell-market', 'short', 'no-edit', 'sl'],
    ['buy-instant', 'long', 'no-edit', 'tp'],
    ['buy-instant', 'long', 'cancelled', 'cancelled'],
    ['sell-instant', 'short', 'edited', 'tp'],
    ['buy-limit', 'long', 'no-edit', 'tp'],
    ['buy-limit', 'long', 'cancelled', 'cancelled'],
    ['buy-stop', 'long', 'edited', 'sl'],
    ['sell-limit', 'short', 'edited', 'tp'],
    ['sell-stop', 'short', 'no-edit', 'sl'],
  ];

  const applySmoothBump = (
    startIdx: number,
    endIdx: number,
    targetPrice: number,
    direction: 'up' | 'down',
  ): void => {
    if (startIdx > endIdx || endIdx >= futureM1.length) return;
    let extreme =
      direction === 'up' ? futureM1[startIdx]!.high : futureM1[startIdx]!.low;
    for (let i = startIdx + 1; i <= endIdx; i++) {
      const c = futureM1[i]!;
      extreme =
        direction === 'up'
          ? Math.max(extreme, c.high)
          : Math.min(extreme, c.low);
    }
    const neededShift =
      direction === 'up'
        ? extreme >= targetPrice
          ? 0
          : targetPrice - extreme
        : extreme <= targetPrice
          ? 0
          : targetPrice - extreme;
    if (neededShift === 0) return;
    const len = endIdx - startIdx + 1;
    for (let k = 0; k < len; k++) {
      const mc = futureM1[startIdx + k]!;
      const offOpen = neededShift * Math.sin((Math.PI * k) / len);
      const offClose = neededShift * Math.sin((Math.PI * (k + 1)) / len);
      const offMid = (offOpen + offClose) / 2;
      mc.open = roundTo(mc.open + offOpen, decimals);
      mc.close = roundTo(mc.close + offClose, decimals);
      mc.high = roundTo(
        Math.max(mc.high + offMid, mc.open, mc.close),
        decimals,
      );
      mc.low = roundTo(Math.min(mc.low + offMid, mc.open, mc.close), decimals);
    }
  };

  const minTick = 10 ** -decimals;
  scenarioSpecs.forEach(([orderKind, side, , outcome], scIdx) => {
    const addStepIdx = 12 + scIdx * 42;
    const baseM1Idx = (addStepIdx - 1) * candlesPerStep;
    if (baseM1Idx + 107 >= futureM1.length) {
      return;
    }

    const cStartM1 = futureM1[baseM1Idx]!;
    cStartM1.high = roundTo(
      Math.max(
        cStartM1.high,
        cStartM1.open + Math.max(volatility * 0.5, minTick * 4),
      ),
      decimals,
    );
    cStartM1.low = roundTo(
      Math.min(
        cStartM1.low,
        cStartM1.open - Math.max(volatility * 0.5, minTick * 4),
      ),
      decimals,
    );

    const anchorOpen = cStartM1.open;
    const entryStart = baseM1Idx + 14;
    const entryEnd = baseM1Idx + 30;
    if (outcome !== 'cancelled') {
      if (orderKind === 'buy-limit' || orderKind === 'sell-stop') {
        const dipLow = roundTo(
          anchorOpen - Math.max(volatility * 2.5, minTick * 14),
          decimals,
        );
        applySmoothBump(entryStart, entryEnd, dipLow, 'down');
      } else if (orderKind === 'buy-stop' || orderKind === 'sell-limit') {
        const spikeHigh = roundTo(
          anchorOpen + Math.max(volatility * 2.5, minTick * 14),
          decimals,
        );
        applySmoothBump(entryStart, entryEnd, spikeHigh, 'up');
      }

      const movesUp =
        (side === 'long' && outcome === 'tp') ||
        (side === 'short' && outcome === 'sl');
      const resStart = baseM1Idx + 54;
      const resEnd = Math.min(futureM1.length - 1, baseM1Idx + 94);
      if (movesUp) {
        const targetHigh = roundTo(
          anchorOpen + Math.max(volatility * 5.0, minTick * 30),
          decimals,
        );
        applySmoothBump(resStart, resEnd, targetHigh, 'up');
      } else {
        const targetLow = roundTo(
          anchorOpen - Math.max(volatility * 5.0, minTick * 30),
          decimals,
        );
        applySmoothBump(resStart, resEnd, targetLow, 'down');
      }
    }
  });

  if (futureM1.length >= 6) {
    const newsCount = Math.max(4, Math.floor(futureM1.length * 0.12));
    const futureIndices: number[] = [];
    for (let i = 0; i < futureM1.length; i++) {
      futureIndices.push(i);
    }
    const newsIndices = rng
      .sample(futureIndices, Math.min(newsCount, futureM1.length))
      .sort((a, b) => a - b);

    newsIndices.forEach((fIdx, posIdx) => {
      let numItems: number;
      if (posIdx === 0) {
        numItems = 1;
      } else if (posIdx === 1) {
        numItems = rng.choice([2, 3]);
      } else {
        numItems = rng.weightedChoice([1, 2, 3], [0.65, 0.25, 0.1]);
      }
      const items = rng.sample(
        NEWS_TEMPLATES,
        Math.min(numItems, NEWS_TEMPLATES.length),
      );
      const fc = futureM1[fIdx]!;
      fc.news = items.map((item, k) => ({
        id: `step-news-${pairSlug}-${fc.time}-${k + 1}`,
        title: item.title,
        impact: item.impact,
        description: item.description,
        time: fc.time + k * 60,
      }));
    });
  }

  const allM1: GeneratedCandle[] = [...baseM1Candles, ...futureM1];
  const baseLen = baseM1Candles.length;
  const cutoffs: number[] = [];
  for (let idx = 0; idx < stepCount; idx++) {
    cutoffs.push(baseLen + (idx + 1) * candlesPerStep);
  }

  let activePoiId: string | null = null;
  const tfGroupSizes: Record<string, number> = { M5: 5, M2: 2, M1: 1 };
  const primaryGroup = tfGroupSizes[primaryTf] ?? 1;

  const computeTfDelta = (
    prevC: number,
    currC: number,
    groupSize: number,
  ): GeneratedCandle[] => {
    if (groupSize === 1) {
      const deltaM1: GeneratedCandle[] = [];
      for (const c of allM1.slice(prevC, currC)) {
        const entry: GeneratedCandle = {
          time: c.time,
          open: c.open,
          high: c.high,
          low: c.low,
          close: c.close,
        };
        if (c.news && c.news.length > 0) {
          entry.news = c.news;
        }
        deltaM1.push(entry);
      }
      return deltaM1;
    }

    const startBucket = Math.floor(prevC / groupSize);
    const endBucket = Math.floor((currC - 1) / groupSize);
    const out: GeneratedCandle[] = [];
    for (let b = startBucket; b <= endBucket; b++) {
      out.push(
        aggregateChunk(
          allM1.slice(b * groupSize, Math.min((b + 1) * groupSize, currC)),
          decimals,
        ),
      );
    }
    return out;
  };

  let prevCutoff = baseLen;

  const steps: GeneratedReplayStep[] = [];
  for (let idx = 0; idx < cutoffs.length; idx++) {
    const stepIdx = idx + 1;
    const cutoff = cutoffs[idx]!;
    const stepTime = allM1[cutoff - 1]!.time;

    const patchesByTf: Record<string, GeneratedTimeframePatch> = {};
    for (const tf of activeTfs) {
      patchesByTf[tf] = {
        candles: computeTfDelta(prevCutoff, cutoff, tfGroupSizes[tf] ?? 1),
      };
    }

    const primaryPatch = patchesByTf[primaryTf]!;
    const latestPrimary =
      primaryPatch.candles[primaryPatch.candles.length - 1]!;

    const stepObj: GeneratedReplayStep = {
      id: `step-${stepIdx}`,
      time: stepTime,
      timeframes: patchesByTf,
    };

    if (stepIdx === 1) {
      const zoneLow = roundTo(latestPrimary.low, decimals);
      const zoneHigh = roundTo(latestPrimary.high + volatility * 0.8, decimals);
      primaryPatch.drawings = {
        add: [
          {
            id: `${primaryPrefix}-${pairSlug}-replay-zone-1`,
            type: 'zone',
            color: '#06b6d4',
            fillColor: 'rgba(6, 182, 212, 0.16)',
            borderColor: '#06b6d4',
            element: 'Replay Liquidity Zone',
            displayName: 'Replay Liquidity Zone',
            sourceTimeframe: primaryTf,
            fromTime: latestPrimary.time,
            toTime: latestPrimary.time + primaryUnit * 3,
            topPrice: zoneHigh,
            bottomPrice: zoneLow,
            label: 'New Zone',
            showLabel: true,
            visible: true,
          },
        ],
      };
      const newsTpl = rng.choice(NEWS_TEMPLATES);
      primaryPatch.candleUpdates = [
        {
          time: latestPrimary.time,
          addNews: [
            {
              id: `news-${pairSlug}-step1`,
              title: newsTpl.title,
              impact: newsTpl.impact,
              description: newsTpl.description,
            },
          ],
        },
      ];
    } else if (stepIdx === 2) {
      stepObj.title = 'POI Infinite -> Finite';
      stepObj.description = `${primaryTf} POI bị chạm và chuyển sang dạng hữu hạn, kèm nhãn mới.`;
      primaryPatch.drawings = {
        update: [
          {
            id: `${primaryPrefix}-${pairSlug}-poi-infinite`,
            mode: 'finite',
            isInfinite: false,
            toTime: latestPrimary.time,
            text: 'POI Mitigated (Finite)',
          },
        ],
      };
      primaryPatch.candleUpdates = [
        {
          time: latestPrimary.time,
          addLabels: [
            {
              id: `lbl-${pairSlug}-step2`,
              text: 'Mitigated',
              position: 'above',
              pointPrice: 'high',
              color: '#f59e0b',
              visible: true,
            },
          ],
        },
      ];
    } else if (stepIdx === 3) {
      primaryPatch.drawings = {
        hide: [`${primaryPrefix}-${pairSlug}-poi-finite`],
        update: [
          {
            id: `${primaryPrefix}-${pairSlug}-kl-infinite`,
            mode: 'finite',
            isInfinite: false,
            toTime: latestPrimary.time,
            color: '#ef4444',
            text: 'Key Level Ended',
          },
        ],
      };
    } else if (stepIdx === stepCount) {
      stepObj.title = 'Final Target & News';
      const poiLow = roundTo(latestPrimary.low - volatility * 0.6, decimals);
      const poiHigh = roundTo(latestPrimary.low, decimals);
      primaryPatch.drawings = {
        add: [
          {
            id: `${primaryPrefix}-${pairSlug}-replay-poi-final`,
            type: 'poi',
            mode: 'infinite',
            isInfinite: true,
            color: '#ec4899',
            element: 'Replay Final Target POI',
            displayName: 'Replay Final Target POI',
            sourceTimeframe: primaryTf,
            fromTime: latestPrimary.time,
            topPrice: poiHigh,
            bottomPrice: poiLow,
            text: 'Final Target POI',
            visible: true,
          },
        ],
      };
      const newsTpl = rng.choice(NEWS_TEMPLATES);
      primaryPatch.candleUpdates = [
        {
          time: latestPrimary.time,
          addNews: [
            {
              id: `news-${pairSlug}-step${stepIdx}`,
              title: newsTpl.title,
              impact: newsTpl.impact,
              description: newsTpl.description,
            },
          ],
        },
      ];
    } else if (stepIdx === 4) {
      stepObj.title = 'Target POI Created';
      const poiLow = roundTo(latestPrimary.low - volatility * 0.6, decimals);
      const poiHigh = roundTo(latestPrimary.low, decimals);
      activePoiId = `${primaryPrefix}-${pairSlug}-replay-poi-4`;
      primaryPatch.drawings = {
        add: [
          {
            id: activePoiId,
            type: 'poi',
            mode: 'infinite',
            isInfinite: true,
            color: '#a855f7',
            element: 'Replay Target POI',
            displayName: 'Replay Target POI',
            sourceTimeframe: primaryTf,
            fromTime: latestPrimary.time,
            topPrice: poiHigh,
            bottomPrice: poiLow,
            text: 'Target POI',
            visible: true,
          },
        ],
      };
      const newsTpl = rng.choice(NEWS_TEMPLATES);
      primaryPatch.candleUpdates = [
        {
          time: latestPrimary.time,
          addNews: [
            {
              id: `news-${pairSlug}-step4`,
              title: newsTpl.title,
              impact: newsTpl.impact,
              description: newsTpl.description,
            },
          ],
        },
      ];
    } else if (stepIdx === 8 && activePoiId) {
      stepObj.title = 'POI Mitigated';
      primaryPatch.drawings = {
        update: [
          {
            id: activePoiId,
            mode: 'finite',
            isInfinite: false,
            toTime: latestPrimary.time,
            text: 'POI Mitigated (Finite)',
          },
        ],
      };
      activePoiId = null;
    } else if (stepIdx % 10 === 7) {
      const newsTpl = rng.choice(NEWS_TEMPLATES);
      primaryPatch.candleUpdates = [
        {
          time: latestPrimary.time,
          addNews: [
            {
              id: `news-${pairSlug}-step${stepIdx}`,
              title: newsTpl.title,
              impact: newsTpl.impact,
              description: newsTpl.description,
            },
          ],
        },
      ];
    }

    steps.push(stepObj);
    prevCutoff = cutoff;
  }

  const allPrimaryFull = aggregateCandles(allM1, primaryGroup, decimals);
  const primaryByTime = new Map<number, GeneratedCandle>();
  for (const c of allPrimaryFull) {
    primaryByTime.set(c.time, c);
  }

  const mergeDrawingMutation = (
    stepDict: GeneratedReplayStep,
    mutKey: 'add' | 'update',
    item: GeneratedDrawing,
  ): void => {
    const tfP = stepDict.timeframes[primaryTf]!;
    if (!tfP.drawings) {
      tfP.drawings = {};
    }
    if (!tfP.drawings[mutKey]) {
      tfP.drawings[mutKey] = [];
    }
    tfP.drawings[mutKey]!.push(item);
  };

  const getPrimaryLastTimeAtStep = (sIdx1Based: number): number => {
    const cutoffLen = baseLen + sIdx1Based * candlesPerStep;
    const bucketStart =
      Math.floor((cutoffLen - 1) / primaryGroup) * primaryGroup;
    return allM1[bucketStart]!.time;
  };

  scenarioSpecs.forEach(([orderKind, side, variant, outcome], scIdx) => {
    const addStepNum = 12 + scIdx * 42;
    if (addStepNum + 34 > steps.length) {
      return;
    }
    const startTimeP = getPrimaryLastTimeAtStep(addStepNum);
    const startC = primaryByTime.get(startTimeP)!;

    let actionStepNum = addStepNum + 14;
    while (
      actionStepNum < steps.length &&
      getPrimaryLastTimeAtStep(actionStepNum) <= startTimeP
    ) {
      actionStepNum += 1;
    }
    let endStepNum = Math.min(
      steps.length,
      Math.max(addStepNum + 34, actionStepNum + 18),
    );

    let actionTimeP = getPrimaryLastTimeAtStep(actionStepNum);
    let endTimeP = getPrimaryLastTimeAtStep(endStepNum);

    let windowCandles = allPrimaryFull.filter(
      (c) => startTimeP <= c.time && c.time <= endTimeP,
    );
    let laterCandles = windowCandles.filter((c) => c.time > startTimeP);
    if (laterCandles.length === 0) {
      return;
    }

    const preActionCandles = windowCandles.filter(
      (c) => startTimeP <= c.time && c.time <= actionTimeP,
    );

    const posId = `${primaryPrefix}-${pairSlug}-pos-${orderKind}-${variant}`;
    const color = side === 'long' ? '#22c55e' : '#ef4444';

    let entryP: number;
    if (orderKind === 'buy-market' || orderKind === 'sell-market') {
      entryP = roundTo(startC.open, decimals);
    } else if (orderKind === 'buy-instant' || orderKind === 'sell-instant') {
      const candUp = roundTo((startC.open + startC.high) / 2.0, decimals);
      const candDn = roundTo((startC.open + startC.low) / 2.0, decimals);
      if (
        Math.abs(candUp - startC.open) > minTick &&
        startC.low <= candUp &&
        candUp <= startC.high
      ) {
        entryP = candUp;
      } else if (
        Math.abs(candDn - startC.open) > minTick &&
        startC.low <= candDn &&
        candDn <= startC.high
      ) {
        entryP = candDn;
      } else {
        entryP = roundTo(
          Math.abs(startC.high - startC.open) > minTick
            ? startC.high
            : startC.low,
          decimals,
        );
      }
    } else if (orderKind === 'buy-limit' || orderKind === 'sell-stop') {
      if (variant === 'cancelled') {
        const minPre = minCandleField(preActionCandles, 'low');
        entryP = roundTo(
          minPre - Math.max(volatility * 3.0, minTick * 15),
          decimals,
        );
      } else {
        const minLater = minCandleField(laterCandles, 'low');
        if (minLater < startC.low - minTick * 2) {
          const maxLaterHigh = maxCandleField(laterCandles, 'high');
          entryP = roundTo(
            (minLater + Math.min(startC.low - minTick * 2, maxLaterHigh)) / 2.0,
            decimals,
          );
          if (
            !laterCandles.some((c) => c.low <= entryP && entryP <= c.high) ||
            entryP >= startC.low
          ) {
            let targetC = laterCandles[0]!;
            for (const c of laterCandles) {
              if (c.low < targetC.low) targetC = c;
            }
            entryP = roundTo(
              Math.min(
                startC.low - minTick * 2,
                (targetC.low + Math.min(targetC.high, startC.low - minTick)) /
                  2.0,
              ),
              decimals,
            );
          }
        } else {
          entryP = roundTo(
            startC.low - Math.max(volatility * 2.0, minTick * 10),
            decimals,
          );
        }
      }
    } else {
      if (variant === 'cancelled') {
        const maxPre = maxCandleField(preActionCandles, 'high');
        entryP = roundTo(
          maxPre + Math.max(volatility * 3.0, minTick * 15),
          decimals,
        );
      } else {
        const maxLater = maxCandleField(laterCandles, 'high');
        if (maxLater > startC.high + minTick * 2) {
          let targetC = laterCandles[0]!;
          for (const c of laterCandles) {
            if (c.high > targetC.high) targetC = c;
          }
          entryP = roundTo(
            Math.max(
              startC.high + minTick * 2,
              (targetC.high + Math.max(targetC.low, startC.high + minTick)) /
                2.0,
            ),
            decimals,
          );
        } else {
          entryP = roundTo(
            startC.high + Math.max(volatility * 2.0, minTick * 10),
            decimals,
          );
        }
      }
    }

    if (outcome === 'cancelled') {
      const slDist = Math.max(volatility * 3.0, minTick * 15);
      const tpDist = Math.max(volatility * 6.0, minTick * 30);
      const slP = roundTo(
        side === 'long' ? entryP - slDist : entryP + slDist,
        decimals,
      );
      const tpP = roundTo(
        side === 'long' ? entryP + tpDist : entryP - tpDist,
        decimals,
      );

      mergeDrawingMutation(steps[addStepNum - 1]!, 'add', {
        id: posId,
        type: 'position',
        side,
        color,
        element: `${primaryTf} ${orderKind.toUpperCase()} (${variant})`,
        displayName: `${primaryTf} ${orderKind.toUpperCase()} (${variant})`,
        description: `Step replay ${orderKind} order - ${variant}`,
        timeframe: primaryTf,
        sourceTimeframe: primaryTf,
        fromTime: startTimeP,
        toTime: endTimeP,
        entryPrice: entryP,
        stopLoss: slP,
        takeProfit: tpP,
        visible: true,
      });

      mergeDrawingMutation(steps[actionStepNum - 1]!, 'update', {
        id: posId,
        status: 'cancelled',
        cancelledTime: actionTimeP,
        editedAt: actionTimeP,
      });
      return;
    }

    const fillCandle =
      orderKind === 'buy-market' ||
      orderKind === 'sell-market' ||
      orderKind === 'buy-instant' ||
      orderKind === 'sell-instant'
        ? startC
        : (laterCandles.find((c) => c.low <= entryP && entryP <= c.high) ??
          laterCandles[0]!);

    const isPartial = variant === 'partial-half' || variant === 'partial-third';
    if ((variant === 'edited' || isPartial) && actionTimeP <= fillCandle.time) {
      while (
        actionStepNum < steps.length &&
        getPrimaryLastTimeAtStep(actionStepNum) <= fillCandle.time
      ) {
        actionStepNum += 1;
      }
      actionTimeP = getPrimaryLastTimeAtStep(actionStepNum);
      if (endStepNum < actionStepNum + 6) {
        endStepNum = Math.min(steps.length, actionStepNum + 6);
        endTimeP = getPrimaryLastTimeAtStep(endStepNum);
        windowCandles = allPrimaryFull.filter(
          (c) => startTimeP <= c.time && c.time <= endTimeP,
        );
        laterCandles = windowCandles.filter((c) => c.time > startTimeP);
      }
    }

    const postFill = windowCandles.filter((c) => c.time > fillCandle.time);
    const preEdit = postFill.filter((c) => c.time <= actionTimeP);
    const postEdit = postFill.filter((c) => c.time > actionTimeP);
    const targetCandles =
      variant === 'edited' && postEdit.length > 0 ? postEdit : postFill;

    const buffer = Math.max(volatility * 1.2, minTick * 8);
    let slP: number;
    let tpP: number;
    let newSl: number | undefined;
    let newTp: number | undefined;

    const secondCutStep =
      variant === 'partial-third'
        ? Math.min(endStepNum - 4, actionStepNum + 8)
        : -1;
    const secondCutTimeP =
      secondCutStep > actionStepNum && secondCutStep <= steps.length
        ? getPrimaryLastTimeAtStep(secondCutStep)
        : actionTimeP;

    if (side === 'long' && outcome === 'tp') {
      const adverseLow = minCandleField([fillCandle, ...postFill], 'low');
      slP = roundTo(Math.min(entryP - buffer, adverseLow - buffer), decimals);
      const favHigh = maxCandleField(targetCandles, 'high');
      const hitTp = roundTo(
        Math.max(
          entryP + minTick * 2,
          Math.min(favHigh, entryP + (favHigh - entryP) * 0.65),
        ),
        decimals,
      );
      if (variant === 'edited') {
        const preFavHigh = maxCandleField([fillCandle, ...preEdit], 'high');
        tpP = roundTo(
          Math.max(entryP + buffer * 2, preFavHigh + buffer * 1.5),
          decimals,
        );
        newSl = roundTo(
          Math.min(entryP - buffer * 0.8, adverseLow - buffer * 0.5),
          decimals,
        );
        newTp = hitTp;
      } else {
        tpP = hitTp;
      }
    } else if (side === 'short' && outcome === 'tp') {
      const adverseHigh = maxCandleField([fillCandle, ...postFill], 'high');
      slP = roundTo(Math.max(entryP + buffer, adverseHigh + buffer), decimals);
      const favLow = minCandleField(targetCandles, 'low');
      const hitTp = roundTo(
        Math.min(
          entryP - minTick * 2,
          Math.max(favLow, entryP - (entryP - favLow) * 0.65),
        ),
        decimals,
      );
      if (variant === 'edited') {
        const preFavLow = minCandleField([fillCandle, ...preEdit], 'low');
        tpP = roundTo(
          Math.min(entryP - buffer * 2, preFavLow - buffer * 1.5),
          decimals,
        );
        newSl = roundTo(
          Math.max(entryP + buffer * 0.8, adverseHigh + buffer * 0.5),
          decimals,
        );
        newTp = hitTp;
      } else {
        tpP = hitTp;
      }
    } else if (side === 'long' && outcome === 'sl') {
      const favHigh = maxCandleField([fillCandle, ...postFill], 'high');
      tpP = roundTo(Math.max(entryP + buffer, favHigh + buffer), decimals);
      const adverseLow = minCandleField(targetCandles, 'low');
      const hitSl = roundTo(
        Math.min(
          entryP - minTick * 2,
          Math.max(adverseLow, entryP - (entryP - adverseLow) * 0.65),
        ),
        decimals,
      );
      if (variant === 'edited') {
        const preAdvLow = minCandleField([fillCandle, ...preEdit], 'low');
        slP = roundTo(
          Math.min(entryP - buffer * 2, preAdvLow - buffer * 1.5),
          decimals,
        );
        newTp = roundTo(
          Math.max(entryP + buffer * 0.8, favHigh + buffer * 0.5),
          decimals,
        );
        newSl = hitSl;
      } else {
        slP = hitSl;
      }
    } else {
      const favLow = minCandleField([fillCandle, ...postFill], 'low');
      tpP = roundTo(Math.min(entryP - buffer, favLow - buffer), decimals);
      const adverseHigh = maxCandleField(targetCandles, 'high');
      const hitSl = roundTo(
        Math.max(
          entryP + minTick * 2,
          Math.min(adverseHigh, entryP + (adverseHigh - entryP) * 0.65),
        ),
        decimals,
      );
      if (variant === 'edited') {
        const preAdvHigh = maxCandleField([fillCandle, ...preEdit], 'high');
        slP = roundTo(
          Math.max(entryP + buffer * 2, preAdvHigh + buffer * 1.5),
          decimals,
        );
        newTp = roundTo(
          Math.min(entryP - buffer * 0.8, favLow - buffer * 0.5),
          decimals,
        );
        newSl = hitSl;
      } else {
        slP = hitSl;
      }
    }

    mergeDrawingMutation(steps[addStepNum - 1]!, 'add', {
      id: posId,
      type: 'position',
      side,
      color,
      element: `${primaryTf} ${orderKind.toUpperCase()} (${variant})`,
      displayName: `${primaryTf} ${orderKind.toUpperCase()} (${variant})`,
      description: `Step replay ${orderKind} order - ${variant}`,
      timeframe: primaryTf,
      sourceTimeframe: primaryTf,
      fromTime: startTimeP,
      toTime: endTimeP,
      entryPrice: entryP,
      stopLoss: slP,
      takeProfit: tpP,
      visible: true,
    });

    if (variant === 'edited' && newSl !== undefined && newTp !== undefined) {
      mergeDrawingMutation(steps[actionStepNum - 1]!, 'update', {
        id: posId,
        stopLoss: newSl,
        takeProfit: newTp,
        editedAt: actionTimeP,
      });
    } else if (variant === 'partial-half') {
      mergeDrawingMutation(steps[actionStepNum - 1]!, 'update', {
        id: posId,
        partialClosePercent: 50,
        editedAt: actionTimeP,
        note: 'Cut 50% (1/2) at end of step',
      });
    } else if (variant === 'partial-third') {
      mergeDrawingMutation(steps[actionStepNum - 1]!, 'update', {
        id: posId,
        partialClosePercent: 33.3,
        editedAt: actionTimeP,
        note: 'Cut 1/3 (33.3%) at end of step',
      });
      if (secondCutStep > actionStepNum && secondCutStep <= steps.length) {
        mergeDrawingMutation(steps[secondCutStep - 1]!, 'update', {
          id: posId,
          partialClosePercent: 33.3,
          editedAt: secondCutTimeP,
          note: 'Cut second 1/3 (33.3%)',
        });
      }
    }
  });

  return steps;
}

export function buildPositionScenarioDrawings(
  primaryTf: string,
  baseCandles: readonly GeneratedCandle[],
  allCandles: readonly GeneratedCandle[],
  pairSlug: string,
  volatility: number,
  decimals: number,
): GeneratedDrawing[] {
  if (baseCandles.length < 30) {
    return [];
  }

  const tfPrefix = primaryTf.toLowerCase();
  const minTick = 10 ** -decimals;
  const positions: GeneratedDrawing[] = [];

  const s1StartIdx = Math.min(20, baseCandles.length - 10);
  const s1EndIdx = Math.min(s1StartIdx + 25, baseCandles.length - 2);
  const s1C = baseCandles[s1StartIdx]!;
  const s1Entry = roundTo(s1C.open, decimals);
  positions.push({
    id: `${tfPrefix}-${pairSlug}-pos-immediate-open`,
    type: 'position',
    side: 'long',
    color: '#22c55e',
    element: `${primaryTf} Pos 1: Immediate Open (Market)`,
    displayName: `${primaryTf} Pos 1: Immediate Open`,
    description:
      'Order placed at candle open price (Market, fills immediately)',
    timeframe: primaryTf,
    sourceTimeframe: primaryTf,
    fromTime: s1C.time,
    toTime: baseCandles[s1EndIdx]!.time,
    entryPrice: s1Entry,
    stopLoss: roundTo(s1Entry - volatility * 3.0, decimals),
    takeProfit: roundTo(s1Entry + volatility * 6.0, decimals),
    visible: true,
  });

  const s2StartIdx = Math.min(15, baseCandles.length - 20);
  const s2EndIdx = Math.min(s2StartIdx + 18, baseCandles.length - 2);
  const s2Win = baseCandles.slice(s2StartIdx, s2EndIdx + 1);
  const s2MinLow = minCandleField(s2Win, 'low');
  const s2Entry = roundTo(
    s2MinLow - Math.max(volatility * 6.0, minTick * 20),
    decimals,
  );
  positions.push({
    id: `${tfPrefix}-${pairSlug}-pos-pending-missed-base`,
    type: 'position',
    side: 'long',
    color: '#22c55e',
    element: `${primaryTf} Pos 2: Pending Missed (Base)`,
    displayName: `${primaryTf} Pos 2: Pending Missed (Base)`,
    description: 'Pending Buy Limit in base candles that expires unfilled',
    timeframe: primaryTf,
    sourceTimeframe: primaryTf,
    fromTime: s2Win[0]!.time,
    toTime: s2Win[s2Win.length - 1]!.time,
    entryPrice: s2Entry,
    stopLoss: roundTo(s2Entry - volatility * 3.0, decimals),
    takeProfit: roundTo(s2Entry + volatility * 6.0, decimals),
    visible: true,
  });

  let s3FirstIdx = 5;
  let s3EndIdx = Math.min(20, baseCandles.length - 2);
  let s3Entry: number | null = null;
  let s3Side: 'long' | 'short' = 'short';

  for (let i = 5; i < baseCandles.length - 15; i++) {
    const fc = baseCandles[i]!;
    const jLimit = Math.min(i + 12, baseCandles.length - 2);
    for (let j = i + 1; j < jLimit; j++) {
      const sc = baseCandles[j]!;
      if (sc.high > fc.high + minTick * 4) {
        const lowBound = Math.max(fc.high + minTick * 2, sc.low);
        if (lowBound <= sc.high) {
          s3FirstIdx = i;
          s3EndIdx = Math.min(j + 8, baseCandles.length - 2);
          s3Entry = roundTo((lowBound + sc.high) / 2.0, decimals);
          s3Side = 'short';
          break;
        }
      } else if (sc.low < fc.low - minTick * 4) {
        const highBound = Math.min(fc.low - minTick * 2, sc.high);
        if (sc.low <= highBound) {
          s3FirstIdx = i;
          s3EndIdx = Math.min(j + 8, baseCandles.length - 2);
          s3Entry = roundTo((sc.low + highBound) / 2.0, decimals);
          s3Side = 'long';
          break;
        }
      }
    }
    if (s3Entry !== null) {
      break;
    }
  }

  if (s3Entry === null) {
    const fc = baseCandles[s3FirstIdx]!;
    s3Entry = roundTo(fc.high + Math.max(volatility, minTick * 5), decimals);
  }

  positions.push({
    id: `${tfPrefix}-${pairSlug}-pos-pending-filled-base`,
    type: 'position',
    side: s3Side,
    color: s3Side === 'long' ? '#22c55e' : '#ef4444',
    element: `${primaryTf} Pos 3: Pending Filled (Base)`,
    displayName: `${primaryTf} Pos 3: Pending Filled (Base)`,
    description:
      'Pending order not touched on placement candle, filled on later base candle',
    timeframe: primaryTf,
    sourceTimeframe: primaryTf,
    fromTime: baseCandles[s3FirstIdx]!.time,
    toTime: baseCandles[s3EndIdx]!.time,
    entryPrice: s3Entry,
    stopLoss: roundTo(
      s3Side === 'long'
        ? s3Entry - volatility * 3.0
        : s3Entry + volatility * 3.0,
      decimals,
    ),
    takeProfit: roundTo(
      s3Side === 'long'
        ? s3Entry + volatility * 6.0
        : s3Entry - volatility * 6.0,
      decimals,
    ),
    visible: true,
  });

  if (allCandles.length > baseCandles.length) {
    const tailStartIdx = baseCandles.length - 2;
    const baseTail = baseCandles.slice(tailStartIdx);
    const tailMin = minCandleField(baseTail, 'low');
    const tailMax = maxCandleField(baseTail, 'high');
    const futureCandles = allCandles.slice(baseCandles.length);

    let s4Entry: number | null = null;
    let s4Side: 'long' | 'short' = 'short';
    for (const fc of futureCandles) {
      if (fc.high > tailMax + minTick * 4) {
        const lowBound = Math.max(tailMax + minTick * 2, fc.low);
        if (lowBound <= fc.high) {
          s4Entry = roundTo((lowBound + fc.high) / 2.0, decimals);
          s4Side = 'short';
          break;
        }
      } else if (fc.low < tailMin - minTick * 4) {
        const highBound = Math.min(tailMin - minTick * 2, fc.high);
        if (fc.low <= highBound) {
          s4Entry = roundTo((fc.low + highBound) / 2.0, decimals);
          s4Side = 'long';
          break;
        }
      }
    }

    if (s4Entry === null) {
      const midFc = futureCandles[Math.floor(futureCandles.length / 2)]!;
      s4Entry = roundTo(midFc.close, decimals);
    }

    positions.push({
      id: `${tfPrefix}-${pairSlug}-pos-pending-filled-future-step`,
      type: 'position',
      side: s4Side,
      color: s4Side === 'long' ? '#22c55e' : '#ef4444',
      element: `${primaryTf} Pos 4: Pending Filled (Future Steps)`,
      displayName: `${primaryTf} Pos 4: Pending Filled (Future Steps)`,
      description: 'Pending at Step 0, filled in later replay steps',
      timeframe: primaryTf,
      sourceTimeframe: primaryTf,
      fromTime: baseCandles[tailStartIdx]!.time,
      toTime: allCandles[allCandles.length - 1]!.time,
      entryPrice: s4Entry,
      stopLoss: roundTo(
        s4Side === 'long'
          ? s4Entry - volatility * 3.0
          : s4Entry + volatility * 3.0,
        decimals,
      ),
      takeProfit: roundTo(
        s4Side === 'long'
          ? s4Entry + volatility * 6.0
          : s4Entry - volatility * 6.0,
        decimals,
      ),
      visible: true,
    });

    const s5EndIdx = Math.max(baseCandles.length, allCandles.length - 2);
    const s5Win = allCandles.slice(tailStartIdx, s5EndIdx + 1);
    const s5MaxHigh = maxCandleField(s5Win, 'high');
    const s5Entry = roundTo(
      s5MaxHigh + Math.max(volatility * 8.0, minTick * 30),
      decimals,
    );
    positions.push({
      id: `${tfPrefix}-${pairSlug}-pos-pending-missed-future-step`,
      type: 'position',
      side: 'short',
      color: '#ef4444',
      element: `${primaryTf} Pos 5: Pending Missed (Future Steps)`,
      displayName: `${primaryTf} Pos 5: Pending Missed (Future Steps)`,
      description:
        'Pending at Step 0 and early steps, expires unfilled after toTime in future steps',
      timeframe: primaryTf,
      sourceTimeframe: primaryTf,
      fromTime: baseCandles[tailStartIdx]!.time,
      toTime: allCandles[s5EndIdx]!.time,
      entryPrice: s5Entry,
      stopLoss: roundTo(s5Entry + volatility * 3.0, decimals),
      takeProfit: roundTo(s5Entry - volatility * 6.0, decimals),
      visible: true,
    });
  }

  const pStartIdx = Math.max(0, baseCandles.length - 26);
  const pEndIdx = baseCandles.length - 2;
  const pCut1Idx = Math.min(pStartIdx + 8, pEndIdx - 6);
  const pCut2Idx = Math.min(pStartIdx + 16, pEndIdx - 2);
  const pStartC = baseCandles[pStartIdx]!;
  const pEntry = roundTo(pStartC.open, decimals);
  const pWin = baseCandles.slice(pStartIdx, pEndIdx + 1);
  const pCutWin = baseCandles.slice(pStartIdx, pCut2Idx + 1);
  const pBuffer = Math.max(volatility * 1.5, minTick * 10);
  const pSl = roundTo(
    Math.min(pEntry - pBuffer, minCandleField(pWin, 'low') - pBuffer),
    decimals,
  );
  const pTp = roundTo(
    Math.max(
      pEntry + pBuffer * 2,
      maxCandleField(pCutWin, 'high') + pBuffer * 1.5,
    ),
    decimals,
  );
  positions.push({
    id: `${tfPrefix}-${pairSlug}-pos-partial-close-base`,
    type: 'position',
    side: 'long',
    color: '#22c55e',
    element: `${primaryTf} Pos 6: Partial Close (Scale-Out)`,
    displayName: `${primaryTf} Pos 6: Partial Close`,
    description:
      'Long position with 2 partial closes (33.3% + 33.3%, 33.4% remaining)',
    timeframe: primaryTf,
    sourceTimeframe: primaryTf,
    fromTime: pStartC.time,
    toTime: baseCandles[pEndIdx]!.time,
    entryPrice: pEntry,
    stopLoss: pSl,
    takeProfit: pTp,
    partialCloses: [
      {
        time: baseCandles[pCut1Idx]!.time,
        percent: 33.3,
        note: 'Cut 1/3 (33.3%)',
      },
      {
        time: baseCandles[pCut2Idx]!.time,
        percent: 33.3,
        note: 'Cut second 1/3 (33.3%)',
      },
    ],
    visible: true,
  });

  positions.push({
    id: `${tfPrefix}-${pairSlug}-pos-hidden-override`,
    type: 'short',
    side: 'short',
    color: '#ef4444',
    element: `${primaryTf} Pos (Hidden Override)`,
    displayName: `${primaryTf} Pos (Hidden Override)`,
    description: 'Position with visible=False default override',
    timeframe: primaryTf,
    sourceTimeframe: primaryTf,
    fromTime: s1C.time,
    toTime: baseCandles[s1EndIdx]!.time,
    entryPrice: s1Entry,
    stopLoss: roundTo(s1Entry + volatility * 3.0, decimals),
    takeProfit: roundTo(s1Entry - volatility * 6.0, decimals),
    visible: false,
  });

  return positions;
}

export interface CreateForexDatasetOptions {
  pairName: string;
  basePrice: number;
  volatility: number;
  title?: string;
  group?: string | null;
  extraInfo?: Record<string, string>;
  caseNum?: number;
  seed?: number;
  startTime?: number;
  includeSteps?: boolean;
  selectedTimeframes?: readonly string[];
}

export function createForexDataset(
  options: CreateForexDatasetOptions,
): GeneratedDataset {
  const {
    pairName,
    basePrice,
    volatility,
    title,
    group,
    extraInfo,
    caseNum = 1,
    seed,
    startTime,
    includeSteps,
    selectedTimeframes,
  } = options;

  const actualSeed =
    seed !== undefined
      ? seed
      : (hashString(pairName) + caseNum * 99991) % 10000000;

  let activeTfs: string[];
  if (selectedTimeframes && selectedTimeframes.length > 0) {
    activeTfs = [...selectedTimeframes];
  } else {
    const tfRng = new SeededRandom(actualSeed + 131);
    if (tfRng.choice([true, false])) {
      activeTfs = [tfRng.choice(['M5', 'M2', 'M1'])];
    } else {
      activeTfs = ['M5', 'M2', 'M1'];
    }
  }

  const baseRng = new SeededRandom(actualSeed);
  const baseStartTime =
    startTime !== undefined ? startTime : 1791158400 + (caseNum - 1) * 86400;
  const decimals = basePrice < 20 ? 5 : 2;

  const totalM1 = 1200;
  const m1Candles = generateBaseM1Candles(
    baseStartTime,
    totalM1,
    basePrice,
    volatility,
    baseRng,
  );

  const m2Candles = aggregateCandles(m1Candles, 2, decimals);
  const m5Candles = aggregateCandles(m1Candles, 5, decimals);

  const rng = new SeededRandom(actualSeed + 42);
  injectRandomNewsAndLabels(m1Candles, m2Candles, m5Candles, rng);

  const pairSlug = `${pairName.toLowerCase().replace('/', '_')}-c${caseNum}`;

  const m5L0 = m5Candles[5]!;
  const m5H1 = m5Candles[39]!;
  const m5Hl2 = m5Candles[69]!;
  const m5Hh3 = m5Candles[119]!;
  const m5Ll4 = m5Candles[169]!;
  const m5Lh5 = m5Candles[204]!;
  const m5Ll6 = m5Candles[239]!;

  const m2L0 = m2Candles[425]!;
  const m2H1 = m2Candles[449]!;
  const m2Hl2 = m2Candles[469]!;
  const m2Hh3 = m2Candles[512]!;
  const m2Ll4 = m2Candles[554]!;
  const m2Lh5 = m2Candles[579]!;
  const m2Ll6 = m2Candles[599]!;

  const m1L0 = m1Candles[1110]!;
  const m1H1 = m1Candles[1117]!;
  const m1Hl2 = m1Candles[1125]!;
  const m1Hh3 = m1Candles[1138]!;
  const m1Ll4 = m1Candles[1145]!;
  const m1Lh5 = m1Candles[1160]!;
  const m1Ll6 = m1Candles[1199]!;

  const timeframesDict: Record<string, GeneratedTimeframeData> = {
    M5: {
      candles: m5Candles,
      drawings: [
        {
          id: `m5-${pairSlug}-ms-leg1`,
          type: 'line',
          direction: 'up',
          color: '#10b981',
          element: 'M5 Bullish Market Structure',
          group: 'M5 Bullish Market Structure',
          displayName: 'M5 Leg 1 (L0 -> H1)',
          fromTime: m5L0.time,
          toTime: m5H1.time,
          lineWidth: 2.5,
          stretch: true,
          timeframe: 'M5',
          sourceTimeframe: 'M5',
          description: 'M5 Impulse Swing Low to High (L0 -> H1)',
        },
        {
          id: `m5-${pairSlug}-ms-leg2`,
          type: 'line',
          direction: 'down',
          color: '#10b981',
          element: 'M5 Bullish Market Structure',
          group: 'M5 Bullish Market Structure',
          displayName: 'M5 Leg 2 (H1 -> HL2)',
          fromTime: m5H1.time,
          toTime: m5Hl2.time,
          lineWidth: 2.5,
          stretch: true,
          timeframe: 'M5',
          sourceTimeframe: 'M5',
          description: 'M5 Pullback High to Higher Low (H1 -> HL2)',
        },
        {
          id: `m5-${pairSlug}-ms-leg3`,
          type: 'line',
          direction: 'up',
          color: '#10b981',
          element: 'M5 Bullish Market Structure',
          group: 'M5 Bullish Market Structure',
          displayName: 'M5 Leg 3 (HL2 -> HH3)',
          fromTime: m5Hl2.time,
          toTime: m5Hh3.time,
          lineWidth: 2.5,
          stretch: true,
          timeframe: 'M5',
          sourceTimeframe: 'M5',
          description: 'M5 Continuation Higher Low to Higher High (HL2 -> HH3)',
        },
        {
          id: `m5-${pairSlug}-ms-leg4`,
          type: 'line',
          direction: 'down',
          color: '#ef4444',
          element: 'M5 Bearish Market Structure',
          group: 'M5 Bearish Market Structure',
          displayName: 'M5 Leg 4 (HH3 -> LL4)',
          fromTime: m5Hh3.time,
          toTime: m5Ll4.time,
          lineWidth: 2.5,
          stretch: true,
          timeframe: 'M5',
          sourceTimeframe: 'M5',
          description: 'M5 Breakout Drop Higher High to Lower Low (HH3 -> LL4)',
        },
        {
          id: `m5-${pairSlug}-ms-leg5`,
          type: 'line',
          direction: 'up',
          color: '#f97316',
          element: 'M5 Bearish Market Structure',
          group: 'M5 Bearish Market Structure',
          displayName: 'M5 Leg 5 (LL4 -> LH5)',
          fromTime: m5Ll4.time,
          toTime: m5Lh5.time,
          lineWidth: 2.5,
          stretch: true,
          timeframe: 'M5',
          sourceTimeframe: 'M5',
          description: 'M5 Retracement Lower Low to Lower High (LL4 -> LH5)',
        },
        {
          id: `m5-${pairSlug}-ms-leg6`,
          type: 'line',
          direction: 'down',
          color: '#ef4444',
          element: 'M5 Bearish Market Structure',
          group: 'M5 Bearish Market Structure',
          displayName: 'M5 Leg 6 (LH5 -> LL6)',
          fromTime: m5Lh5.time,
          toTime: m5Ll6.time,
          lineWidth: 2.5,
          stretch: true,
          timeframe: 'M5',
          sourceTimeframe: 'M5',
          description: 'M5 Continuation Lower High to Lower Low (LH5 -> LL6)',
        },
        {
          id: `m5-${pairSlug}-demand-zone`,
          type: 'zone',
          color: '#06b6d4',
          element: 'M5 Market Structure Demand Zone',
          displayName: 'M5 Demand Zone',
          fromTime: m5Candles[0]!.time,
          toTime: m5Candles[4]!.time,
          paddingRatio: 0.05,
          stretch: false,
          timeframe: 'M5',
          sourceTimeframe: 'M5',
          description: 'M5 Demand Zone',
        },
        {
          id: `m5-${pairSlug}-kl-finite`,
          type: 'poi',
          color: '#8a264c',
          element: 'M5 Market Structure Key Level (Finite)',
          displayName: 'M5 - KL (Finite)',
          description: 'M5 - KL (Finite)',
          timeframe: 'M5',
          sourceTimeframe: 'M5',
          fromTime: m5Hl2.time,
          topPrice: roundTo(m5Hl2.low * 1.0004, decimals),
          bottomPrice: roundTo(m5Hl2.low * 0.9996, decimals),
          candleCount: 82,
        },
        {
          id: `m5-${pairSlug}-kl-infinite`,
          type: 'poi',
          color: '#8a264c',
          element: 'M5 Market Structure Key Level (Infinite)',
          displayName: 'M5 - KL (Infinite)',
          description: 'M5 - KL (Infinite)',
          timeframe: 'M5',
          sourceTimeframe: 'M5',
          fromTime: m5Lh5.time,
          topPrice: roundTo(m5Lh5.high * 1.0004, decimals),
          bottomPrice: roundTo(m5Lh5.high * 0.9996, decimals),
          isInfinite: true,
        },
        {
          id: `m5-${pairSlug}-poi-finite`,
          type: 'poi',
          color: '#0d9488',
          element: 'M5 Market Structure POI (Finite)',
          displayName: 'M5 - POI (Finite)',
          description: 'M5 - POI (Finite)',
          timeframe: 'M5',
          sourceTimeframe: 'M5',
          fromTime: m5Candles[82]!.time,
          topPrice: roundTo(m5Candles[82]!.high * 1.0003, decimals),
          bottomPrice: roundTo(m5Candles[82]!.high * 0.9997, decimals),
          candleCount: 59,
        },
        {
          id: `m5-${pairSlug}-poi-infinite`,
          type: 'poi',
          color: '#0d9488',
          element: 'M5 Market Structure POI (Infinite)',
          displayName: 'M5 - POI (Infinite)',
          description: 'M5 - POI (Infinite)',
          timeframe: 'M5',
          sourceTimeframe: 'M5',
          fromTime: m5Candles[222]!.time,
          topPrice: roundTo(m5Ll4.low * 1.0004, decimals),
          bottomPrice: roundTo(m5Ll4.low * 0.9996, decimals),
          isInfinite: true,
        },
        {
          id: `m5-${pairSlug}-imbalance`,
          type: 'poi',
          color: '#0284c7',
          element: 'M5 Market Structure Imbalance',
          displayName: 'M5 - Imbalance',
          description: 'M5 - Imbalance',
          timeframe: 'M5',
          sourceTimeframe: 'M5',
          fromTime: m5Candles[91]!.time,
          topPrice: roundTo(m5Candles[92]!.low, decimals),
          bottomPrice: roundTo(m5Candles[90]!.high, decimals),
          candleCount: 5,
        },
        {
          id: `m5-${pairSlug}-pibo-leg3`,
          type: 'pibo',
          color: '#38bdf8',
          lineColor: '#38bdf8',
          zoneColor: '#ef4444',
          element: 'M5 Market Structure Pibo Leg 3 (0.618-0.8)',
          displayName: 'M5 Pibo Leg 3 (0.618 - 0.8)',
          description: 'M5 Fibonacci Retracement on POI leg HL2 -> HH3',
          timeframe: 'M5',
          sourceTimeframe: 'M5',
          fromTime: m5Hl2.time,
          toTime: m5Hh3.time,
          fromPrice: roundTo(m5Hl2.low, decimals),
          toPrice: roundTo(m5Hh3.high, decimals),
          startLevel: 0,
          endLevel: 1,
          zones: [{ fromLevel: 0.618, toLevel: 0.8, color: '#ef4444' }],
        },
        {
          id: `m5-${pairSlug}-pibo-leg6`,
          type: 'pibo',
          color: '#fb7185',
          lineColor: '#fb7185',
          zoneColor: '#ef4444',
          element: 'M5 Market Structure Pibo Leg 6 (0.618-0.8)',
          displayName: 'M5 Pibo Leg 6 (0.618 - 0.8)',
          description: 'M5 Fibonacci Retracement on POI leg LH5 -> LL6',
          timeframe: 'M5',
          sourceTimeframe: 'M5',
          fromTime: m5Lh5.time,
          toTime: m5Ll6.time,
          fromPrice: roundTo(m5Lh5.high, decimals),
          toPrice: roundTo(m5Ll6.low, decimals),
          startLevel: 0,
          endLevel: 1,
          zones: [{ fromLevel: 0.618, toLevel: 0.8, color: '#ef4444' }],
        },
      ],
    },
    M2: {
      candles: m2Candles,
      drawings: [
        {
          id: `m2-${pairSlug}-ms-leg1`,
          type: 'line',
          direction: 'up',
          color: '#10b981',
          element: 'M2 Bullish Market Structure',
          group: 'M2 Bullish Market Structure',
          displayName: 'M2 Leg 1 (L0 -> H1)',
          fromTime: m2L0.time,
          toTime: m2H1.time,
          lineWidth: 2,
          stretch: true,
          timeframe: 'M2',
          sourceTimeframe: 'M2',
          description: 'M2 Impulse Low to High (L0 -> H1)',
        },
        {
          id: `m2-${pairSlug}-ms-leg2`,
          type: 'line',
          direction: 'down',
          color: '#10b981',
          element: 'M2 Bullish Market Structure',
          group: 'M2 Bullish Market Structure',
          displayName: 'M2 Leg 2 (H1 -> HL2)',
          fromTime: m2H1.time,
          toTime: m2Hl2.time,
          lineWidth: 2,
          stretch: true,
          timeframe: 'M2',
          sourceTimeframe: 'M2',
          description: 'M2 Pullback High to Higher Low (H1 -> HL2)',
        },
        {
          id: `m2-${pairSlug}-ms-leg3`,
          type: 'line',
          direction: 'up',
          color: '#10b981',
          element: 'M2 Bullish Market Structure',
          group: 'M2 Bullish Market Structure',
          displayName: 'M2 Leg 3 (HL2 -> HH3)',
          fromTime: m2Hl2.time,
          toTime: m2Hh3.time,
          lineWidth: 2,
          stretch: true,
          timeframe: 'M2',
          sourceTimeframe: 'M2',
          description: 'M2 Continuation Higher Low to Higher High (HL2 -> HH3)',
        },
        {
          id: `m2-${pairSlug}-ms-leg4`,
          type: 'line',
          direction: 'down',
          color: '#ef4444',
          element: 'M2 Bearish Market Structure',
          group: 'M2 Bearish Market Structure',
          displayName: 'M2 Leg 4 (HH3 -> LL4)',
          fromTime: m2Hh3.time,
          toTime: m2Ll4.time,
          lineWidth: 2,
          stretch: true,
          timeframe: 'M2',
          sourceTimeframe: 'M2',
          description: 'M2 Breakout Drop Higher High to Lower Low (HH3 -> LL4)',
        },
        {
          id: `m2-${pairSlug}-ms-leg5`,
          type: 'line',
          direction: 'up',
          color: '#f97316',
          element: 'M2 Bearish Market Structure',
          group: 'M2 Bearish Market Structure',
          displayName: 'M2 Leg 5 (LL4 -> LH5)',
          fromTime: m2Ll4.time,
          toTime: m2Lh5.time,
          lineWidth: 2,
          stretch: true,
          timeframe: 'M2',
          sourceTimeframe: 'M2',
          description: 'M2 Retracement Lower Low to Lower High (LL4 -> LH5)',
        },
        {
          id: `m2-${pairSlug}-ms-leg6`,
          type: 'line',
          direction: 'down',
          color: '#ef4444',
          element: 'M2 Bearish Market Structure',
          group: 'M2 Bearish Market Structure',
          displayName: 'M2 Leg 6 (LH5 -> LL6)',
          fromTime: m2Lh5.time,
          toTime: m2Ll6.time,
          lineWidth: 2,
          stretch: true,
          timeframe: 'M2',
          sourceTimeframe: 'M2',
          description: 'M2 Continuation Lower High to Lower Low (LH5 -> LL6)',
        },
        {
          id: `m2-${pairSlug}-scalp-box`,
          type: 'box',
          color: '#ec4899',
          element: 'M2 Market Structure Scalp Box',
          displayName: 'M2 Scalp Box',
          fromTime: m2Candles[425]!.time,
          toTime: m2Candles[428]!.time,
          paddingRatio: 0.05,
          stretch: false,
          timeframe: 'M2',
          sourceTimeframe: 'M2',
          description: 'M2 Scalp Box',
        },
        {
          id: `m2-${pairSlug}-kl-finite`,
          type: 'poi',
          color: '#8a264c',
          element: 'M2 Market Structure Key Level (Finite)',
          displayName: 'M2 - KL (Finite)',
          description: 'M2 - KL (Finite)',
          timeframe: 'M2',
          sourceTimeframe: 'M2',
          fromTime: m2Hl2.time,
          topPrice: roundTo(m2Hl2.low * 1.0003, decimals),
          bottomPrice: roundTo(m2Hl2.low * 0.9997, decimals),
          candleCount: 69,
        },
        {
          id: `m2-${pairSlug}-kl-infinite`,
          type: 'poi',
          color: '#8a264c',
          element: 'M2 Market Structure Key Level (Infinite)',
          displayName: 'M2 - KL (Infinite)',
          description: 'M2 - KL (Infinite)',
          timeframe: 'M2',
          sourceTimeframe: 'M2',
          fromTime: m2Lh5.time,
          topPrice: roundTo(m2Lh5.high * 1.0003, decimals),
          bottomPrice: roundTo(m2Lh5.high * 0.9997, decimals),
          isInfinite: true,
        },
        {
          id: `m2-${pairSlug}-poi-finite`,
          type: 'poi',
          color: '#0d9488',
          element: 'M2 Market Structure POI (Finite)',
          displayName: 'M2 - POI (Finite)',
          description: 'M2 - POI (Finite)',
          timeframe: 'M2',
          sourceTimeframe: 'M2',
          fromTime: m2Candles[485]!.time,
          topPrice: roundTo(m2Candles[485]!.high * 1.0003, decimals),
          bottomPrice: roundTo(m2Candles[485]!.high * 0.9997, decimals),
          candleCount: 46,
        },
        {
          id: `m2-${pairSlug}-poi-infinite`,
          type: 'poi',
          color: '#0d9488',
          element: 'M2 Market Structure POI (Infinite)',
          displayName: 'M2 - POI (Infinite)',
          description: 'M2 - POI (Infinite)',
          timeframe: 'M2',
          sourceTimeframe: 'M2',
          fromTime: m2Candles[588]!.time,
          topPrice: roundTo(m2Ll4.low * 1.0003, decimals),
          bottomPrice: roundTo(m2Ll4.low * 0.9997, decimals),
          isInfinite: true,
        },
        {
          id: `m2-${pairSlug}-imbalance`,
          type: 'poi',
          color: '#0284c7',
          element: 'M2 Market Structure Imbalance',
          displayName: 'M2 - Imbalance',
          description: 'M2 - Imbalance',
          timeframe: 'M2',
          sourceTimeframe: 'M2',
          fromTime: m2Candles[496]!.time,
          topPrice: roundTo(m2Candles[497]!.low, decimals),
          bottomPrice: roundTo(m2Candles[495]!.high, decimals),
          candleCount: 5,
        },
        {
          id: `m2-${pairSlug}-pibo-leg3`,
          type: 'pibo',
          color: '#38bdf8',
          lineColor: '#38bdf8',
          zoneColor: '#ef4444',
          element: 'M2 Market Structure Pibo Leg 3 (0.618-0.8)',
          displayName: 'M2 Pibo Leg 3 (0.618 - 0.8)',
          description: 'M2 Fibonacci Retracement on POI leg HL2 -> HH3',
          timeframe: 'M2',
          sourceTimeframe: 'M2',
          fromTime: m2Hl2.time,
          toTime: m2Hh3.time,
          fromPrice: roundTo(m2Hl2.low, decimals),
          toPrice: roundTo(m2Hh3.high, decimals),
          startLevel: 0,
          endLevel: 1,
          zones: [{ fromLevel: 0.618, toLevel: 0.8, color: '#ef4444' }],
        },
        {
          id: `m2-${pairSlug}-pibo-leg6`,
          type: 'pibo',
          color: '#fb7185',
          lineColor: '#fb7185',
          zoneColor: '#ef4444',
          element: 'M2 Market Structure Pibo Leg 6 (0.618-0.8)',
          displayName: 'M2 Pibo Leg 6 (0.618 - 0.8)',
          description: 'M2 Fibonacci Retracement on POI leg LH5 -> LL6',
          timeframe: 'M2',
          sourceTimeframe: 'M2',
          fromTime: m2Lh5.time,
          toTime: m2Ll6.time,
          fromPrice: roundTo(m2Lh5.high, decimals),
          toPrice: roundTo(m2Ll6.low, decimals),
          startLevel: 0,
          endLevel: 1,
          zones: [{ fromLevel: 0.618, toLevel: 0.8, color: '#ef4444' }],
        },
      ],
    },
    M1: {
      candles: m1Candles,
      drawings: [
        {
          id: `m1-${pairSlug}-ms-leg1`,
          type: 'line',
          direction: 'up',
          color: '#10b981',
          element: 'M1 Bullish Market Structure',
          group: 'M1 Bullish Market Structure',
          displayName: 'M1 Leg 1 (L0 -> H1)',
          fromTime: m1L0.time,
          toTime: m1H1.time,
          lineWidth: 1.5,
          stretch: true,
          timeframe: 'M1',
          sourceTimeframe: 'M1',
          description: 'M1 Impulse Low to High (L0 -> H1)',
        },
        {
          id: `m1-${pairSlug}-ms-leg2`,
          type: 'line',
          direction: 'down',
          color: '#10b981',
          element: 'M1 Bullish Market Structure',
          group: 'M1 Bullish Market Structure',
          displayName: 'M1 Leg 2 (H1 -> HL2)',
          fromTime: m1H1.time,
          toTime: m1Hl2.time,
          lineWidth: 1.5,
          stretch: true,
          timeframe: 'M1',
          sourceTimeframe: 'M1',
          description: 'M1 Pullback High to Higher Low (H1 -> HL2)',
        },
        {
          id: `m1-${pairSlug}-ms-leg3`,
          type: 'line',
          direction: 'up',
          color: '#10b981',
          element: 'M1 Bullish Market Structure',
          group: 'M1 Bullish Market Structure',
          displayName: 'M1 Leg 3 (HL2 -> HH3)',
          fromTime: m1Hl2.time,
          toTime: m1Hh3.time,
          lineWidth: 1.5,
          stretch: true,
          timeframe: 'M1',
          sourceTimeframe: 'M1',
          description: 'M1 Continuation Higher Low to Higher High (HL2 -> HH3)',
        },
        {
          id: `m1-${pairSlug}-ms-leg4`,
          type: 'line',
          direction: 'down',
          color: '#ef4444',
          element: 'M1 Bearish Market Structure',
          group: 'M1 Bearish Market Structure',
          displayName: 'M1 Leg 4 (HH3 -> LL4)',
          fromTime: m1Hh3.time,
          toTime: m1Ll4.time,
          lineWidth: 1.5,
          stretch: true,
          timeframe: 'M1',
          sourceTimeframe: 'M1',
          description: 'M1 Breakout Drop Higher High to Lower Low (HH3 -> LL4)',
        },
        {
          id: `m1-${pairSlug}-ms-leg5`,
          type: 'line',
          direction: 'up',
          color: '#f97316',
          element: 'M1 Bearish Market Structure',
          group: 'M1 Bearish Market Structure',
          displayName: 'M1 Leg 5 (LL4 -> LH5)',
          fromTime: m1Ll4.time,
          toTime: m1Lh5.time,
          lineWidth: 1.5,
          stretch: true,
          timeframe: 'M1',
          sourceTimeframe: 'M1',
          description: 'M1 Retracement Lower Low to Lower High (LL4 -> LH5)',
        },
        {
          id: `m1-${pairSlug}-ms-leg6`,
          type: 'line',
          direction: 'down',
          color: '#ef4444',
          element: 'M1 Bearish Market Structure',
          group: 'M1 Bearish Market Structure',
          displayName: 'M1 Leg 6 (LH5 -> LL6)',
          fromTime: m1Lh5.time,
          toTime: m1Ll6.time,
          lineWidth: 1.5,
          stretch: true,
          timeframe: 'M1',
          sourceTimeframe: 'M1',
          description: 'M1 Continuation Lower High to Lower Low (LH5 -> LL6)',
        },
        {
          id: `m1-${pairSlug}-kl-finite`,
          type: 'poi',
          color: '#8a264c',
          element: 'M1 Market Structure Key Level (Finite)',
          displayName: 'M1 - KL (Finite)',
          description: 'M1 - KL (Finite)',
          timeframe: 'M1',
          sourceTimeframe: 'M1',
          fromTime: m1Hl2.time,
          topPrice: roundTo(m1Hl2.low * 1.0002, decimals),
          bottomPrice: roundTo(m1Hl2.low * 0.9998, decimals),
          candleCount: 21,
        },
        {
          id: `m1-${pairSlug}-kl-infinite`,
          type: 'poi',
          color: '#8a264c',
          element: 'M1 Market Structure Key Level (Infinite)',
          displayName: 'M1 - KL (Infinite)',
          description: 'M1 - KL (Infinite)',
          timeframe: 'M1',
          sourceTimeframe: 'M1',
          fromTime: m1Lh5.time,
          topPrice: roundTo(m1Lh5.high * 1.0002, decimals),
          bottomPrice: roundTo(m1Lh5.high * 0.9998, decimals),
          isInfinite: true,
        },
        {
          id: `m1-${pairSlug}-poi-finite`,
          type: 'poi',
          color: '#0d9488',
          element: 'M1 Market Structure POI (Finite)',
          displayName: 'M1 - POI (Finite)',
          description: 'M1 - POI (Finite)',
          timeframe: 'M1',
          sourceTimeframe: 'M1',
          fromTime: m1Candles[1128]!.time,
          topPrice: roundTo(m1Candles[1128]!.high * 1.0002, decimals),
          bottomPrice: roundTo(m1Candles[1128]!.high * 0.9998, decimals),
          candleCount: 15,
        },
        {
          id: `m1-${pairSlug}-poi-infinite`,
          type: 'poi',
          color: '#0d9488',
          element: 'M1 Market Structure POI (Infinite)',
          displayName: 'M1 - POI (Infinite)',
          description: 'M1 - POI (Infinite)',
          timeframe: 'M1',
          sourceTimeframe: 'M1',
          fromTime: m1Candles[1179]!.time,
          topPrice: roundTo(m1Ll4.low * 1.0002, decimals),
          bottomPrice: roundTo(m1Ll4.low * 0.9998, decimals),
          isInfinite: true,
        },
        {
          id: `m1-${pairSlug}-imbalance`,
          type: 'poi',
          color: '#0284c7',
          element: 'M1 Market Structure Imbalance',
          displayName: 'M1 - Imbalance',
          description: 'M1 - Imbalance',
          timeframe: 'M1',
          sourceTimeframe: 'M1',
          fromTime: m1Candles[1131]!.time,
          topPrice: roundTo(m1Candles[1132]!.low, decimals),
          bottomPrice: roundTo(m1Candles[1130]!.high, decimals),
          candleCount: 4,
        },
        {
          id: `m1-${pairSlug}-pibo-leg3`,
          type: 'pibo',
          color: '#38bdf8',
          lineColor: '#38bdf8',
          zoneColor: '#ef4444',
          element: 'M1 Market Structure Pibo Leg 3 (0.618-0.8)',
          displayName: 'M1 Pibo Leg 3 (0.618 - 0.8)',
          description: 'M1 Fibonacci Retracement on POI leg HL2 -> HH3',
          timeframe: 'M1',
          sourceTimeframe: 'M1',
          fromTime: m1Hl2.time,
          toTime: m1Hh3.time,
          fromPrice: roundTo(m1Hl2.low, decimals),
          toPrice: roundTo(m1Hh3.high, decimals),
          startLevel: 0,
          endLevel: 1,
          zones: [{ fromLevel: 0.618, toLevel: 0.8, color: '#ef4444' }],
        },
        {
          id: `m1-${pairSlug}-pibo-leg6`,
          type: 'pibo',
          color: '#fb7185',
          lineColor: '#fb7185',
          zoneColor: '#ef4444',
          element: 'M1 Market Structure Pibo Leg 6 (0.618-0.8)',
          displayName: 'M1 Pibo Leg 6 (0.618 - 0.8)',
          description: 'M1 Fibonacci Retracement on POI leg LH5 -> LL6',
          timeframe: 'M1',
          sourceTimeframe: 'M1',
          fromTime: m1Lh5.time,
          toTime: m1Ll6.time,
          fromPrice: roundTo(m1Lh5.high, decimals),
          toPrice: roundTo(m1Ll6.low, decimals),
          startLevel: 0,
          endLevel: 1,
          zones: [{ fromLevel: 0.618, toLevel: 0.8, color: '#ef4444' }],
        },
      ],
    },
  };

  const allTimeframeUnits: Record<string, number> = {
    M5: 300,
    M2: 120,
    M1: 60,
  };
  const filteredTimeframes: Record<string, GeneratedTimeframeData> = {};
  const filteredUnits: Record<string, number> = {};
  for (const tf of activeTfs) {
    if (timeframesDict[tf]) {
      filteredTimeframes[tf] = timeframesDict[tf]!;
    }
    if (allTimeframeUnits[tf] !== undefined) {
      filteredUnits[tf] = allTimeframeUnits[tf]!;
    }
  }

  const isSingleTf = activeTfs.length === 1;
  const structureText = isSingleTf
    ? `${activeTfs[0]} Market Structure`
    : 'M5 Macro / M2 Internal / M1 Micro';
  const descriptionText = isSingleTf
    ? `${activeTfs[0]} Market Structure with POI, Key Level, and Imbalance blocks.`
    : 'M5/M2/M1 Hierarchical Market Structure with POI, Key Level, and Imbalance blocks.';

  const infoDict: Record<string, string> = {
    Strategy: 'Smart Money Concepts (SMC)',
    Structure: structureText,
    'Risk / Reward': '1:3.5',
    ...(extraInfo ?? {}),
  };

  const res: GeneratedDataset = {
    symbol: pairName,
    title:
      title ||
      `${pairName} Multi-Timeframe Market Structure & POI / Key Levels`,
    description: descriptionText,
    info: infoDict,
    timeframeUnits: filteredUnits,
    timeframes: filteredTimeframes,
  };
  if (group) {
    res.group = group;
  }

  const shouldIncludeSteps =
    includeSteps !== undefined
      ? includeSteps
      : new SeededRandom(actualSeed + 99).choice([true, false]);

  if (shouldIncludeSteps) {
    res.steps = buildReplaySteps(
      m1Candles,
      pairSlug,
      volatility,
      decimals,
      actualSeed,
      activeTfs,
    );
  }

  const primaryTf = activeTfs[0]!;
  const basePrimaryCandles = filteredTimeframes[primaryTf]!.candles;
  const allPrimaryByTime = new Map<number, GeneratedCandle>();
  for (const c of basePrimaryCandles) {
    allPrimaryByTime.set(c.time, c);
  }
  for (const step of res.steps ?? []) {
    const tfPatch = step.timeframes[primaryTf];
    if (tfPatch) {
      for (const c of tfPatch.candles) {
        allPrimaryByTime.set(c.time, c);
      }
    }
  }
  const allPrimaryCandles = Array.from(allPrimaryByTime.values()).sort(
    (a, b) => a.time - b.time,
  );

  const posDrawings = buildPositionScenarioDrawings(
    primaryTf,
    basePrimaryCandles,
    allPrimaryCandles,
    pairSlug,
    volatility,
    decimals,
  );
  filteredTimeframes[primaryTf]!.drawings.push(...posDrawings);

  return res;
}

export function saveTestDataset(
  data: GeneratedDataset,
  outputDir: string,
): string {
  fs.mkdirSync(outputDir, { recursive: true });
  const symbolSlug = data.symbol.replace('/', '_');

  const jsonFilename = `${symbolSlug}_test_data.json`;
  const gzFilename = `${symbolSlug}_test_data.json.gz`;

  const jsonPath = path.join(outputDir, jsonFilename);
  const gzPath = path.join(outputDir, gzFilename);

  if (fs.existsSync(jsonPath)) {
    try {
      fs.unlinkSync(jsonPath);
    } catch {}
  }

  const jsonBytes = Buffer.from(JSON.stringify(data), 'utf8');
  const gzBytes = gzipSync(jsonBytes, { level: 9 });
  fs.writeFileSync(gzPath, gzBytes);

  const gzSize = fs.statSync(gzPath).size / 1024.0;
  const origSize = jsonBytes.length / 1024.0;
  const ratio = origSize > 0 ? (1.0 - gzSize / origSize) * 100.0 : 0.0;

  console.log(`Generated: ${data.symbol}`);
  console.log(
    `   -> GZIP ONLY: ${gzFilename} (${gzSize.toFixed(1)} KB, -${ratio.toFixed(1)}% compression)`,
  );
  return gzPath;
}

interface CaseConfig {
  pair: string;
  price: number;
  vol: number;
  title: string;
  group: string | null;
  extraInfo: Record<string, string>;
  caseNum: number;
  seed: number;
}

export function main(): void {
  const scriptDir = path.dirname(fileURLToPath(import.meta.url));
  let rootDir = scriptDir;
  const args = process.argv.slice(2);

  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    if (arg === '--output-dir' && i + 1 < args.length) {
      rootDir = path.resolve(args[i + 1]!);
      break;
    }
    if (arg.startsWith('--output-dir=')) {
      rootDir = path.resolve(arg.slice('--output-dir='.length));
      break;
    }
  }

  if (fs.existsSync(rootDir) && fs.statSync(rootDir).isDirectory()) {
    for (const f of fs.readdirSync(rootDir)) {
      if (f.endsWith('.json') && !f.endsWith('.json.gz')) {
        try {
          fs.unlinkSync(path.join(rootDir, f));
        } catch {}
      }
    }
  }

  const casesConfig: readonly CaseConfig[] = [
    {
      pair: 'EUR/USD',
      price: 1.082,
      vol: 0.0003,
      title: 'Asian Liquidity Sweep & London Expansion',
      group: 'Forex Majors',
      extraInfo: { Setup: 'Asian Liquidity Sweep' },
      caseNum: 1,
      seed: 101,
    },
    {
      pair: 'GBP/USD',
      price: 1.265,
      vol: 0.00035,
      title: 'Marubozu Key Level Breakout & Retest',
      group: 'Forex Majors',
      extraInfo: { Setup: 'Marubozu Key Level Breakout' },
      caseNum: 2,
      seed: 102,
    },
    {
      pair: 'USD/JPY',
      price: 154.2,
      vol: 0.05,
      title: 'Order Block Mitigation & Trend Continuation',
      group: null,
      extraInfo: { Setup: 'Order Block Mitigation' },
      caseNum: 3,
      seed: 103,
    },
    {
      pair: 'XAU/USD',
      price: 2650.0,
      vol: 1.2,
      title: 'High Volatility FVG Imbalance Fill',
      group: 'Commodities & Metals',
      extraInfo: { Setup: 'FVG Imbalance Fill' },
      caseNum: 4,
      seed: 104,
    },
  ];

  console.log('='.repeat(70));
  console.log(
    'Forex Multi-Timeframe M5 / M2 / M1 Hierarchical Market Structure',
  );
  console.log(
    '5 Blocks per Timeframe: KL (Finite/Infinite), POI (Finite/Infinite), Imbalance (FVG)',
  );
  console.log('Breakout with 2 Consecutive Marubozu Candles at Key Levels');
  console.log('Smaller Timeframes strictly in LATEST Pulse Wave / Pullback');
  console.log('='.repeat(70));

  for (const item of casesConfig) {
    const dataset = createForexDataset({
      pairName: item.pair,
      basePrice: item.price,
      volatility: item.vol,
      title: item.title,
      group: item.group,
      extraInfo: item.extraInfo,
      caseNum: item.caseNum,
      seed: item.seed,
      includeSteps: true,
      selectedTimeframes: ['M5', 'M2', 'M1'],
    });
    saveTestDataset(dataset, rootDir);
  }

  console.log('\n' + '='.repeat(70));
  console.log(
    'All test dataset files successfully updated in tests/fixtures/!',
  );
  console.log('='.repeat(70));
}

const isMain =
  Boolean(process.argv[1]) &&
  path.resolve(process.argv[1]!) ===
    path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  main();
}
