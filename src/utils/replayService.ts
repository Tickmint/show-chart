import {
  type Candle,
  type CandleLabelConfig,
  type CandleMutationPatch,
  type CandleNewsItem,
  type ChartReplayStep,
  type Drawing,
  type DrawingMutations,
  type DrawingPatch,
  type ForexChartData,
  type PositionDrawing,
  type PositionModification,
  type PositionPartialClose,
  type PositionStatus,
  type StepTimeframePatch,
  type TimeframeData,
} from '../types/chart.js';
import { canInheritTimeframe } from './timeframeService.js';

export interface ReplayStepMetadata {
  title?: string;
  description?: string;
}

export function hasReplaySteps(
  data: ForexChartData | null | undefined,
): boolean {
  return Boolean(data?.steps && data.steps.length > 0);
}

export function getReplayStepCount(
  data: ForexChartData | null | undefined,
): number {
  return data?.steps?.length ?? 0;
}

export function clampStepIndex(
  stepIndex: number,
  data: ForexChartData | null | undefined,
): number {
  const maxStep = getReplayStepCount(data);
  if (!Number.isFinite(stepIndex)) return 0;
  return Math.min(Math.max(0, Math.trunc(stepIndex)), maxStep);
}

export function getStepMetadata(
  data: ForexChartData | null | undefined,
  stepIndex: number,
): ReplayStepMetadata | null {
  if (stepIndex <= 0 || !data?.steps || data.steps.length === 0) {
    return null;
  }
  const step: ChartReplayStep | undefined = data.steps[stepIndex - 1];
  if (!step) return null;
  const title =
    typeof step.title === 'string' && step.title.trim() !== ''
      ? step.title.trim()
      : undefined;
  const description =
    typeof step.description === 'string' && step.description.trim() !== ''
      ? step.description.trim()
      : undefined;
  if (!title && !description) return null;
  return {
    ...(title ? { title } : {}),
    ...(description ? { description } : {}),
  };
}

function cloneDrawing(drawing: Drawing): Drawing {
  const copy = { ...drawing } as Drawing;
  if (
    copy.type === 'position' ||
    copy.type === 'long' ||
    copy.type === 'short' ||
    copy.type === 'trade'
  ) {
    const pos = copy as PositionDrawing;
    if (Array.isArray(pos.modifications)) {
      pos.modifications = pos.modifications.map((m) => ({ ...m }));
    }
  }
  return copy;
}

function toOptionalUnixSeconds(val: unknown): number | undefined {
  if (typeof val !== 'number' || !Number.isFinite(val)) return undefined;
  return val > 1e11 ? Math.floor(val / 1000) : Math.floor(val);
}

