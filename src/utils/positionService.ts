import {
  type Candle,
  type PositionDrawing,
  type PositionOrderType,
  type PositionSide,
  type PositionStatus,
} from '../types/chart.js';
import {
  getTimeframeConversionRatio,
  parseTimeframeDuration,
} from './timeframeService.js';

export type OrderTypeLabel =
  | 'BUY MARKET'
  | 'SELL MARKET'
  | 'BUY LIMIT'
  | 'BUY STOP'
  | 'SELL LIMIT'
  | 'SELL STOP';

export interface PositionEvaluation {
  side: PositionSide;
  orderType: PositionOrderType;
  orderTypeLabel: OrderTypeLabel;
  status: PositionStatus;
  startCandle: Candle;
  startIndex: number;
  endCandle: Candle | null;
  endIndex: number;
  endTime: number | null;
  isInfinite: boolean;
  filledCandle: Candle | null;
  filledTime?: number;
  closedCandle: Candle | null;
  closedTime?: number;
  exitPrice: number;
  riskRewardRatio: number;
  pnlRatio: number;
  isInProfit: boolean;
}

function toUnixSeconds(val: number | string | undefined): number | undefined {
  if (val === undefined || val === null) return undefined;
  if (typeof val === 'number') {
    if (!Number.isFinite(val)) return undefined;
    return val > 1e11 ? Math.floor(val / 1000) : Math.floor(val);
  }
  const parsed = Date.parse(val);
  if (!Number.isNaN(parsed)) {
    return Math.floor(parsed / 1000);
  }
  const num = Number(val);
  if (Number.isNaN(num)) return undefined;
  return num > 1e11 ? Math.floor(num / 1000) : Math.floor(num);
}

function findNearestCandleIndex(candles: Candle[], targetTime: number): number {
  let idx = candles.findIndex((c) => c.time >= targetTime);
  if (idx === -1) {
    idx = candles.length - 1;
  }
  return idx;
}

function resolveOrderTypeLabel(
  side: PositionSide,
  orderType: PositionOrderType,
): OrderTypeLabel {
  if (side === 'long') {
    if (orderType === 'market') return 'BUY MARKET';
    return orderType === 'limit' ? 'BUY LIMIT' : 'BUY STOP';
  }
  if (orderType === 'market') return 'SELL MARKET';
  return orderType === 'limit' ? 'SELL LIMIT' : 'SELL STOP';
}

function inferOrderType(
  drawing: PositionDrawing,
  side: PositionSide,
  startOpen: number,
): PositionOrderType {
  if (
    drawing.orderType === 'market' ||
    drawing.orderType === 'limit' ||
    drawing.orderType === 'stop'
  ) {
    return drawing.orderType;
  }
  const epsilon = Math.max(1e-7, Math.abs(startOpen) * 1e-6);
  if (Math.abs(drawing.entryPrice - startOpen) <= epsilon) {
    return 'market';
  }
  if (side === 'long') {
    return drawing.entryPrice < startOpen ? 'limit' : 'stop';
  }
  return drawing.entryPrice > startOpen ? 'limit' : 'stop';
}

const positionEvalCache = new WeakMap<
  Candle[],
  Map<string, PositionEvaluation | null>
>();

export function evaluatePositionState(
  drawing: PositionDrawing,
  candles: Candle[],
  currentTimeframe?: string,
  timeframeUnits?: Record<string, number>,
): PositionEvaluation | null {
  if (!candles || candles.length === 0) return null;

  let byKey = positionEvalCache.get(candles);
  if (!byKey) {
    byKey = new Map();
    positionEvalCache.set(candles, byKey);
  }
  const cacheKey = `${drawing.id}|${drawing.fromTime ?? ''}|${drawing.toTime ?? ''}|${drawing.entryPrice}|${drawing.stopLoss}|${drawing.takeProfit}|${drawing.status ?? ''}|${drawing.orderType ?? ''}|${currentTimeframe ?? ''}`;
  if (byKey.has(cacheKey)) {
    return byKey.get(cacheKey) ?? null;
  }

  const result = evaluatePositionStateUncached(
    drawing,
    candles,
    currentTimeframe,
    timeframeUnits,
  );
  byKey.set(cacheKey, result);
  return result;
}

