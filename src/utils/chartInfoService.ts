import { type ForexChartData, type Candle } from '../types/chart.js';
import { parseTimeframeDuration } from './timeframeService.js';

export function formatChartPrice(
  price: number,
  decimals: number = 2,
  minDecimals: number = decimals,
): string {
  if (!Number.isFinite(price)) {
    return '';
  }
  const safeMax = Math.max(0, Math.min(20, Math.trunc(decimals)));
  const safeMin = Math.max(0, Math.min(safeMax, Math.trunc(minDecimals)));
  const fixed = price.toFixed(safeMax);
  const dotIdx = fixed.indexOf('.');
  if (dotIdx === -1) {
    return fixed === '-0' ? '0' : fixed;
  }
  const intPart = fixed.slice(0, dotIdx);
  const decPart = fixed.slice(dotIdx + 1);
  const minPart = decPart.slice(0, safeMin);
  const extraPart = decPart.slice(safeMin).replace(/0+$/, '');
  const fracPart = `${minPart}${extraPart}`;
  const result = fracPart.length > 0 ? `${intPart}.${fracPart}` : intPart;
  return /^-0(\.0+)?$/.test(result) ? result.slice(1) : result;
}

export function detectPricePrecision(
  candles: Candle[],
  minDecimals: number = 0,
  maxDecimals: number = 10,
): number {
  let detected = minDecimals;
  for (const c of candles) {
    const prices = [c.open, c.high, c.low, c.close];
    for (const val of prices) {
      if (typeof val !== 'number' || !Number.isFinite(val)) continue;
      const normalized = Number(val.toPrecision(12));
      const fixed = normalized.toFixed(maxDecimals);
      const dotIdx = fixed.indexOf('.');
      if (dotIdx === -1) continue;
      const frac = fixed.slice(dotIdx + 1).replace(/0+$/, '');
      if (frac.length > detected) {
        detected = frac.length;
        if (detected >= maxDecimals) {
          return maxDecimals;
        }
      }
    }
  }
  return Math.max(minDecimals, Math.min(maxDecimals, detected));
}

export function formatDateTime(
  timestamp: number,
  includeSeconds: boolean = false,
): string {
  if (typeof timestamp !== 'number' || isNaN(timestamp) || timestamp <= 0) {
    return '';
  }

  const date = new Date(timestamp * 1000);
  if (isNaN(date.getTime())) return '';

  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  const ss = String(date.getSeconds()).padStart(2, '0');

  return includeSeconds
    ? `${hh}:${mm}:${ss} ${y}-${m}-${d}`
    : `${hh}:${mm} ${y}-${m}-${d}`;
}

export interface ChartTimeRange {
  minTime: number;
  maxCloseTime: number;
  totalCandles: number;
  start: string;
  end: string;
  range: string;
}

export function computeChartTimeRange(
  timeframes:
    | {
        [key: string]: { candles: Candle[] };
      }
    | undefined,
  timeframeUnits?: Record<string, number>,
): ChartTimeRange | null {
  if (!timeframes || typeof timeframes !== 'object') return null;

  let minTime = Infinity;
  let maxCloseTime = -Infinity;
  let totalCandles = 0;

  for (const [tfKey, tfData] of Object.entries(timeframes)) {
    if (
      !tfData ||
      !Array.isArray(tfData.candles) ||
      tfData.candles.length === 0
    ) {
      continue;
    }

    const duration =
      timeframeUnits?.[tfKey] ??
      parseTimeframeDuration(tfKey, timeframeUnits) ??
      60;

    const candles = tfData.candles;
    totalCandles += candles.length;

    for (const c of candles) {
      if (typeof c.time === 'number' && !isNaN(c.time)) {
        if (c.time < minTime) {
          minTime = c.time;
        }
        const closeTime = c.time + duration;
        if (closeTime > maxCloseTime) {
          maxCloseTime = closeTime;
        }
      }
    }
  }

  if (minTime === Infinity || maxCloseTime === -Infinity) {
    return null;
  }

  const start = formatDateTime(minTime, false);
  const end = formatDateTime(maxCloseTime, false);

  return {
    minTime,
    maxCloseTime,
    totalCandles,
    start,
    end,
    range: `${start} - ${end}`,
  };
}

export interface InfoEntry {
  key: string;
  value: string;
}

export function shouldShowTimeframeSelector(timeframeCount: number): boolean {
  return timeframeCount > 1;
}

export function getSingleDeclaredTimeframe(
  chartData: ForexChartData,
): string | null {
  if (chartData.hasExplicitTimeframe === false) {
    return null;
  }
  const tfKeys = Object.keys(chartData.timeframes || {})
    .map((k) => k.trim())
    .filter(Boolean);
  if (tfKeys.length !== 1) {
    return null;
  }
  return tfKeys[0]!;
}

export function getStandardizedInfoEntries(
  chartData: ForexChartData,
): InfoEntry[] {
  const entries: InfoEntry[] = [];
  const timeRange = computeChartTimeRange(
    chartData.timeframes,
    chartData.timeframeUnits,
  );
  const singleTimeframe = getSingleDeclaredTimeframe(chartData);

  if (timeRange) {
    entries.push({
      key: 'Time Range',
      value: timeRange.range,
    });
  }

  if (singleTimeframe) {
    entries.push({
      key: 'Timeframe',
      value: singleTimeframe,
    });
  }

  const rawInfo = chartData.info;
  const processedKeys = new Set<string>();

  if (rawInfo) {
    if (Array.isArray(rawInfo)) {
      for (const item of rawInfo) {
        if (
          item &&
          typeof item === 'object' &&
          'key' in item &&
          'value' in item
        ) {
          const k = String(item.key).trim();
          if (
            /time\s*range/i.test(k) ||
            k.toLowerCase() === 'timezone' ||
            k.toLowerCase() === 'gmt' ||
            (singleTimeframe && k.toLowerCase() === 'timeframe')
          ) {
            continue;
          }
          let v = String(item.value);
          if (typeof item.value === 'boolean') {
            v = item.value ? 'Yes' : 'No';
          }
          entries.push({ key: k, value: v });
          processedKeys.add(k.toLowerCase());
        }
      }
    } else if (typeof rawInfo === 'object') {
      for (const [key, rawVal] of Object.entries(rawInfo)) {
        const k = key.trim();
        if (
          /time\s*range/i.test(k) ||
          k.toLowerCase() === 'timezone' ||
          k.toLowerCase() === 'gmt' ||
          (singleTimeframe && k.toLowerCase() === 'timeframe')
        ) {
          continue;
        }
        let v = String(rawVal ?? '');
        if (typeof rawVal === 'boolean') {
          v = rawVal ? 'Yes' : 'No';
        } else if (Array.isArray(rawVal)) {
          v = rawVal.join(', ');
        }
        entries.push({ key: k, value: v });
        processedKeys.add(k.toLowerCase());
      }
    }
  }

  return entries;
}
