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
  type TimeframeData,
} from '../types/chart.js';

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

function normalizePatchedDrawing(
  existing: Drawing,
  patch: DrawingPatch,
): Drawing {
  const merged = { ...existing, ...patch } as Record<string, unknown>;
  const type = merged.type;

  if (type === 'poi' || type === 'keyLevel') {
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

  return merged as unknown as Drawing;
}

function applyDrawingMutationsToList(
  drawings: Drawing[],
  mutations: DrawingMutations,
  defaultSourceTimeframe?: string,
  fallbackList?: Drawing[],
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
        drawings[idx] = normalizePatchedDrawing(drawings[idx]!, patch);
      } else if (fallbackList) {
        const fbIdx = fallbackList.findIndex((d) => d.id === patch.id);
        if (fbIdx >= 0) {
          fallbackList[fbIdx] = normalizePatchedDrawing(
            fallbackList[fbIdx]!,
            patch,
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

function upsertCandles(candles: Candle[], incomingCandles: Candle[]): void {
  let needsSort = false;
  for (const incoming of incomingCandles) {
    const existingIdx = candles.findIndex((c) => c.time === incoming.time);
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
      candles.push(cloned);
    }
  }
  if (needsSort) {
    candles.sort((a, b) => a.time - b.time);
  }
}

function applyCandleUpdates(
  candles: Candle[],
  updates: CandleMutationPatch[],
): void {
  for (const patch of updates) {
    const targetTime = Number(patch.time);
    if (!Number.isFinite(targetTime)) continue;
    const idx = candles.findIndex((c) => c.time === targetTime);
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

  const commonDrawings = baseData.commonDrawings
    ? baseData.commonDrawings.map((d) => ({ ...d }))
    : [];

  const timeframes: Record<string, TimeframeData> = {};
  for (const [tfKey, tfVal] of Object.entries(baseData.timeframes || {})) {
    timeframes[tfKey] = {
      candles: tfVal.candles
        ? tfVal.candles.map((c) => ({
            ...c,
            ...(c.labels ? { labels: c.labels.map((l) => ({ ...l })) } : {}),
            ...(c.news ? { news: c.news.map((n) => ({ ...n })) } : {}),
          }))
        : [],
      drawings: tfVal.drawings ? tfVal.drawings.map((d) => ({ ...d })) : [],
    };
  }

  for (let i = 0; i < targetStep; i++) {
    const step = baseData.steps[i];
    if (!step) continue;

    if (step.commonDrawings) {
      applyDrawingMutationsToList(commonDrawings, step.commonDrawings);
    }

    if (step.timeframes) {
      for (const [tfKey, tfPatch] of Object.entries(step.timeframes)) {
        if (!tfPatch) continue;
        if (!timeframes[tfKey]) {
          timeframes[tfKey] = { candles: [], drawings: [] };
        }
        const tfData = timeframes[tfKey]!;
        if (!tfData.drawings) {
          tfData.drawings = [];
        }

        if (Array.isArray(tfPatch.candles) && tfPatch.candles.length > 0) {
          upsertCandles(tfData.candles, tfPatch.candles);
        }

        if (
          Array.isArray(tfPatch.candleUpdates) &&
          tfPatch.candleUpdates.length > 0
        ) {
          applyCandleUpdates(tfData.candles, tfPatch.candleUpdates);
        }

        if (tfPatch.drawings) {
          applyDrawingMutationsToList(
            tfData.drawings,
            tfPatch.drawings,
            tfKey,
            commonDrawings,
          );
        }
      }
    }
  }

  return {
    ...baseData,
    commonDrawings,
    timeframes,
  };
}