function normalizePatchedDrawing(
  existing: Drawing,
  patch: DrawingPatch,
  stepTime?: number,
): Drawing {
  const merged = { ...cloneDrawing(existing), ...patch } as Record<
    string,
    unknown
  >;
  const type = merged.type;

  if (
    type === 'poi' ||
    type === 'keyLevel' ||
    type === 'position' ||
    type === 'long' ||
    type === 'short' ||
    type === 'trade'
  ) {
    if (patch.mode === 'finite' && patch.isInfinite === undefined) {
      merged.isInfinite = false;
    } else if (patch.isInfinite === false && patch.mode === undefined) {
      merged.mode = 'finite';
    } else if (
      (patch.toTime !== undefined ||
        patch.candleCount !== undefined ||
        patch.targetCandleCount !== undefined) &&
      patch.mode !== 'infinite' &&
      patch.isInfinite !== true
    ) {
      merged.mode = 'finite';
      merged.isInfinite = false;
    } else if (patch.mode === 'infinite' && patch.isInfinite === undefined) {
      merged.isInfinite = true;
    } else if (patch.isInfinite === true && patch.mode === undefined) {
      merged.mode = 'infinite';
    }
  }

  if (
    type === 'position' ||
    type === 'long' ||
    type === 'short' ||
    type === 'trade'
  ) {
    const existingPos = existing as PositionDrawing;
    const rawStatus =
      typeof patch.status === 'string'
        ? patch.status.toLowerCase().trim()
        : undefined;
    const isCancelPatch =
      patch.cancel === true ||
      rawStatus === 'cancelled' ||
      rawStatus === 'canceled';

    if (isCancelPatch) {
      merged.status = 'cancelled';
      const resolvedCancelTime =
        toOptionalUnixSeconds(patch.cancelledTime) ??
        toOptionalUnixSeconds(patch.canceledTime) ??
        toOptionalUnixSeconds(patch.editedAt) ??
        toOptionalUnixSeconds(stepTime);
      if (resolvedCancelTime !== undefined) {
        merged.cancelledTime = resolvedCancelTime;
      }
      delete merged.cancel;
      delete merged.canceledTime;
    }

    const rawPartialObj =
      patch.partialClose && typeof patch.partialClose === 'object'
        ? (patch.partialClose as Record<string, unknown>)
        : undefined;
    const rawPartialPercent =
      typeof patch.partialClosePercent === 'number'
        ? patch.partialClosePercent
        : typeof patch.closePercent === 'number'
          ? patch.closePercent
          : typeof patch.cutPercent === 'number'
            ? patch.cutPercent
            : typeof rawPartialObj?.percent === 'number'
              ? rawPartialObj.percent
              : undefined;
    const hasPartialClosePatch =
      (rawPartialPercent !== undefined &&
        Number.isFinite(rawPartialPercent) &&
        rawPartialPercent > 0) ||
      Array.isArray(patch.partialCloses);

    const hasPositionMutation =
      isCancelPatch ||
      hasPartialClosePatch ||
      patch.entryPrice !== undefined ||
      patch.stopLoss !== undefined ||
      patch.takeProfit !== undefined ||
      patch.toTime !== undefined ||
      patch.status !== undefined ||
      patch.cancelledTime !== undefined;

    if (hasPositionMutation) {
      if (merged.initialEntryPrice === undefined) {
        merged.initialEntryPrice = existingPos.entryPrice;
      }
      if (merged.initialStopLoss === undefined) {
        merged.initialStopLoss = existingPos.stopLoss;
      }
      if (merged.initialTakeProfit === undefined) {
        merged.initialTakeProfit = existingPos.takeProfit;
      }

      if (hasPartialClosePatch) {
        const prevPartials: PositionPartialClose[] = Array.isArray(
          existingPos.partialCloses,
        )
          ? existingPos.partialCloses.map((p) => ({ ...p }))
          : [];
        if (
          rawPartialPercent !== undefined &&
          Number.isFinite(rawPartialPercent) &&
          rawPartialPercent > 0
        ) {
          const pcTime =
            toOptionalUnixSeconds(patch.partialCloseTime) ??
            toOptionalUnixSeconds(rawPartialObj?.time) ??
            toOptionalUnixSeconds(patch.editedAt) ??
            toOptionalUnixSeconds(stepTime);
          if (pcTime !== undefined) {
            const pcPrice =
              typeof patch.partialClosePrice === 'number'
                ? patch.partialClosePrice
                : typeof patch.closePrice === 'number'
                  ? patch.closePrice
                  : typeof patch.cutPrice === 'number'
                    ? patch.cutPrice
                    : typeof rawPartialObj?.price === 'number'
                      ? rawPartialObj.price
                      : undefined;
            const pcNote =
              typeof rawPartialObj?.note === 'string'
                ? rawPartialObj.note
                : typeof patch.note === 'string'
                  ? patch.note
                  : undefined;
            prevPartials.push({
              time: pcTime,
              percent: Math.min(100, rawPartialPercent),
              ...(pcPrice !== undefined ? { price: pcPrice } : {}),
              ...(pcNote !== undefined ? { note: pcNote } : {}),
            });
          }
        }
        if (Array.isArray(patch.partialCloses)) {
          for (const rawItem of patch.partialCloses) {
            if (!rawItem || typeof rawItem !== 'object') continue;
            const item = rawItem as Record<string, unknown>;
            const itemPct =
              typeof item.percent === 'number' ? item.percent : undefined;
            const itemTime =
              toOptionalUnixSeconds(item.time) ??
              toOptionalUnixSeconds(patch.editedAt) ??
              toOptionalUnixSeconds(stepTime);
            if (
              itemPct !== undefined &&
              Number.isFinite(itemPct) &&
              itemPct > 0 &&
              itemTime !== undefined
            ) {
              prevPartials.push({
                time: itemTime,
                percent: Math.min(100, itemPct),
                ...(typeof item.price === 'number'
                  ? { price: item.price }
                  : {}),
                ...(typeof item.note === 'string' ? { note: item.note } : {}),
              });
            }
          }
        }
        merged.partialCloses = prevPartials;
      }

      delete merged.partialClose;
      delete merged.partialClosePercent;
      delete merged.partialClosePrice;
      delete merged.closePercent;
      delete merged.cutPercent;
      delete merged.closePrice;
      delete merged.cutPrice;
      delete merged.partialCloseTime;

      const hasModFields =
        isCancelPatch ||
        patch.entryPrice !== undefined ||
        patch.stopLoss !== undefined ||
        patch.takeProfit !== undefined ||
        patch.toTime !== undefined ||
        patch.status !== undefined ||
        patch.cancelledTime !== undefined;

      const editTime =
        toOptionalUnixSeconds(patch.editedAt) ??
        toOptionalUnixSeconds(patch.cancelledTime) ??
        toOptionalUnixSeconds(patch.canceledTime) ??
        toOptionalUnixSeconds(stepTime);

      if (hasModFields && editTime !== undefined) {
        const prevMods = Array.isArray(existingPos.modifications)
          ? existingPos.modifications.map((m) => ({ ...m }))
          : [];
        const modEntry: PositionModification = {
          time: editTime,
          ...(typeof patch.entryPrice === 'number'
            ? { entryPrice: patch.entryPrice }
            : {}),
          ...(typeof patch.stopLoss === 'number'
            ? { stopLoss: patch.stopLoss }
            : {}),
          ...(typeof patch.takeProfit === 'number'
            ? { takeProfit: patch.takeProfit }
            : {}),
          ...(toOptionalUnixSeconds(patch.toTime) !== undefined
            ? { toTime: toOptionalUnixSeconds(patch.toTime) }
            : {}),
          ...(typeof merged.status === 'string' && patch.status !== undefined
            ? { status: merged.status as PositionStatus }
            : isCancelPatch
              ? { status: 'cancelled' as PositionStatus }
              : {}),
          ...(toOptionalUnixSeconds(merged.cancelledTime) !== undefined &&
          isCancelPatch
            ? { cancelledTime: toOptionalUnixSeconds(merged.cancelledTime) }
            : {}),
          ...(typeof patch.note === 'string' ? { note: patch.note } : {}),
        };
        prevMods.push(modEntry);
        merged.modifications = prevMods;
      }
    }
  }

  return merged as unknown as Drawing;
}

