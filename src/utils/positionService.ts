import {
  type Candle,
  type PositionDrawing,
  type PositionModification,
  type PositionOrderType,
  type PositionPartialClose,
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

export interface PositionSegment {
  startIndex: number;
  endIndex: number;
  startTime: number;
  endTime: number;
  entryPrice: number;
  stopLoss: number;
  takeProfit: number;
  isEdited: boolean;
}

export interface EvaluatedPartialClose {
  time: number;
  candleIndex: number;
  price: number;
  percent: number;
  remainingPercent: number;
  pnlRatio: number;
  weightedPnlRatio: number;
  note?: string;
}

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
  cancelledCandle: Candle | null;
  cancelledTime?: number;
  exitPrice: number;
  riskRewardRatio: number;
  pnlRatio: number;
  isInProfit: boolean;
  isEdited: boolean;
  editTimes: number[];
  segments: PositionSegment[];
  activeEntryPrice: number;
  activeStopLoss: number;
  activeTakeProfit: number;
  partialCloses: EvaluatedPartialClose[];
  closedPercent: number;
  remainingPercent: number;
  realizedPnlRatio: number;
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
  initialEntry: number,
): PositionOrderType {
  if (
    drawing.orderType === 'market' ||
    drawing.orderType === 'limit' ||
    drawing.orderType === 'stop'
  ) {
    return drawing.orderType;
  }
  const epsilon = Math.max(1e-7, Math.abs(startOpen) * 1e-6);
  if (Math.abs(initialEntry - startOpen) <= epsilon) {
    return 'market';
  }
  if (side === 'long') {
    return initialEntry < startOpen ? 'limit' : 'stop';
  }
  return initialEntry > startOpen ? 'limit' : 'stop';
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
  const modsKey = Array.isArray(drawing.modifications)
    ? drawing.modifications
        .map(
          (m) =>
            `${m.time}:${m.entryPrice ?? ''}:${m.stopLoss ?? ''}:${m.takeProfit ?? ''}:${m.status ?? ''}:${m.cancelledTime ?? ''}`,
        )
        .join(',')
    : '';
  const partialsKey = Array.isArray(drawing.partialCloses)
    ? drawing.partialCloses
        .map((p) => `${p.time}:${p.percent}:${p.price ?? ''}`)
        .join(',')
    : '';
  const cacheKey = `${drawing.id}|${drawing.fromTime ?? ''}|${drawing.toTime ?? ''}|${drawing.entryPrice}|${drawing.stopLoss}|${drawing.takeProfit}|${drawing.initialEntryPrice ?? ''}|${drawing.initialStopLoss ?? ''}|${drawing.initialTakeProfit ?? ''}|${drawing.status ?? ''}|${drawing.cancelledTime ?? ''}|${modsKey}|${partialsKey}|${drawing.orderType ?? ''}|${currentTimeframe ?? ''}`;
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

  let isInfinite =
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

  const initEntry =
    typeof drawing.initialEntryPrice === 'number'
      ? drawing.initialEntryPrice
      : drawing.entryPrice;
  const initSl =
    typeof drawing.initialStopLoss === 'number'
      ? drawing.initialStopLoss
      : drawing.stopLoss;
  const initTp =
    typeof drawing.initialTakeProfit === 'number'
      ? drawing.initialTakeProfit
      : drawing.takeProfit;

  const orderType = inferOrderType(drawing, side, startCandle.open, initEntry);
  const orderTypeLabel = resolveOrderTypeLabel(side, orderType);

  const sortedMods: PositionModification[] = Array.isArray(
    drawing.modifications,
  )
    ? [...drawing.modifications].sort((a, b) => a.time - b.time)
    : [];

  let cancelTime = toUnixSeconds(drawing.cancelledTime);
  if (cancelTime === undefined) {
    for (const m of sortedMods) {
      if (m.status === 'cancelled' || m.cancelledTime !== undefined) {
        cancelTime = m.cancelledTime ?? m.time;
        break;
      }
    }
  }

  const rawPartialCloses: PositionPartialClose[] = [];
  if (Array.isArray(drawing.partialCloses)) {
    for (const pc of drawing.partialCloses) {
      if (pc && Number.isFinite(pc.percent) && pc.percent > 0) {
        rawPartialCloses.push({
          time: pc.time,
          percent: Math.min(100, pc.percent),
          ...(typeof pc.price === 'number' ? { price: pc.price } : {}),
          ...(typeof pc.note === 'string' ? { note: pc.note } : {}),
        });
      }
    }
  }
  for (const m of sortedMods) {
    if (
      typeof m.partialClosePercent === 'number' &&
      Number.isFinite(m.partialClosePercent) &&
      m.partialClosePercent > 0
    ) {
      rawPartialCloses.push({
        time: m.time,
        percent: Math.min(100, m.partialClosePercent),
        ...(typeof m.partialClosePrice === 'number'
          ? { price: m.partialClosePrice }
          : {}),
        ...(typeof m.note === 'string' ? { note: m.note } : {}),
      });
    }
  }
  const sortedPartials = rawPartialCloses.sort((a, b) => a.time - b.time);

  const hasSimpleStatusOverride =
    Boolean(drawing.status) &&
    drawing.status !== 'cancelled' &&
    sortedMods.length === 0 &&
    sortedPartials.length === 0 &&
    cancelTime === undefined;

  if (hasSimpleStatusOverride && drawing.status) {
    const overriddenStatus = drawing.status;
    const riskOv = Math.abs(drawing.entryPrice - drawing.stopLoss);
    const rewardOv = Math.abs(drawing.takeProfit - drawing.entryPrice);
    const rrOv = riskOv > 0 ? rewardOv / riskOv : 0;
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
      riskOv > 0 &&
      (overriddenStatus === 'tp' ||
        overriddenStatus === 'sl' ||
        overriddenStatus === 'open')
        ? ((side === 'long'
            ? exitPriceOv - drawing.entryPrice
            : drawing.entryPrice - exitPriceOv) /
            riskOv) *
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
      cancelledCandle: null,
      cancelledTime: undefined,
      exitPrice: exitPriceOv,
      riskRewardRatio: rrOv,
      pnlRatio: pnlRatioOv,
      isInProfit: isInProfitOv,
      isEdited: false,
      editTimes: [],
      segments: [
        {
          startIndex,
          endIndex,
          startTime: startCandle.time,
          endTime: candles[endIndex]!.time,
          entryPrice: drawing.entryPrice,
          stopLoss: drawing.stopLoss,
          takeProfit: drawing.takeProfit,
          isEdited: false,
        },
      ],
      activeEntryPrice: drawing.entryPrice,
      activeStopLoss: drawing.stopLoss,
      activeTakeProfit: drawing.takeProfit,
      partialCloses: [],
      closedPercent: overriddenStatus === 'closed' ? 100 : 0,
      remainingPercent: overriddenStatus === 'closed' ? 0 : 100,
      realizedPnlRatio: 0,
    };
  }

  let curEntry = initEntry;
  let curSl = initSl;
  let curTp = initTp;
  let modCursor = 0;
  let partialCursor = 0;
  let remainingPercent = 100;
  let closedPercent = 0;
  let realizedPnlRatio = 0;
  const evaluatedPartials: EvaluatedPartialClose[] = [];

  let filledIndex = -1;
  let filledPrice = initEntry;
  let closedIndex = -1;
  let status: PositionStatus = 'pending';
  let exitPrice = curEntry;
  let cancelledCandle: Candle | null = null;
  let resolvedCancelledTime: number | undefined;

  const editTimes: number[] = [];
  const segments: PositionSegment[] = [
    {
      startIndex,
      endIndex: startIndex,
      startTime: startCandle.time,
      endTime: startCandle.time,
      entryPrice: curEntry,
      stopLoss: curSl,
      takeProfit: curTp,
      isEdited: false,
    },
  ];
  let currentSeg = segments[0]!;
  let lastLoopIndex = startIndex;

  for (let i = startIndex; i <= endIndex; i++) {
    const c = candles[i]!;
    lastLoopIndex = i;

    let changed = false;
    while (
      modCursor < sortedMods.length &&
      sortedMods[modCursor]!.time <= c.time
    ) {
      const m = sortedMods[modCursor]!;
      if (
        filledIndex === -1 &&
        typeof m.entryPrice === 'number' &&
        m.entryPrice !== curEntry
      ) {
        curEntry = m.entryPrice;
        changed = true;
      }
      if (typeof m.stopLoss === 'number' && m.stopLoss !== curSl) {
        curSl = m.stopLoss;
        changed = true;
      }
      if (typeof m.takeProfit === 'number' && m.takeProfit !== curTp) {
        curTp = m.takeProfit;
        changed = true;
      }
      modCursor++;
    }

    if (changed) {
      if (i > currentSeg.startIndex) {
        currentSeg.endIndex = i - 1;
        currentSeg.endTime = candles[i - 1]!.time;
        editTimes.push(c.time);
        const nextSeg: PositionSegment = {
          startIndex: i,
          endIndex: i,
          startTime: c.time,
          endTime: c.time,
          entryPrice: curEntry,
          stopLoss: curSl,
          takeProfit: curTp,
          isEdited: true,
        };
        segments.push(nextSeg);
        currentSeg = nextSeg;
      } else {
        currentSeg.entryPrice = curEntry;
        currentSeg.stopLoss = curSl;
        currentSeg.takeProfit = curTp;
        currentSeg.isEdited = true;
      }
    }

    if (filledIndex === -1) {
      const canFillNow =
        (orderType === 'market' && i === startIndex) ||
        (c.low <= curEntry && curEntry <= c.high);
      if (canFillNow) {
        filledIndex = i;
        filledPrice = curEntry;
      }
    }

    if (filledIndex !== -1) {
      const hitSl = side === 'long' ? c.low <= curSl : c.high >= curSl;
      const hitTp = side === 'long' ? c.high >= curTp : c.low <= curTp;

      if (hitSl) {
        status = 'sl';
        closedIndex = i;
        exitPrice = curSl;
        break;
      }
      if (hitTp) {
        status = 'tp';
        closedIndex = i;
        exitPrice = curTp;
        break;
      }

      while (
        partialCursor < sortedPartials.length &&
        sortedPartials[partialCursor]!.time <= c.time &&
        remainingPercent > 0
      ) {
        const pc = sortedPartials[partialCursor]!;
        partialCursor++;
        const actualPercent = Math.min(remainingPercent, pc.percent);
        if (actualPercent <= 0) continue;
        const closePrice = typeof pc.price === 'number' ? pc.price : c.close;
        const initRisk = Math.abs(filledPrice - initSl);
        const curRisk = Math.abs(filledPrice - curSl);
        const baseRisk = initRisk > 0 ? initRisk : curRisk;
        const slicePnl =
          baseRisk > 0
            ? (side === 'long'
                ? closePrice - filledPrice
                : filledPrice - closePrice) / baseRisk
            : 0;
        const weightedPnl = slicePnl * (actualPercent / 100);
        closedPercent = Math.min(100, closedPercent + actualPercent);
        remainingPercent = Math.max(0, 100 - closedPercent);
        realizedPnlRatio += weightedPnl;
        evaluatedPartials.push({
          time: c.time,
          candleIndex: i,
          price: closePrice,
          percent: actualPercent,
          remainingPercent,
          pnlRatio: slicePnl,
          weightedPnlRatio: weightedPnl,
          ...(pc.note !== undefined ? { note: pc.note } : {}),
        });
        if (remainingPercent <= 1e-6) {
          remainingPercent = 0;
          closedPercent = 100;
          status = 'closed';
          closedIndex = i;
          exitPrice = closePrice;
          endIndex = i;
          endCandle = c;
          isInfinite = false;
          break;
        }
      }
      if (status === 'closed') {
        break;
      }
    }

    if (cancelTime !== undefined && c.time >= cancelTime) {
      status = 'cancelled';
      cancelledCandle = c;
      resolvedCancelledTime = c.time;
      endIndex = i;
      endCandle = c;
      isInfinite = false;
      if (filledIndex !== -1) {
        closedIndex = i;
        exitPrice = c.close;
      } else {
        exitPrice = curEntry;
      }
      break;
    }
  }

  currentSeg.endIndex = lastLoopIndex;
  currentSeg.endTime = candles[lastLoopIndex]!.time;

  if (
    status !== 'sl' &&
    status !== 'tp' &&
    status !== 'cancelled' &&
    status !== 'closed'
  ) {
    if (filledIndex === -1) {
      status = !isInfinite && windowCompleted ? 'missed' : 'pending';
      exitPrice = curEntry;
    } else {
      status = 'open';
      closedIndex = endIndex;
      exitPrice = candles[endIndex]!.close;
    }
  }

  const activeEntry = filledIndex !== -1 ? filledPrice : curEntry;
  const initRiskVal = Math.abs(activeEntry - initSl);
  const curRiskVal = Math.abs(activeEntry - curSl);
  const risk =
    evaluatedPartials.length > 0 && initRiskVal > 0 ? initRiskVal : curRiskVal;
  const reward = Math.abs(curTp - activeEntry);
  const riskRewardRatio = curRiskVal > 0 ? reward / curRiskVal : 0;

  const filledCandle = filledIndex !== -1 ? candles[filledIndex]! : null;
  const closedCandle = closedIndex !== -1 ? candles[closedIndex]! : null;

  const remainingPnlRatio =
    filledIndex !== -1 && risk > 0
      ? (side === 'long' ? exitPrice - filledPrice : filledPrice - exitPrice) /
        risk
      : 0;

  const pnlRatio =
    evaluatedPartials.length > 0
      ? realizedPnlRatio + (remainingPercent / 100) * remainingPnlRatio
      : remainingPnlRatio;

  const isInProfit =
    filledIndex === -1
      ? false
      : evaluatedPartials.length > 0
        ? pnlRatio >= 0
        : status === 'tp'
          ? true
          : status === 'sl'
            ? false
            : side === 'long'
              ? exitPrice >= filledPrice
              : exitPrice <= filledPrice;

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
    filledTime: filledCandle?.time,
    closedCandle,
    closedTime: closedCandle?.time,
    cancelledCandle,
    cancelledTime: resolvedCancelledTime,
    exitPrice,
    riskRewardRatio,
    pnlRatio,
    isInProfit,
    isEdited: editTimes.length > 0 || segments.some((s) => s.isEdited),
    editTimes,
    segments,
    activeEntryPrice: activeEntry,
    activeStopLoss: curSl,
    activeTakeProfit: curTp,
    partialCloses: evaluatedPartials,
    closedPercent,
    remainingPercent,
    realizedPnlRatio,
  };
}