function evaluatePositionStateUncached(
  drawing: PositionDrawing,
  candles: Candle[],
  currentTimeframe?: string,
  timeframeUnits?: Record<string, number>,
): PositionEvaluation | null {
  const side: PositionSide =
    drawing.side === 'short' || drawing.type === 'short' ? 'short' : 'long';

  let startIndex = -1;
  const normalizedFromTime = toUnixSeconds(drawing.fromTime);
  if (normalizedFromTime !== undefined) {
    if (normalizedFromTime > candles[candles.length - 1]!.time) {
      return null;
    }
    startIndex = findNearestCandleIndex(candles, normalizedFromTime);
  } else if (
    typeof drawing.fromCandleIndex === 'number' &&
    drawing.fromCandleIndex >= 0 &&
    drawing.fromCandleIndex < candles.length
  ) {
    startIndex = drawing.fromCandleIndex;
  } else {
    startIndex = 0;
  }

  const startCandle = candles[startIndex]!;
  const targetTf = currentTimeframe || drawing.sourceTimeframe || 'M5';
  const srcTf = drawing.sourceTimeframe || targetTf;
  const ratio =
    getTimeframeConversionRatio(srcTf, targetTf, timeframeUnits) ?? 1;
  const tfDur = parseTimeframeDuration(targetTf, timeframeUnits);

  const rawCount = drawing.candleCount ?? drawing.targetCandleCount;
  const normalizedToTime = toUnixSeconds(drawing.toTime);

  const hasExplicitFiniteEnd =
    normalizedToTime !== undefined ||
    (typeof rawCount === 'number' && rawCount > 0) ||
    drawing.mode === 'finite' ||
    drawing.isInfinite === false;

  const isInfinite =
    drawing.mode === 'infinite' ||
    drawing.isInfinite === true ||
    !hasExplicitFiniteEnd;

  let endTime: number | null = null;
  let endIndex = candles.length - 1;
  let endCandle: Candle | null = null;
  let windowCompleted = false;

  if (!isInfinite) {
    if (normalizedToTime !== undefined) {
      endTime = normalizedToTime;
    } else if (typeof rawCount === 'number' && rawCount > 0) {
      const scaledCount = Math.max(1, Math.round(rawCount * ratio));
      const targetIdx = startIndex + scaledCount - 1;
      if (targetIdx < candles.length) {
        endTime = candles[targetIdx]!.time;
      } else {
        endTime = startCandle.time + (scaledCount - 1) * tfDur;
      }
    } else {
      endTime = candles[candles.length - 1]!.time;
    }

    const lastCandleTime = candles[candles.length - 1]!.time;
    if (lastCandleTime >= endTime) {
      windowCompleted = true;
      let idx = startIndex;
      for (let i = startIndex; i < candles.length; i++) {
        if (candles[i]!.time <= endTime) {
          idx = i;
        } else {
          break;
        }
      }
      endIndex = idx;
      endCandle = candles[endIndex]!;
    } else {
      windowCompleted = false;
      endIndex = candles.length - 1;
      endCandle = null;
    }
  } else {
    endIndex = candles.length - 1;
    endCandle = candles[endIndex]!;
  }

  const orderType = inferOrderType(drawing, side, startCandle.open);
  const orderTypeLabel = resolveOrderTypeLabel(side, orderType);

  const risk = Math.abs(drawing.entryPrice - drawing.stopLoss);
  const reward = Math.abs(drawing.takeProfit - drawing.entryPrice);
  const riskRewardRatio = risk > 0 ? reward / risk : 0;

  if (drawing.status) {
    const overriddenStatus = drawing.status;
    const filledTimeOv =
      toUnixSeconds(drawing.filledTime) ??
      (overriddenStatus === 'pending' || overriddenStatus === 'missed'
        ? undefined
        : startCandle.time);
    const filledCandleOv =
      filledTimeOv !== undefined
        ? (candles.find((c) => c.time >= filledTimeOv) ?? startCandle)
        : null;
    const closedTimeOv =
      toUnixSeconds(drawing.closedTime) ??
      (overriddenStatus === 'tp' ||
      overriddenStatus === 'sl' ||
      overriddenStatus === 'open'
        ? candles[endIndex]!.time
        : undefined);
    const closedCandleOv =
      closedTimeOv !== undefined
        ? (candles.find((c) => c.time >= closedTimeOv) ?? candles[endIndex]!)
        : null;
    const exitPriceOv =
      typeof drawing.exitPrice === 'number'
        ? drawing.exitPrice
        : overriddenStatus === 'tp'
          ? drawing.takeProfit
          : overriddenStatus === 'sl'
            ? drawing.stopLoss
            : overriddenStatus === 'open'
              ? candles[endIndex]!.close
              : drawing.entryPrice;

    const isInProfitOv =
      overriddenStatus === 'tp'
        ? true
        : overriddenStatus === 'sl'
          ? false
          : side === 'long'
            ? exitPriceOv >= drawing.entryPrice
            : exitPriceOv <= drawing.entryPrice;

    const pnlRatioOv =
      risk > 0 &&
      (overriddenStatus === 'tp' ||
        overriddenStatus === 'sl' ||
        overriddenStatus === 'open')
        ? ((side === 'long'
            ? exitPriceOv - drawing.entryPrice
            : drawing.entryPrice - exitPriceOv) /
            risk) *
          1
        : 0;

    return {
      side,
      orderType,
      orderTypeLabel,
      status: overriddenStatus,
      startCandle,
      startIndex,
      endCandle,
      endIndex,
      endTime,
      isInfinite,
      filledCandle: filledCandleOv,
      filledTime: filledTimeOv,
      closedCandle: closedCandleOv,
      closedTime: closedTimeOv,
      exitPrice: exitPriceOv,
      riskRewardRatio,
      pnlRatio: pnlRatioOv,
      isInProfit: isInProfitOv,
    };
  }

  let filledIndex = -1;
  if (orderType === 'market') {
    filledIndex = startIndex;
  } else {
    for (let i = startIndex; i <= endIndex; i++) {
      const c = candles[i]!;
      if (c.low <= drawing.entryPrice && drawing.entryPrice <= c.high) {
        filledIndex = i;
        break;
      }
    }
  }

  if (filledIndex === -1) {
    const status: PositionStatus =
      !isInfinite && windowCompleted ? 'missed' : 'pending';
    return {
      side,
      orderType,
      orderTypeLabel,
      status,
      startCandle,
      startIndex,
      endCandle,
      endIndex,
      endTime,
      isInfinite,
      filledCandle: null,
      filledTime: undefined,
      closedCandle: null,
      closedTime: undefined,
      exitPrice: drawing.entryPrice,
      riskRewardRatio,
      pnlRatio: 0,
      isInProfit: false,
    };
  }

  const filledCandle = candles[filledIndex]!;
  let status: PositionStatus = 'open';
  let closedIndex = endIndex;
  let exitPrice = candles[endIndex]!.close;

  for (let j = filledIndex; j <= endIndex; j++) {
    const c = candles[j]!;
    const hitSl =
      side === 'long' ? c.low <= drawing.stopLoss : c.high >= drawing.stopLoss;
    const hitTp =
      side === 'long'
        ? c.high >= drawing.takeProfit
        : c.low <= drawing.takeProfit;

    if (hitSl) {
      status = 'sl';
      closedIndex = j;
      exitPrice = drawing.stopLoss;
      break;
    }
    if (hitTp) {
      status = 'tp';
      closedIndex = j;
      exitPrice = drawing.takeProfit;
      break;
    }
  }

  const closedCandle = candles[closedIndex]!;
  const isInProfit =
    status === 'tp'
      ? true
      : status === 'sl'
        ? false
        : side === 'long'
          ? exitPrice >= drawing.entryPrice
          : exitPrice <= drawing.entryPrice;

  const pnlRatio =
    risk > 0
      ? (side === 'long'
          ? exitPrice - drawing.entryPrice
          : drawing.entryPrice - exitPrice) / risk
      : 0;

  return {
    side,
    orderType,
    orderTypeLabel,
    status,
    startCandle,
    startIndex,
    endCandle,
    endIndex,
    endTime,
    isInfinite,
    filledCandle,
    filledTime: filledCandle.time,
    closedCandle,
    closedTime: closedCandle.time,
    exitPrice,
    riskRewardRatio,
    pnlRatio,
    isInProfit,
  };
}