function applyDrawingMutationsToList(
  drawings: Drawing[],
  mutations: DrawingMutations,
  defaultSourceTimeframe?: string,
  fallbackList?: Drawing[],
  stepTime?: number,
): void {
  if (Array.isArray(mutations.remove) && mutations.remove.length > 0) {
    const removeSet = new Set(mutations.remove);
    for (let i = drawings.length - 1; i >= 0; i--) {
      if (removeSet.has(drawings[i]!.id)) {
        drawings.splice(i, 1);
      }
    }
    if (fallbackList) {
      for (let i = fallbackList.length - 1; i >= 0; i--) {
        if (removeSet.has(fallbackList[i]!.id)) {
          fallbackList.splice(i, 1);
        }
      }
    }
  }

  if (Array.isArray(mutations.hide) && mutations.hide.length > 0) {
    const hideSet = new Set(mutations.hide);
    for (let i = 0; i < drawings.length; i++) {
      if (hideSet.has(drawings[i]!.id)) {
        drawings[i] = { ...drawings[i]!, visible: false };
      }
    }
    if (fallbackList) {
      for (let i = 0; i < fallbackList.length; i++) {
        if (hideSet.has(fallbackList[i]!.id)) {
          fallbackList[i] = { ...fallbackList[i]!, visible: false };
        }
      }
    }
  }

  if (Array.isArray(mutations.update) && mutations.update.length > 0) {
    for (const patch of mutations.update) {
      if (!patch || typeof patch.id !== 'string') continue;
      const idx = drawings.findIndex((d) => d.id === patch.id);
      if (idx >= 0) {
        drawings[idx] = normalizePatchedDrawing(
          drawings[idx]!,
          patch,
          stepTime,
        );
      } else if (fallbackList) {
        const fbIdx = fallbackList.findIndex((d) => d.id === patch.id);
        if (fbIdx >= 0) {
          fallbackList[fbIdx] = normalizePatchedDrawing(
            fallbackList[fbIdx]!,
            patch,
            stepTime,
          );
        }
      }
    }
  }

  if (Array.isArray(mutations.add) && mutations.add.length > 0) {
    for (const rawDrawing of mutations.add) {
      if (!rawDrawing || typeof rawDrawing.id !== 'string') continue;
      const nextDrawing: Drawing =
        defaultSourceTimeframe && !rawDrawing.sourceTimeframe
          ? { ...rawDrawing, sourceTimeframe: defaultSourceTimeframe }
          : { ...rawDrawing };
      const existingIdx = drawings.findIndex((d) => d.id === nextDrawing.id);
      if (existingIdx >= 0) {
        drawings[existingIdx] = nextDrawing;
      } else {
        drawings.push(nextDrawing);
      }
    }
  }
}

function mergeLabels(
  existing: CandleLabelConfig[] | undefined,
  incoming: CandleLabelConfig[] | undefined,
): CandleLabelConfig[] | undefined {
  if (!incoming || incoming.length === 0) return existing;
  const result = existing ? existing.map((item) => ({ ...item })) : [];
  for (const label of incoming) {
    if (label.id) {
      const idx = result.findIndex((item) => item.id === label.id);
      if (idx >= 0) {
        result[idx] = { ...result[idx]!, ...label };
        continue;
      }
    }
    result.push({ ...label });
  }
  return result;
}

function mergeNews(
  existing: CandleNewsItem[] | undefined,
  incoming: CandleNewsItem[] | undefined,
): CandleNewsItem[] | undefined {
  if (!incoming || incoming.length === 0) return existing;
  const result = existing ? existing.map((item) => ({ ...item })) : [];
  for (const news of incoming) {
    if (news.id) {
      const idx = result.findIndex((item) => item.id === news.id);
      if (idx >= 0) {
        result[idx] = { ...result[idx]!, ...news };
        continue;
      }
    }
    result.push({ ...news });
  }
  return result;
}

function upsertCandles(
  candles: Candle[],
  incomingCandles: Candle[],
  indexByTime?: Map<number, number>,
): void {
  let needsSort = false;
  for (const incoming of incomingCandles) {
    const existingIdx = indexByTime
      ? (indexByTime.get(incoming.time) ?? -1)
      : candles.findIndex((c) => c.time === incoming.time);
    if (existingIdx >= 0) {
      const existing = candles[existingIdx]!;
      const mergedLabels = mergeLabels(existing.labels, incoming.labels);
      const mergedNews = mergeNews(existing.news, incoming.news);
      candles[existingIdx] = {
        ...existing,
        ...incoming,
        ...(mergedLabels ? { labels: mergedLabels } : {}),
        ...(mergedNews ? { news: mergedNews } : {}),
      };
    } else {
      const cloned: Candle = {
        ...incoming,
        ...(incoming.labels
          ? { labels: incoming.labels.map((l) => ({ ...l })) }
          : {}),
        ...(incoming.news
          ? { news: incoming.news.map((n) => ({ ...n })) }
          : {}),
      };
      if (
        candles.length > 0 &&
        cloned.time < candles[candles.length - 1]!.time
      ) {
        needsSort = true;
      }
      const newIdx = candles.length;
      candles.push(cloned);
      if (indexByTime) {
        indexByTime.set(cloned.time, newIdx);
      }
    }
  }
  if (needsSort) {
    candles.sort((a, b) => a.time - b.time);
    if (indexByTime) {
      indexByTime.clear();
      for (let i = 0; i < candles.length; i++) {
        indexByTime.set(candles[i]!.time, i);
      }
    }
  }
}

function applyCandleUpdates(
  candles: Candle[],
  updates: CandleMutationPatch[],
  indexByTime?: Map<number, number>,
): void {
  for (const patch of updates) {
    const targetTime = Number(patch.time);
    if (!Number.isFinite(targetTime)) continue;
    const idx = indexByTime
      ? (indexByTime.get(targetTime) ?? -1)
      : candles.findIndex((c) => c.time === targetTime);
    if (idx < 0) continue;

    const existing = candles[idx]!;
    let labels = existing.labels
      ? existing.labels.map((l) => ({ ...l }))
      : existing.label
        ? [{ ...existing.label }]
        : undefined;
    let news = existing.news ? existing.news.map((n) => ({ ...n })) : undefined;

    if (
      Array.isArray(patch.removeLabels) &&
      patch.removeLabels.length > 0 &&
      labels
    ) {
      const removeSet = new Set(patch.removeLabels);
      labels = labels.filter((l) => !l.id || !removeSet.has(l.id));
    }

    if (
      Array.isArray(patch.hideLabels) &&
      patch.hideLabels.length > 0 &&
      labels
    ) {
      const hideSet = new Set(patch.hideLabels);
      labels = labels.map((l) =>
        l.id && hideSet.has(l.id) ? { ...l, visible: false } : l,
      );
    }

    if (
      Array.isArray(patch.updateLabels) &&
      patch.updateLabels.length > 0 &&
      labels
    ) {
      for (const lp of patch.updateLabels) {
        if (!lp || typeof lp.id !== 'string') continue;
        const lIdx = labels.findIndex((l) => l.id === lp.id);
        if (lIdx >= 0) {
          labels[lIdx] = { ...labels[lIdx]!, ...lp } as CandleLabelConfig;
        }
      }
    }

    if (Array.isArray(patch.addLabels) && patch.addLabels.length > 0) {
      labels = mergeLabels(labels, patch.addLabels);
    }

    if (
      Array.isArray(patch.removeNews) &&
      patch.removeNews.length > 0 &&
      news
    ) {
      const removeSet = new Set(patch.removeNews);
      news = news.filter((n) => !n.id || !removeSet.has(n.id));
    }

    if (
      Array.isArray(patch.updateNews) &&
      patch.updateNews.length > 0 &&
      news
    ) {
      for (const np of patch.updateNews) {
        if (!np || typeof np.id !== 'string') continue;
        const nIdx = news.findIndex((n) => n.id === np.id);
        if (nIdx >= 0) {
          news[nIdx] = { ...news[nIdx]!, ...np } as CandleNewsItem;
        }
      }
    }

    if (Array.isArray(patch.addNews) && patch.addNews.length > 0) {
      news = mergeNews(news, patch.addNews);
    }

    const updated: Candle = { ...existing };
    if (labels !== undefined) {
      updated.labels = labels;
      delete updated.label;
    }
    if (news !== undefined) {
      updated.news = news;
    }
    candles[idx] = updated;
  }
}

const stepSnapshotCache = new WeakMap<
  ForexChartData,
  Map<number, ForexChartData>
>();

export function resolveChartDataAtStep(
  baseData: ForexChartData,
  stepIndex: number,
): ForexChartData {
  if (stepIndex <= 0 || !baseData.steps || baseData.steps.length === 0) {
    return baseData;
  }

  const targetStep = clampStepIndex(stepIndex, baseData);
  if (targetStep <= 0) {
    return baseData;
  }

  let cacheForData = stepSnapshotCache.get(baseData);
  if (!cacheForData) {
    cacheForData = new Map();
    stepSnapshotCache.set(baseData, cacheForData);
  }

  const cachedExact = cacheForData.get(targetStep);
  if (cachedExact) {
    return cachedExact;
  }

  let startStep = 0;
  let sourceData: ForexChartData = baseData;
  for (const [stepNum, snap] of cacheForData.entries()) {
    if (stepNum < targetStep && stepNum > startStep) {
      startStep = stepNum;
      sourceData = snap;
    }
  }

  const commonDrawings = sourceData.commonDrawings
    ? sourceData.commonDrawings.map(cloneDrawing)
    : [];

  const timeframes: Record<string, TimeframeData> = {};
  const indexMaps: Record<string, Map<number, number>> = {};
  for (const [tfKey, tfVal] of Object.entries(sourceData.timeframes || {})) {
    const candlesCopy = tfVal.candles ? tfVal.candles.slice() : [];
    const idxMap = new Map<number, number>();
    for (let k = 0; k < candlesCopy.length; k++) {
      idxMap.set(candlesCopy[k]!.time, k);
    }
    indexMaps[tfKey] = idxMap;
    timeframes[tfKey] = {
      candles: candlesCopy,
      drawings: tfVal.drawings ? tfVal.drawings.map(cloneDrawing) : [],
    };
  }

  for (let i = startStep; i < targetStep; i++) {
    const step = baseData.steps[i];
    if (!step) continue;

    if (step.commonDrawings) {
      applyDrawingMutationsToList(
        commonDrawings,
        step.commonDrawings,
        undefined,
        undefined,
        step.time,
      );
    }

    if (step.timeframes) {
      for (const [tfKey, tfPatch] of Object.entries(step.timeframes)) {
        if (!tfPatch) continue;
        if (!timeframes[tfKey]) {
          timeframes[tfKey] = { candles: [], drawings: [] };
          indexMaps[tfKey] = new Map<number, number>();
        }
        const tfData = timeframes[tfKey]!;
        const idxMap = indexMaps[tfKey]!;
        if (!tfData.drawings) {
          tfData.drawings = [];
        }

        if (Array.isArray(tfPatch.candles) && tfPatch.candles.length > 0) {
          upsertCandles(tfData.candles, tfPatch.candles, idxMap);
        }

        if (
          Array.isArray(tfPatch.candleUpdates) &&
          tfPatch.candleUpdates.length > 0
        ) {
          applyCandleUpdates(tfData.candles, tfPatch.candleUpdates, idxMap);
        }

        if (tfPatch.drawings) {
          applyDrawingMutationsToList(
            tfData.drawings,
            tfPatch.drawings,
            tfKey,
            commonDrawings,
            step.time,
          );
        }
      }
    }
  }

  const resolved: ForexChartData = {
    ...baseData,
    commonDrawings,
    timeframes,
  };
  cacheForData.set(targetStep, resolved);
  return resolved;
}

export const REPLAY_SPEED_OPTIONS = [0.5, 1, 2, 3, 5, 10] as const;
export type ReplaySpeed = (typeof REPLAY_SPEED_OPTIONS)[number];
export const DEFAULT_REPLAY_SPEED: ReplaySpeed = 1;
export const BASE_REPLAY_INTERVAL_MS = 1000;

export function getReplayIntervalMs(speed: number): number {
  if (!Number.isFinite(speed) || speed <= 0) {
    return BASE_REPLAY_INTERVAL_MS;
  }
  return Math.max(100, Math.round(BASE_REPLAY_INTERVAL_MS / speed));
}

export function formatReplaySpeed(speed: number): string {
  return `${speed}x`;
}

export function getNextPlaybackStep(
  currentStep: number,
  totalSteps: number,
): { nextStep: number; shouldContinue: boolean } {
  if (totalSteps <= 0) {
    return { nextStep: 0, shouldContinue: false };
  }
  const clamped = Number.isFinite(currentStep)
    ? Math.min(Math.max(0, Math.trunc(currentStep)), totalSteps)
    : 0;
  if (clamped >= totalSteps) {
    return { nextStep: totalSteps, shouldContinue: false };
  }
  const nextStep = clamped + 1;
  return { nextStep, shouldContinue: nextStep < totalSteps };
}

function hasItems(value: unknown): boolean {
  return Array.isArray(value) && value.length > 0;
}

function hasDrawingMutations(mutations: DrawingMutations | undefined): boolean {
  if (!mutations) return false;
  return (
    hasItems(mutations.add) ||
    hasItems(mutations.update) ||
    hasItems(mutations.hide) ||
    hasItems(mutations.remove)
  );
}

function hasCandleChanges(patch: StepTimeframePatch): boolean {
  return (
    hasItems(patch.candles) ||
    hasItems(patch.candleUpdates) ||
    (patch.candlesDelta !== undefined && patch.candlesDelta !== null)
  );
}

export function isStepActiveForTimeframe(
  step: ChartReplayStep | undefined,
  timeframe: string,
  units?: Record<string, number>,
): boolean {
  if (!step) return false;
  if (hasDrawingMutations(step.commonDrawings)) return true;
  for (const [tfKey, patch] of Object.entries(step.timeframes ?? {})) {
    if (!patch) continue;
    if (tfKey === timeframe && hasCandleChanges(patch)) return true;
    if (
      hasDrawingMutations(patch.drawings) &&
      canInheritTimeframe(tfKey, timeframe, units)
    ) {
      return true;
    }
  }
  return false;
}

export function getNextActiveStep(
  data: ForexChartData | null | undefined,
  currentStep: number,
  timeframe: string,
): number {
  const steps = data?.steps ?? [];
  const start = clampStepIndex(currentStep, data);
  for (let i = start; i < steps.length; i++) {
    if (isStepActiveForTimeframe(steps[i], timeframe, data?.timeframeUnits)) {
      return i + 1;
    }
  }
  return steps.length;
}

export function getPrevActiveStep(
  data: ForexChartData | null | undefined,
  currentStep: number,
  timeframe: string,
): number {
  const steps = data?.steps ?? [];
  const start = clampStepIndex(currentStep, data);
  for (let j = start - 1; j > 0; j--) {
    if (
      isStepActiveForTimeframe(steps[j - 1], timeframe, data?.timeframeUnits)
    ) {
      return j;
    }
  }
  return 0;
}

export function getPlayToggleResult(
  isPlaying: boolean,
  currentStep: number,
  totalSteps: number,
): { isPlaying: boolean; nextStep: number } {
  if (totalSteps <= 0) {
    return { isPlaying: false, nextStep: 0 };
  }
  const clamped = Number.isFinite(currentStep)
    ? Math.min(Math.max(0, Math.trunc(currentStep)), totalSteps)
    : 0;
  if (isPlaying) {
    return { isPlaying: false, nextStep: clamped };
  }
  if (clamped >= totalSteps) {
    return { isPlaying: true, nextStep: 0 };
  }
  return { isPlaying: true, nextStep: clamped };
}

export const REPLAY_BAR_STORAGE_KEY = 'forex_chart_replay_bar_state';

export interface ReplayBarPosition {
  x: number;
  y: number;
}

export interface ReplayBarPersistedState {
  isOpen: boolean;
  position: ReplayBarPosition | null;
  speed: ReplaySpeed;
}

function getReplayStorage(): Storage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
    if (typeof globalThis !== 'undefined' && globalThis.localStorage) {
      return globalThis.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

export function getSavedReplayBarState(): ReplayBarPersistedState {
  const fallback: ReplayBarPersistedState = {
    isOpen: false,
    position: null,
    speed: DEFAULT_REPLAY_SPEED,
  };
  const storage = getReplayStorage();
  if (!storage) return fallback;

  try {
    const raw = storage.getItem(REPLAY_BAR_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return fallback;
    const record = parsed as Record<string, unknown>;

    const isOpen = record.isOpen === true;
    const speed = REPLAY_SPEED_OPTIONS.includes(record.speed as ReplaySpeed)
      ? (record.speed as ReplaySpeed)
      : DEFAULT_REPLAY_SPEED;

    let position: ReplayBarPosition | null = null;
    if (record.position && typeof record.position === 'object') {
      const pos = record.position as Record<string, unknown>;
      if (
        typeof pos.x === 'number' &&
        Number.isFinite(pos.x) &&
        typeof pos.y === 'number' &&
        Number.isFinite(pos.y)
      ) {
        position = { x: pos.x, y: pos.y };
      }
    }

    return { isOpen, position, speed };
  } catch {
    return fallback;
  }
}

export function saveReplayBarState(state: ReplayBarPersistedState): void {
  const storage = getReplayStorage();
  if (!storage) return;
  try {
    storage.setItem(REPLAY_BAR_STORAGE_KEY, JSON.stringify(state));
  } catch {}
}

export function clampReplayBarPosition(
  pos: ReplayBarPosition,
  barSize: { width: number; height: number },
  viewport: { width: number; height: number },
  margin: number = 8,
): ReplayBarPosition {
  const maxX = Math.max(margin, viewport.width - barSize.width - margin);
  const maxY = Math.max(margin, viewport.height - barSize.height - margin);
  const x = Math.min(Math.max(margin, Math.round(pos.x)), maxX);
  const y = Math.min(Math.max(margin, Math.round(pos.y)), maxY);
  return { x, y };
}
