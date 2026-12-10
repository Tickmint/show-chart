import pako from 'pako';
import {
  type ForexChartData,
  type Candle,
  type Drawing,
  type TimeframeData,
  type LineDirection,
  type PriceOption,
  type TimeframeConversion,
  type CandlePoiConfig,
  type CandleNewsItem,
  type CandleLabelConfig,
  type PoiDrawing,
  type PiboDrawing,
  type PiboLevelConfig,
  type PiboZone,
  type DrawingMutations,
  type DrawingPatch,
  type CandleMutationPatch,
  type StepTimeframePatch,
  type ChartReplayStep,
  type PositionDrawing,
  type PositionModification,
  type PositionOrderType,
  type PositionPartialClose,
  type PositionSide,
  type PositionStatus,
} from '../types/chart.js';
import { getTimeframeConversionRatio } from './timeframeService.js';

export function normalizeTimestamp(input: number | string | undefined): number {
  if (input === undefined || input === null) return 0;
  if (typeof input === 'number') {
    if (input > 1e11) {
      return Math.floor(input / 1000);
    }
    return Math.floor(input);
  }
  const parsed = Date.parse(input);
  if (!isNaN(parsed)) {
    return Math.floor(parsed / 1000);
  }
  const num = Number(input);
  return isNaN(num) ? 0 : num > 1e11 ? Math.floor(num / 1000) : Math.floor(num);
}

export function normalizeCandlePoi(raw: unknown): CandlePoiConfig | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;

  const topPriceRaw =
    r.topPrice ?? r.top ?? r.highPrice ?? r.high ?? r.priceTo ?? r.price2;
  const bottomPriceRaw =
    r.bottomPrice ?? r.bottom ?? r.lowPrice ?? r.low ?? r.priceFrom ?? r.price1;

  if (topPriceRaw === undefined && bottomPriceRaw === undefined) {
    return null;
  }

  const p1 = Number(topPriceRaw ?? bottomPriceRaw ?? 0);
  const p2 = Number(bottomPriceRaw ?? topPriceRaw ?? 0);
  const topPrice = Math.max(p1, p2);
  const bottomPrice = Math.min(p1, p2);

  const candleCount =
    typeof r.candleCount === 'number'
      ? r.candleCount
      : typeof r.targetCandleCount === 'number'
        ? r.targetCandleCount
        : typeof r.targetCandles === 'number'
          ? r.targetCandles
          : undefined;

  const isInfinite =
    typeof r.isInfinite === 'boolean'
      ? r.isInfinite
      : r.mode === 'infinite'
        ? true
        : r.mode === 'finite'
          ? false
          : candleCount === undefined;

  const mode =
    r.mode === 'finite' || r.mode === 'infinite'
      ? r.mode
      : isInfinite
        ? 'infinite'
        : 'finite';

  const text =
    typeof r.text === 'string' && r.text.trim() !== ''
      ? r.text.trim()
      : typeof r.label === 'string' && r.label.trim() !== ''
        ? r.label.trim()
        : typeof r.displayName === 'string' && r.displayName.trim() !== ''
          ? r.displayName.trim()
          : typeof r.description === 'string' && r.description.trim() !== ''
            ? r.description.trim()
            : undefined;

  const subType =
    r.subType === 'poi' ||
    r.type === 'poi' ||
    (typeof text === 'string' && text.toLowerCase().includes('poi'))
      ? 'poi'
      : 'keyLevel';

  const visible =
    r.visible !== undefined
      ? Boolean(r.visible)
      : r.show !== undefined
        ? Boolean(r.show)
        : true;

  return {
    topPrice,
    bottomPrice,
    candleCount,
    targetCandleCount: candleCount,
    isInfinite,
    mode,
    text: text || (subType === 'poi' ? 'N - POI' : 'D - KL'),
    label: text || (subType === 'poi' ? 'N - POI' : 'D - KL'),
    color: typeof r.color === 'string' ? r.color : undefined,
    fillColor: typeof r.fillColor === 'string' ? r.fillColor : undefined,
    borderColor: typeof r.borderColor === 'string' ? r.borderColor : undefined,
    borderWidth: typeof r.borderWidth === 'number' ? r.borderWidth : undefined,
    borderStyle: r.borderStyle === 'dashed' ? 'dashed' : 'solid',
    textColor: typeof r.textColor === 'string' ? r.textColor : undefined,
    subType,
    displayName: typeof r.displayName === 'string' ? r.displayName : undefined,
    visible,
  };
}

export const normalizeCandleKeyLevel = normalizeCandlePoi;

export function normalizeCandles(
  rawCandles: unknown[],
  defaultTimeframe?: string,
): Candle[] {
  if (!Array.isArray(rawCandles)) return [];

  const candles: Candle[] = (rawCandles as Array<Record<string, unknown>>)
    .map((c) => {
      const time = normalizeTimestamp(
        (c.time ?? c.date ?? c.timestamp ?? c.t) as number | string | undefined,
      );
      const open = Number(c.open ?? c.o ?? 0);
      const high = Number(c.high ?? c.h ?? open);
      const low = Number(c.low ?? c.l ?? open);
      const close = Number(c.close ?? c.c ?? open);

      const candleTf =
        typeof c.timeframe === 'string' && c.timeframe.trim() !== ''
          ? c.timeframe.trim()
          : typeof c.sourceTimeframe === 'string' &&
              c.sourceTimeframe.trim() !== ''
            ? c.sourceTimeframe.trim()
            : defaultTimeframe;

      let pois: CandlePoiConfig[] | undefined;
      const rawPoiList =
        c.pois ??
        c.poi_blocks ??
        c.poiBlocks ??
        c.keyLevels ??
        c.key_levels ??
        (c.poi ? [c.poi] : undefined) ??
        (c.poiBlock ? [c.poiBlock] : undefined) ??
        (c.keyLevel ? [c.keyLevel] : undefined) ??
        (c.key_level ? [c.key_level] : undefined);
      if (Array.isArray(rawPoiList)) {
        pois = rawPoiList
          .map((k) => normalizeCandlePoi(k))
          .filter(Boolean) as CandlePoiConfig[];
      }

      const candleObj: Candle = {
        time,
        open,
        high,
        low,
        close,
        timeframe: candleTf,
        sourceTimeframe: candleTf,
      };
      if (pois && pois.length > 0) {
        candleObj.pois = pois;
        candleObj.poi = pois[0];
        candleObj.keyLevels = pois;
        candleObj.keyLevel = pois[0];
      }

      let news: CandleNewsItem[] | undefined;
      const rawNewsList =
        c.news ??
        c.newsList ??
        c.news_items ??
        c.events ??
        (c.event ? [c.event] : undefined);
      if (Array.isArray(rawNewsList)) {
        news = rawNewsList
          .map((n) => {
            if (!n) return null;
            if (typeof n === 'string') {
              return { title: n.trim() };
            }
            if (typeof n === 'object') {
              const nObj = n as Record<string, unknown>;
              const title = String(
                nObj.title ?? nObj.headline ?? nObj.name ?? nObj.text ?? 'News',
              ).trim();
              if (!title) return null;
              return {
                id: typeof nObj.id === 'string' ? nObj.id : undefined,
                title,
                description:
                  typeof nObj.description === 'string'
                    ? nObj.description.trim()
                    : typeof nObj.details === 'string'
                      ? nObj.details.trim()
                      : undefined,
                time:
                  nObj.time !== undefined
                    ? normalizeTimestamp(nObj.time as number | string)
                    : undefined,
                impact:
                  typeof nObj.impact === 'string'
                    ? (nObj.impact.toLowerCase() as CandleNewsItem['impact'])
                    : undefined,
                source:
                  typeof nObj.source === 'string'
                    ? nObj.source.trim()
                    : undefined,
              };
            }
            return null;
          })
          .filter(Boolean) as CandleNewsItem[];
      } else if (typeof rawNewsList === 'object' && rawNewsList !== null) {
        const nObj = rawNewsList as Record<string, unknown>;
        const title = String(
          nObj.title ?? nObj.headline ?? nObj.name ?? nObj.text ?? 'News',
        ).trim();
        if (title) {
          news = [
            {
              id: typeof nObj.id === 'string' ? nObj.id : undefined,
              title,
              description:
                typeof nObj.description === 'string'
                  ? nObj.description.trim()
                  : undefined,
              time:
                nObj.time !== undefined
                  ? normalizeTimestamp(nObj.time as number | string)
                  : undefined,
              impact:
                typeof nObj.impact === 'string'
                  ? (nObj.impact.toLowerCase() as CandleNewsItem['impact'])
                  : undefined,
              source:
                typeof nObj.source === 'string'
                  ? nObj.source.trim()
                  : undefined,
            },
          ];
        }
      } else if (typeof rawNewsList === 'string' && rawNewsList.trim() !== '') {
        news = [{ title: rawNewsList.trim() }];
      }

      if (news && news.length > 0) {
        candleObj.news = news;
      }

      let labels: CandleLabelConfig[] | undefined;
      const rawLabelsList =
        c.labels ?? c.label ?? c.callouts ?? c.callout ?? c.tags ?? c.tag;
      if (Array.isArray(rawLabelsList)) {
        labels = rawLabelsList
          .map((l, lIdx) => {
            if (!l) return null;
            if (typeof l === 'string') {
              return {
                id: `label-${time}-${lIdx}`,
                text: l.trim(),
                visible: true,
                timeframe: candleTf,
                sourceTimeframe: candleTf,
              };
            }
            if (typeof l === 'object') {
              const lObj = l as Record<string, unknown>;
              const text = String(
                lObj.text ?? lObj.label ?? lObj.title ?? lObj.name ?? '',
              ).trim();
              if (!text) return null;
              const isVisible =
                typeof lObj.visible === 'boolean'
                  ? lObj.visible
                  : typeof lObj.show === 'boolean'
                    ? lObj.show
                    : true;
              const labelTf =
                typeof lObj.timeframe === 'string' &&
                lObj.timeframe.trim() !== ''
                  ? lObj.timeframe.trim()
                  : typeof lObj.sourceTimeframe === 'string' &&
                      lObj.sourceTimeframe.trim() !== ''
                    ? lObj.sourceTimeframe.trim()
                    : candleTf;
              return {
                id:
                  typeof lObj.id === 'string'
                    ? lObj.id
                    : `label-${time}-${lIdx}`,
                text,
                title:
                  typeof lObj.title === 'string'
                    ? lObj.title.trim()
                    : undefined,
                color:
                  typeof lObj.color === 'string'
                    ? lObj.color.trim()
                    : undefined,
                textColor:
                  typeof lObj.textColor === 'string'
                    ? lObj.textColor.trim()
                    : undefined,
                borderColor:
                  typeof lObj.borderColor === 'string'
                    ? lObj.borderColor.trim()
                    : undefined,
                visible: isVisible,
                pointPrice:
                  lObj.pointPrice === 'low' || lObj.pointPrice === 'high'
                    ? lObj.pointPrice
                    : typeof lObj.pointPrice === 'number'
                      ? lObj.pointPrice
                      : undefined,
                position:
                  lObj.position === 'above' || lObj.position === 'below'
                    ? lObj.position
                    : 'auto',
                fontSize:
                  typeof lObj.fontSize === 'number' ? lObj.fontSize : undefined,
                element:
                  typeof lObj.element === 'string'
                    ? lObj.element.trim()
                    : undefined,
                group:
                  typeof lObj.group === 'string'
                    ? lObj.group.trim()
                    : undefined,
                timeframe: labelTf,
                sourceTimeframe: labelTf,
              };
            }
            return null;
          })
          .filter(Boolean) as CandleLabelConfig[];
      } else if (typeof rawLabelsList === 'object' && rawLabelsList !== null) {
        const lObj = rawLabelsList as Record<string, unknown>;
        const text = String(
          lObj.text ?? lObj.label ?? lObj.title ?? lObj.name ?? '',
        ).trim();
        if (text) {
          const isVisible =
            typeof lObj.visible === 'boolean'
              ? lObj.visible
              : typeof lObj.show === 'boolean'
                ? lObj.show
                : true;
          const labelTf =
            typeof lObj.timeframe === 'string' && lObj.timeframe.trim() !== ''
              ? lObj.timeframe.trim()
              : typeof lObj.sourceTimeframe === 'string' &&
                  lObj.sourceTimeframe.trim() !== ''
                ? lObj.sourceTimeframe.trim()
                : candleTf;
          labels = [
            {
              id: typeof lObj.id === 'string' ? lObj.id : `label-${time}-0`,
              text,
              title:
                typeof lObj.title === 'string' ? lObj.title.trim() : undefined,
              color:
                typeof lObj.color === 'string' ? lObj.color.trim() : undefined,
              textColor:
                typeof lObj.textColor === 'string'
                  ? lObj.textColor.trim()
                  : undefined,
              borderColor:
                typeof lObj.borderColor === 'string'
                  ? lObj.borderColor.trim()
                  : undefined,
              visible: isVisible,
              pointPrice:
                lObj.pointPrice === 'low' || lObj.pointPrice === 'high'
                  ? lObj.pointPrice
                  : typeof lObj.pointPrice === 'number'
                    ? lObj.pointPrice
                    : undefined,
              position:
                lObj.position === 'above' || lObj.position === 'below'
                  ? lObj.position
                  : 'auto',
              fontSize:
                typeof lObj.fontSize === 'number' ? lObj.fontSize : undefined,
              element:
                typeof lObj.element === 'string'
                  ? lObj.element.trim()
                  : undefined,
              group:
                typeof lObj.group === 'string' ? lObj.group.trim() : undefined,
              timeframe: labelTf,
              sourceTimeframe: labelTf,
            },
          ];
        }
      } else if (
        typeof rawLabelsList === 'string' &&
        rawLabelsList.trim() !== ''
      ) {
        labels = [
          {
            id: `label-${time}-0`,
            text: rawLabelsList.trim(),
            visible: true,
            timeframe: candleTf,
            sourceTimeframe: candleTf,
          },
        ];
      }

      if (labels && labels.length > 0) {
        candleObj.labels = labels;
        candleObj.label = labels[0];
      }

      return candleObj;
    })
    .filter((c) => c.time > 0 && !isNaN(c.open) && !isNaN(c.close));

  candles.sort((a, b) => a.time - b.time);

  const uniqueCandles: Candle[] = [];
  for (let i = 0; i < candles.length; i++) {
    const curr = candles[i];
    const prev = candles[i - 1];
    if (curr && (i === 0 || !prev || curr.time !== prev.time)) {
      uniqueCandles.push(curr);
    }
  }

  return uniqueCandles;
}

export function normalizeLineDirection(
  val: unknown,
  fromPrice?: unknown,
  _toPrice?: unknown,
): LineDirection {
  if (typeof val === 'string') {
    const s = val.trim().toLowerCase();
    if (s === 'down' || s === 'giam' || s === 'bearish' || s === 'fall')
      return 'down';
    if (s === 'up' || s === 'tang' || s === 'bullish' || s === 'rise')
      return 'up';
  }

  if (typeof fromPrice === 'string' && fromPrice.toLowerCase() === 'high') {
    return 'down';
  }
  return 'up';
}

export function normalizeDrawings(
  rawDrawings: unknown[],
  sourceTimeframe?: string,
  defaultGroup?: string,
): Drawing[] {
  if (!Array.isArray(rawDrawings)) return [];

  return (rawDrawings as Array<Record<string, unknown>>).map((d, index) => {
    const rawType =
      typeof d.type === 'string' ? d.type.toLowerCase().trim() : '';

    const isPosition =
      rawType === 'position' ||
      rawType === 'long' ||
      rawType === 'short' ||
      rawType === 'trade' ||
      rawType === 'order' ||
      rawType === 'long_position' ||
      rawType === 'short_position' ||
      (d.entryPrice !== undefined &&
        (d.stopLoss !== undefined || d.takeProfit !== undefined));

    const isPibo =
      !isPosition &&
      (rawType === 'pibo' ||
        rawType === 'fibonacci' ||
        rawType === 'fib' ||
        rawType === 'pibonacci' ||
        Boolean(d.isPibo) ||
        Boolean(d.isFibonacci) ||
        Boolean(d.pibo));

    const isKeyLevel =
      !isPosition &&
      !isPibo &&
      (rawType === 'keylevel' ||
        rawType === 'key_level' ||
        rawType === 'key-level' ||
        rawType === 'poi' ||
        Boolean(d.isKeyLevel) ||
        Boolean(d.keyLevel));

    const isZoneOrBox =
      !isPosition &&
      !isPibo &&
      !isKeyLevel &&
      (rawType === 'box' ||
        rawType === 'zone' ||
        rawType === 'rectangle' ||
        rawType === 'range' ||
        d.topPrice !== undefined ||
        d.bottomPrice !== undefined);

    const stretch = d.stretch !== undefined ? Boolean(d.stretch) : true;
    const visible = d.visible !== undefined ? Boolean(d.visible) : true;

    const group =
      typeof d.group === 'string' && d.group.trim() !== ''
        ? d.group.trim()
        : typeof d.groupId === 'string' && d.groupId.trim() !== ''
          ? d.groupId.trim()
          : typeof d.groupName === 'string' && d.groupName.trim() !== ''
            ? d.groupName.trim()
            : defaultGroup;

    const displayName =
      typeof d.displayName === 'string' && d.displayName.trim() !== ''
        ? d.displayName.trim()
        : typeof d.title === 'string' && d.title.trim() !== ''
          ? d.title.trim()
          : typeof d.name === 'string' && d.name.trim() !== ''
            ? d.name.trim()
            : undefined;

    const elementName =
      displayName ||
      (typeof d.element === 'string' && d.element.trim() !== ''
        ? d.element.trim()
        : typeof d.elementId === 'string' && d.elementId.trim() !== ''
          ? d.elementId.trim()
          : group ||
            (sourceTimeframe ? `Timeframe ${sourceTimeframe}` : 'Common'));

    if (isPosition) {
      const id =
        typeof d.id === 'string'
          ? d.id
          : `pos-${sourceTimeframe || 'common'}-${index + 1}-${Math.random().toString(36).slice(2, 7)}`;

      const entryPrice = Number(d.entryPrice ?? d.entry ?? 0);
      const stopLoss = Number(d.stopLoss ?? d.sl ?? entryPrice);
      const takeProfit = Number(d.takeProfit ?? d.tp ?? entryPrice);

      const rawSide =
        typeof d.side === 'string'
          ? d.side.toLowerCase().trim()
          : typeof d.direction === 'string'
            ? d.direction.toLowerCase().trim()
            : '';

      const side: PositionSide =
        rawSide === 'short' ||
        rawSide === 'sell' ||
        rawSide === 'down' ||
        rawType === 'short' ||
        rawType === 'short_position'
          ? 'short'
          : rawSide === 'long' ||
              rawSide === 'buy' ||
              rawSide === 'up' ||
              rawType === 'long' ||
              rawType === 'long_position'
            ? 'long'
            : takeProfit < entryPrice
              ? 'short'
              : 'long';

      const fromTime =
        d.fromTime !== undefined
          ? normalizeTimestamp(d.fromTime as number | string)
          : d.startTime !== undefined
            ? normalizeTimestamp(d.startTime as number | string)
            : d.time !== undefined
              ? normalizeTimestamp(d.time as number | string)
              : undefined;

      const toTime =
        d.toTime !== undefined
          ? normalizeTimestamp(d.toTime as number | string)
          : d.endTime !== undefined
            ? normalizeTimestamp(d.endTime as number | string)
            : undefined;

      const candleCount =
        typeof d.candleCount === 'number'
          ? d.candleCount
          : typeof d.targetCandleCount === 'number'
            ? d.targetCandleCount
            : undefined;

      const isInfinite =
        typeof d.isInfinite === 'boolean'
          ? d.isInfinite
          : d.mode === 'infinite'
            ? true
            : d.mode === 'finite'
              ? false
              : toTime === undefined && candleCount === undefined;

      const mode =
        d.mode === 'finite' || d.mode === 'infinite'
          ? d.mode
          : isInfinite
            ? 'infinite'
            : 'finite';

      const rawOrderType =
        typeof d.orderType === 'string'
          ? d.orderType.toLowerCase().trim()
          : undefined;
      const orderType: PositionOrderType | undefined =
        rawOrderType === 'market' ||
        rawOrderType === 'limit' ||
        rawOrderType === 'stop'
          ? rawOrderType
          : undefined;

      const rawStatus =
        typeof d.status === 'string'
          ? d.status.toLowerCase().trim()
          : undefined;
      const status: PositionStatus | undefined =
        rawStatus === 'pending' ||
        rawStatus === 'open' ||
        rawStatus === 'tp' ||
        rawStatus === 'sl' ||
        rawStatus === 'missed' ||
        rawStatus === 'cancelled' ||
        rawStatus === 'closed'
          ? rawStatus
          : rawStatus === 'canceled'
            ? 'cancelled'
            : undefined;

      const rawCancelledTime = d.cancelledTime ?? d.canceledTime;
      const cancelledTime =
        rawCancelledTime !== undefined
          ? normalizeTimestamp(rawCancelledTime as number | string)
          : undefined;

      let modifications: PositionModification[] | undefined;
      if (Array.isArray(d.modifications) && d.modifications.length > 0) {
        const parsedMods: PositionModification[] = [];
        for (const rawMod of d.modifications) {
          if (!rawMod || typeof rawMod !== 'object') continue;
          const m = rawMod as Record<string, unknown>;
          const modTime =
            m.time !== undefined
              ? normalizeTimestamp(m.time as number | string)
              : undefined;
          if (modTime === undefined) continue;
          const rawModStatus =
            typeof m.status === 'string' ? m.status.toLowerCase().trim() : '';
          const modStatus: PositionStatus | undefined =
            rawModStatus === 'pending' ||
            rawModStatus === 'open' ||
            rawModStatus === 'tp' ||
            rawModStatus === 'sl' ||
            rawModStatus === 'missed' ||
            rawModStatus === 'cancelled' ||
            rawModStatus === 'closed'
              ? rawModStatus
              : rawModStatus === 'canceled'
                ? 'cancelled'
                : undefined;
          const rawModCancelledTime = m.cancelledTime ?? m.canceledTime;
          const modCancelledTime =
            rawModCancelledTime !== undefined
              ? normalizeTimestamp(rawModCancelledTime as number | string)
              : undefined;
          const rawModPartialPct =
            typeof m.partialClosePercent === 'number'
              ? m.partialClosePercent
              : typeof m.closePercent === 'number'
                ? m.closePercent
                : typeof m.cutPercent === 'number'
                  ? m.cutPercent
                  : undefined;
          const modPartialPct =
            rawModPartialPct !== undefined &&
            Number.isFinite(rawModPartialPct) &&
            rawModPartialPct > 0
              ? Math.min(100, rawModPartialPct)
              : undefined;
          const rawModPartialPrice =
            typeof m.partialClosePrice === 'number'
              ? m.partialClosePrice
              : typeof m.closePrice === 'number'
                ? m.closePrice
                : undefined;
          const modItem: PositionModification = {
            time: modTime,
            ...(typeof m.entryPrice === 'number'
              ? { entryPrice: m.entryPrice }
              : {}),
            ...(typeof m.stopLoss === 'number' ? { stopLoss: m.stopLoss } : {}),
            ...(typeof m.takeProfit === 'number'
              ? { takeProfit: m.takeProfit }
              : {}),
            ...(m.toTime !== undefined
              ? { toTime: normalizeTimestamp(m.toTime as number | string) }
              : {}),
            ...(modStatus ? { status: modStatus } : {}),
            ...(modCancelledTime !== undefined
              ? { cancelledTime: modCancelledTime }
              : {}),
            ...(modPartialPct !== undefined
              ? { partialClosePercent: modPartialPct }
              : {}),
            ...(rawModPartialPrice !== undefined
              ? { partialClosePrice: rawModPartialPrice }
              : {}),
            ...(typeof m.note === 'string' ? { note: m.note } : {}),
          };
          parsedMods.push(modItem);
        }
        if (parsedMods.length > 0) {
          modifications = parsedMods;
        }
      }

      let partialCloses: PositionPartialClose[] | undefined;
      if (Array.isArray(d.partialCloses) && d.partialCloses.length > 0) {
        const parsedPartials: PositionPartialClose[] = [];
        for (const rawPc of d.partialCloses) {
          if (!rawPc || typeof rawPc !== 'object') continue;
          const pc = rawPc as Record<string, unknown>;
          const pcTime =
            pc.time !== undefined
              ? normalizeTimestamp(pc.time as number | string)
              : undefined;
          const pcPct =
            typeof pc.percent === 'number'
              ? pc.percent
              : typeof pc.closePercent === 'number'
                ? pc.closePercent
                : undefined;
          if (
            pcTime === undefined ||
            pcPct === undefined ||
            !Number.isFinite(pcPct) ||
            pcPct <= 0
          ) {
            continue;
          }
          parsedPartials.push({
            time: pcTime,
            percent: Math.min(100, pcPct),
            ...(typeof pc.price === 'number' ? { price: pc.price } : {}),
            ...(typeof pc.note === 'string' ? { note: pc.note } : {}),
          });
        }
        if (parsedPartials.length > 0) {
          partialCloses = parsedPartials;
        }
      }

      const normalizedType: PositionDrawing['type'] =
        rawType === 'long' || rawType === 'short' || rawType === 'trade'
          ? rawType
          : 'position';

      const posItem: PositionDrawing = {
        id,
        type: normalizedType,
        side,
        orderType,
        entryPrice,
        stopLoss,
        takeProfit,
        mode,
        isInfinite,
        candleCount,
        targetCandleCount: candleCount,
        color:
          typeof d.color === 'string'
            ? d.color
            : side === 'long'
              ? '#22c55e'
              : '#ef4444',
        profitColor:
          typeof d.profitColor === 'string' ? d.profitColor : undefined,
        lossColor: typeof d.lossColor === 'string' ? d.lossColor : undefined,
        entryLineColor:
          typeof d.entryLineColor === 'string' ? d.entryLineColor : undefined,
        indicatorColor:
          typeof d.indicatorColor === 'string' ? d.indicatorColor : undefined,
        showIndicator:
          d.showIndicator !== undefined ? Boolean(d.showIndicator) : true,
        showLabels: d.showLabels !== undefined ? Boolean(d.showLabels) : true,
        status,
        filledTime:
          d.filledTime !== undefined
            ? normalizeTimestamp(d.filledTime as number | string)
            : undefined,
        closedTime:
          d.closedTime !== undefined
            ? normalizeTimestamp(d.closedTime as number | string)
            : undefined,
        ...(cancelledTime !== undefined ? { cancelledTime } : {}),
        exitPrice: typeof d.exitPrice === 'number' ? d.exitPrice : undefined,
        ...(typeof d.initialEntryPrice === 'number'
          ? { initialEntryPrice: d.initialEntryPrice }
          : {}),
        ...(typeof d.initialStopLoss === 'number'
          ? { initialStopLoss: d.initialStopLoss }
          : {}),
        ...(typeof d.initialTakeProfit === 'number'
          ? { initialTakeProfit: d.initialTakeProfit }
          : {}),
        ...(modifications ? { modifications } : {}),
        ...(partialCloses ? { partialCloses } : {}),
        label:
          typeof d.label === 'string'
            ? d.label
            : typeof d.text === 'string'
              ? d.text
              : undefined,
        element: elementName,
        group,
        displayName,
        fromTime,
        toTime,
        fromCandleIndex:
          typeof d.fromCandleIndex === 'number' ? d.fromCandleIndex : undefined,
        toCandleIndex:
          typeof d.toCandleIndex === 'number' ? d.toCandleIndex : undefined,
        stretch,
        visible,
        description:
          typeof d.description === 'string' ? d.description : undefined,
        sourceTimeframe:
          typeof d.sourceTimeframe === 'string' &&
          d.sourceTimeframe.trim() !== ''
            ? d.sourceTimeframe.trim()
            : typeof d.timeframe === 'string' && d.timeframe.trim() !== ''
              ? d.timeframe.trim()
              : sourceTimeframe,
      };
      return posItem;
    }

    if (isPibo) {
      const id =
        typeof d.id === 'string'
          ? d.id
          : `pibo-${sourceTimeframe || 'common'}-${index + 1}-${Math.random().toString(36).slice(2, 7)}`;

      const fromTime =
        d.fromTime !== undefined
          ? normalizeTimestamp(d.fromTime as number | string)
          : d.startTime !== undefined
            ? normalizeTimestamp(d.startTime as number | string)
            : d.time1 !== undefined
              ? normalizeTimestamp(d.time1 as number | string)
              : undefined;

      const toTime =
        d.toTime !== undefined
          ? normalizeTimestamp(d.toTime as number | string)
          : d.endTime !== undefined
            ? normalizeTimestamp(d.endTime as number | string)
            : d.time2 !== undefined
              ? normalizeTimestamp(d.time2 as number | string)
              : undefined;

      const fromCandleIndex =
        typeof d.fromCandleIndex === 'number'
          ? d.fromCandleIndex
          : typeof d.startCandleIndex === 'number'
            ? d.startCandleIndex
            : undefined;

      const toCandleIndex =
        typeof d.toCandleIndex === 'number'
          ? d.toCandleIndex
          : typeof d.endCandleIndex === 'number'
            ? d.endCandleIndex
            : undefined;

      const normalizePriceOpt = (val: unknown): PriceOption | undefined => {
        if (typeof val === 'number') return val;
        if (typeof val === 'string') {
          const lower = val.trim().toLowerCase();
          if (
            lower === 'high' ||
            lower === 'low' ||
            lower === 'open' ||
            lower === 'close'
          ) {
            return lower;
          }
          const num = Number(val);
          if (!isNaN(num)) return num;
        }
        return undefined;
      };

      const fromPrice = normalizePriceOpt(
        d.fromPrice ?? d.startPrice ?? d.price1 ?? d.priceFrom,
      );
      const toPrice = normalizePriceOpt(
        d.toPrice ?? d.endPrice ?? d.price2 ?? d.priceTo,
      );

      const startLevel =
        typeof d.startLevel === 'number'
          ? d.startLevel
          : typeof d.start_level === 'number'
            ? d.start_level
            : typeof d.minLevel === 'number'
              ? d.minLevel
              : undefined;

      const endLevel =
        typeof d.endLevel === 'number'
          ? d.endLevel
          : typeof d.end_level === 'number'
            ? d.end_level
            : typeof d.maxLevel === 'number'
              ? d.maxLevel
              : undefined;

      let levels: (number | PiboLevelConfig)[] | undefined;
      if (Array.isArray(d.levels)) {
        levels = d.levels.map((lvl) => {
          if (typeof lvl === 'number') return lvl;
          if (lvl && typeof lvl === 'object') {
            const lObj = lvl as Record<string, unknown>;
            return {
              level: Number(lObj.level ?? 0),
              color: typeof lObj.color === 'string' ? lObj.color : undefined,
              lineStyle:
                lObj.lineStyle === 'dashed' || lObj.lineStyle === 'dotted'
                  ? lObj.lineStyle
                  : 'solid',
              lineWidth:
                typeof lObj.lineWidth === 'number' ? lObj.lineWidth : undefined,
              label: typeof lObj.label === 'string' ? lObj.label : undefined,
            };
          }
          return 0;
        });
      }

      let zones: PiboZone[] | undefined;
      const zoneColor =
        typeof d.zoneColor === 'string' && d.zoneColor.trim() !== ''
          ? d.zoneColor.trim()
          : typeof d.highlightColor === 'string' &&
              d.highlightColor.trim() !== ''
            ? d.highlightColor.trim()
            : typeof d.fillColor === 'string' && d.fillColor.trim() !== ''
              ? d.fillColor.trim()
              : undefined;

      const lineColor =
        typeof d.lineColor === 'string' && d.lineColor.trim() !== ''
          ? d.lineColor.trim()
          : typeof d.barColor === 'string' && d.barColor.trim() !== ''
            ? d.barColor.trim()
            : typeof d.color === 'string' && d.color.trim() !== ''
              ? d.color.trim()
              : '#3b82f6';

      const rawZones = d.zones ?? d.coloredZones ?? d.highlightZones ?? d.bands;
      if (Array.isArray(rawZones)) {
        zones = rawZones
          .map((z) => {
            if (!z || typeof z !== 'object') return null;
            const zObj = z as Record<string, unknown>;
            const fromL = Number(
              zObj.fromLevel ??
                zObj.from ??
                zObj.start ??
                zObj.level1 ??
                zObj.from_level ??
                0,
            );
            const toL = Number(
              zObj.toLevel ??
                zObj.to ??
                zObj.end ??
                zObj.level2 ??
                zObj.to_level ??
                1,
            );
            const color =
              typeof zObj.color === 'string' && zObj.color.trim() !== ''
                ? zObj.color.trim()
                : typeof zObj.fillColor === 'string' &&
                    zObj.fillColor.trim() !== ''
                  ? zObj.fillColor.trim()
                  : typeof zObj.fill_color === 'string' &&
                      zObj.fill_color.trim() !== ''
                    ? zObj.fill_color.trim()
                    : zoneColor || '#ef4444';
            const opacity =
              typeof zObj.opacity === 'number' ? zObj.opacity : undefined;
            const label =
              typeof zObj.label === 'string' ? zObj.label.trim() : undefined;
            const showLabel = Boolean(zObj.showLabel);
            return {
              fromLevel: fromL,
              toLevel: toL,
              color,
              fillColor:
                typeof zObj.fillColor === 'string' ? zObj.fillColor : undefined,
              opacity,
              label,
              showLabel,
            };
          })
          .filter(Boolean) as PiboZone[];
      } else if (zoneColor) {
        zones = [
          {
            fromLevel:
              typeof d.zoneFromLevel === 'number'
                ? d.zoneFromLevel
                : typeof d.zoneStart === 'number'
                  ? d.zoneStart
                  : 0.618,
            toLevel:
              typeof d.zoneToLevel === 'number'
                ? d.zoneToLevel
                : typeof d.zoneEnd === 'number'
                  ? d.zoneEnd
                  : 0.8,
            color: zoneColor,
            showLabel: false,
          },
        ];
      }

      const exactTimeframeOnly =
        d.exactTimeframeOnly !== undefined
          ? Boolean(d.exactTimeframeOnly)
          : true;

      const piboItem: PiboDrawing = {
        id,
        type: rawType === 'fibonacci' ? 'fibonacci' : 'pibo',
        color: lineColor,
        lineColor,
        barColor: lineColor,
        zoneColor: zoneColor || (zones && zones[0]?.color) || '#ef4444',
        element: group || elementName,
        group: group || elementName,
        displayName,
        fromTime,
        toTime,
        fromCandleIndex,
        toCandleIndex,
        fromPrice,
        toPrice,
        startLevel,
        endLevel,
        levels,
        zones,
        showTrendLine:
          d.showTrendLine !== undefined ? Boolean(d.showTrendLine) : true,
        trendLineColor:
          typeof d.trendLineColor === 'string' ? d.trendLineColor : undefined,
        trendLineStyle: d.trendLineStyle === 'solid' ? 'solid' : 'dashed',
        lineWidth: typeof d.lineWidth === 'number' ? d.lineWidth : 1,
        extendRight: Boolean(d.extendRight),
        extendLeft: Boolean(d.extendLeft),
        showLabels: d.showLabels !== undefined ? Boolean(d.showLabels) : true,
        labelPosition:
          d.labelPosition === 'left' || d.labelPosition === 'center'
            ? d.labelPosition
            : 'right',
        exactTimeframeOnly,
        stretch: false,
        visible: d.visible !== undefined ? Boolean(d.visible) : false,
        description:
          typeof d.description === 'string' ? d.description : undefined,
        sourceTimeframe,
      };

      return piboItem;
    }

    if (isKeyLevel) {
      const id =
        typeof d.id === 'string'
          ? d.id
          : `poi-${sourceTimeframe || 'common'}-${index + 1}-${Math.random().toString(36).slice(2, 7)}`;

      const description =
        typeof d.description === 'string' && d.description.trim() !== ''
          ? d.description.trim()
          : undefined;

      const color =
        typeof d.color === 'string' && d.color.trim() !== ''
          ? d.color.trim()
          : '#8a264c';

      const defaultBorder = '#eab308';

      const p1 = Number(
        d.topPrice ??
          d.top ??
          d.highPrice ??
          d.high ??
          d.priceTo ??
          d.price2 ??
          0,
      );
      const p2 = Number(
        d.bottomPrice ??
          d.bottom ??
          d.lowPrice ??
          d.low ??
          d.priceFrom ??
          d.price1 ??
          0,
      );
      const topPrice = Math.max(p1, p2);
      const bottomPrice = Math.min(p1, p2);

      const candleCount =
        typeof d.candleCount === 'number'
          ? d.candleCount
          : typeof d.targetCandleCount === 'number'
            ? d.targetCandleCount
            : typeof d.targetCandles === 'number'
              ? d.targetCandles
              : undefined;

      const isInfinite =
        typeof d.isInfinite === 'boolean'
          ? d.isInfinite
          : d.mode === 'infinite'
            ? true
            : d.mode === 'finite'
              ? false
              : candleCount === undefined;

      const text =
        typeof d.text === 'string' && d.text.trim() !== ''
          ? d.text.trim()
          : description ||
            (typeof d.displayName === 'string' && d.displayName.trim() !== ''
              ? d.displayName.trim()
              : typeof d.label === 'string' && d.label.trim() !== ''
                ? d.label.trim()
                : '');

      const poiType: 'poi' | 'keyLevel' =
        rawType === 'keylevel' ||
        rawType === 'key_level' ||
        rawType === 'key-level'
          ? 'keyLevel'
          : 'poi';
      const showCenterLine = d.showCenterLine === true;
      const centerLineStyle =
        d.centerLineStyle === 'solid' || d.centerLineStyle === 'dashed'
          ? d.centerLineStyle
          : d.centerLineStyle === 'none'
            ? 'none'
            : showCenterLine
              ? 'dashed'
              : 'none';

      const klItem: PoiDrawing = {
        id,
        type: poiType,
        color,
        fillColor: typeof d.fillColor === 'string' ? d.fillColor : undefined,
        showBorder: d.showBorder === true,
        borderColor:
          typeof d.borderColor === 'string' ? d.borderColor : defaultBorder,
        borderWidth: typeof d.borderWidth === 'number' ? d.borderWidth : 1,
        borderStyle: d.borderStyle === 'dashed' ? 'dashed' : 'solid',
        showCenterLine,
        centerLineStyle,
        centerLineColor:
          typeof d.centerLineColor === 'string'
            ? d.centerLineColor
            : typeof d.borderColor === 'string'
              ? d.borderColor
              : defaultBorder,
        centerLineWidth:
          typeof d.centerLineWidth === 'number' ? d.centerLineWidth : 1,
        element: group || elementName || description || text,
        group: group || elementName || description || text,
        displayName: displayName || description || text,
        fromTime:
          d.fromTime !== undefined
            ? normalizeTimestamp(d.fromTime as number | string)
            : undefined,
        fromCandleIndex:
          typeof d.fromCandleIndex === 'number' ? d.fromCandleIndex : undefined,
        topPrice,
        bottomPrice,
        candleCount,
        targetCandleCount: candleCount,
        isInfinite,
        mode:
          d.mode === 'finite' || d.mode === 'infinite'
            ? d.mode
            : isInfinite
              ? 'infinite'
              : 'finite',
        text,
        label: text,
        showText: d.showText !== false && d.showLabel !== false,
        textColor: typeof d.textColor === 'string' ? d.textColor : '#fef08a',
        textFontSize: typeof d.textFontSize === 'number' ? d.textFontSize : 11,
        textPosition:
          d.textPosition === 'left' || d.textPosition === 'center'
            ? d.textPosition
            : 'right',
        subType: typeof d.subType === 'string' ? d.subType : undefined,
        stretch,
        visible,
        description,
        sourceTimeframe,
      };
      return klItem;
    }

    if (isZoneOrBox) {
      const id =
        typeof d.id === 'string'
          ? d.id
          : `zone-${sourceTimeframe || 'common'}-${index + 1}-${Math.random().toString(36).slice(2, 7)}`;
      const color = typeof d.color === 'string' ? d.color : '#0ea5e9';
      const borderStyle = d.borderStyle === 'dashed' ? 'dashed' : 'solid';

      return {
        id,
        type: rawType === 'box' ? 'box' : 'zone',
        color,
        fillColor: typeof d.fillColor === 'string' ? d.fillColor : undefined,
        borderColor:
          typeof d.borderColor === 'string' ? d.borderColor : undefined,
        borderWidth: typeof d.borderWidth === 'number' ? d.borderWidth : 1.5,
        borderStyle,
        element: group || elementName,
        group: group || elementName,
        displayName,
        fromTime:
          d.fromTime !== undefined
            ? normalizeTimestamp(d.fromTime as number | string)
            : undefined,
        toTime:
          d.toTime !== undefined
            ? normalizeTimestamp(d.toTime as number | string)
            : undefined,
        fromCandleIndex:
          typeof d.fromCandleIndex === 'number' ? d.fromCandleIndex : undefined,
        toCandleIndex:
          typeof d.toCandleIndex === 'number' ? d.toCandleIndex : undefined,
        topPrice: typeof d.topPrice === 'number' ? d.topPrice : undefined,
        bottomPrice:
          typeof d.bottomPrice === 'number' ? d.bottomPrice : undefined,
        paddingRatio:
          typeof d.paddingRatio === 'number' ? d.paddingRatio : undefined,
        paddingPrice:
          typeof d.paddingPrice === 'number' ? d.paddingPrice : undefined,
        label: typeof d.label === 'string' ? d.label.trim() : undefined,
        showLabel: d.showLabel !== undefined ? Boolean(d.showLabel) : true,
        labelColor: typeof d.labelColor === 'string' ? d.labelColor : undefined,
        labelFontSize:
          typeof d.labelFontSize === 'number' ? d.labelFontSize : undefined,
        stretch,
        visible,
        description:
          typeof d.description === 'string' ? d.description : undefined,
        sourceTimeframe,
      };
    }

    const id =
      typeof d.id === 'string'
        ? d.id
        : `line-${sourceTimeframe || 'common'}-${index + 1}-${Math.random().toString(36).slice(2, 7)}`;
    const direction = normalizeLineDirection(
      d.direction,
      d.fromPrice ?? d.price1,
      d.toPrice ?? d.price2,
    );
    const color =
      typeof d.color === 'string'
        ? d.color
        : direction === 'up'
          ? '#10b981'
          : '#ef4444';

    const fromPrice: PriceOption = direction === 'up' ? 'low' : 'high';
    const toPrice: PriceOption = direction === 'up' ? 'high' : 'low';

    return {
      id,
      type: 'line',
      direction,
      color,
      element: group || elementName,
      group: group || elementName,
      displayName,
      fromTime:
        d.fromTime !== undefined
          ? normalizeTimestamp(d.fromTime as number | string)
          : undefined,
      toTime:
        d.toTime !== undefined
          ? normalizeTimestamp(d.toTime as number | string)
          : undefined,
      fromPrice,
      toPrice,
      fromCandleIndex:
        typeof d.fromCandleIndex === 'number' ? d.fromCandleIndex : undefined,
      toCandleIndex:
        typeof d.toCandleIndex === 'number' ? d.toCandleIndex : undefined,
      lineWidth: typeof d.lineWidth === 'number' ? d.lineWidth : 2,
      stretch,
      visible,
      description:
        typeof d.description === 'string' ? d.description : undefined,
      sourceTimeframe,
    };
  });
}

function extractDrawingsWithGroups(
  drawingsArray: unknown,
  groupsArray: unknown,
  sourceTimeframe?: string,
): Drawing[] {
  const result: Drawing[] = [];

  if (Array.isArray(drawingsArray)) {
    result.push(...normalizeDrawings(drawingsArray, sourceTimeframe));
  }

  if (Array.isArray(groupsArray)) {
    for (const g of groupsArray as Array<Record<string, unknown>>) {
      if (g && typeof g === 'object') {
        const groupName =
          typeof g.name === 'string' && g.name.trim() !== ''
            ? g.name.trim()
            : typeof g.id === 'string' && g.id.trim() !== ''
              ? g.id.trim()
              : undefined;
        const gDrawings =
          g.drawings ||
          g.lines ||
          g.zones ||
          g.boxes ||
          g.pibos ||
          g.fibonaccis;
        if (Array.isArray(gDrawings)) {
          result.push(
            ...normalizeDrawings(gDrawings, sourceTimeframe, groupName),
          );
        }
      }
    }
  }

  return result;
}

function extractCandlePois(
  candles: Candle[],
  timeframeKey?: string,
): PoiDrawing[] {
  const result: PoiDrawing[] = [];
  for (let ci = 0; ci < candles.length; ci++) {
    const c = candles[ci]!;
    const poiList = c.pois || c.keyLevels;
    if (poiList && Array.isArray(poiList)) {
      for (let ki = 0; ki < poiList.length; ki++) {
        const kl = poiList[ki]!;
        const color = kl.color || '#8a264c';
        const textVal =
          kl.text || kl.description || kl.displayName || kl.label || '';
        const descVal = kl.description || textVal;
        const elName = kl.displayName || descVal || textVal;

        result.push({
          id: `poi-${timeframeKey || 'c'}-${c.time}-${ki + 1}`,
          type: 'poi',
          color,
          fillColor: kl.fillColor,
          showBorder: kl.showBorder === true,
          borderColor: kl.borderColor || '#eab308',
          borderWidth: kl.borderWidth ?? 1,
          borderStyle: kl.borderStyle ?? 'solid',
          showCenterLine: kl.showCenterLine === true,
          centerLineStyle:
            kl.centerLineStyle === 'solid' || kl.centerLineStyle === 'dashed'
              ? kl.centerLineStyle
              : kl.centerLineStyle === 'none'
                ? 'none'
                : kl.showCenterLine === true
                  ? 'dashed'
                  : 'none',
          centerLineColor: kl.centerLineColor || kl.borderColor || '#eab308',
          centerLineWidth: 1,
          element: elName,
          group: elName,
          displayName: elName,
          description: descVal,
          fromTime: c.time,
          topPrice: kl.topPrice,
          bottomPrice: kl.bottomPrice,
          candleCount: kl.candleCount,
          targetCandleCount: kl.candleCount,
          isInfinite: kl.isInfinite ?? kl.candleCount === undefined,
          mode: kl.mode,
          text: textVal,
          label: textVal,
          showText: true,
          textColor: kl.textColor || '#fef08a',
          textFontSize: 11,
          textPosition: 'right',
          subType: kl.subType,
          sourceTimeframe: timeframeKey,
          visible: kl.visible !== false,
          stretch: true,
        });
      }
    }
  }
  return result;
}

export function decodeCandlesDelta(
  raw: unknown,
): Record<string, unknown>[] | null {
  if (!raw || typeof raw !== 'object') return null;
  const payload = raw as {
    s?: unknown;
    t?: unknown;
    o?: unknown;
    h?: unknown;
    l?: unknown;
    c?: unknown;
    e?: unknown;
  };
  if (
    typeof payload.s !== 'number' ||
    payload.s <= 0 ||
    !Array.isArray(payload.t) ||
    !Array.isArray(payload.o) ||
    !Array.isArray(payload.h) ||
    !Array.isArray(payload.l) ||
    !Array.isArray(payload.c)
  ) {
    return null;
  }

  const s = payload.s;
  const decimals = Math.max(0, Math.round(Math.log10(s)));
  const len = payload.t.length;
  const candles: Record<string, unknown>[] = [];
  const extras =
    payload.e && typeof payload.e === 'object'
      ? (payload.e as Record<string, Record<string, unknown>>)
      : undefined;

  let prevTime = 0;
  let prevCloseInt = 0;

  for (let i = 0; i < len; i++) {
    const timeVal = prevTime + Number(payload.t[i] ?? 0);
    const openInt = prevCloseInt + Number(payload.o[i] ?? 0);
    const highInt = openInt + Number(payload.h[i] ?? 0);
    const lowInt = openInt - Number(payload.l[i] ?? 0);
    const closeInt = openInt + Number(payload.c[i] ?? 0);

    prevTime = timeVal;
    prevCloseInt = closeInt;

    const toPrice = (valInt: number) =>
      decimals > 0 ? Number((valInt / s).toFixed(decimals)) : valInt / s;

    const candle: Record<string, unknown> = {
      time: timeVal,
      open: toPrice(openInt),
      high: toPrice(highInt),
      low: toPrice(lowInt),
      close: toPrice(closeInt),
    };

    const itemExtras = extras?.[String(i)];
    if (itemExtras && typeof itemExtras === 'object') {
      Object.assign(candle, itemExtras);
    }

    candles.push(candle);
  }

  return candles;
}

export function standardizeChartData(raw: unknown): ForexChartData {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Invalid JSON structure: expected an object.');
  }

  const rawObj = raw as Record<string, unknown>;
  const symbol =
    typeof rawObj.symbol === 'string'
      ? rawObj.symbol
      : typeof rawObj.pair === 'string'
        ? rawObj.pair
        : 'EUR/USD';
  const title =
    typeof rawObj.title === 'string'
      ? rawObj.title
      : `${symbol} Multi-Timeframe Chart`;
  const description =
    typeof rawObj.description === 'string' ? rawObj.description : '';
  const commonDrawings = extractDrawingsWithGroups(
    rawObj.commonDrawings ||
      rawObj.commonPois ||
      rawObj.commonZones ||
      rawObj.commonBoxes ||
      rawObj.commonKeyLevels ||
      rawObj.commonPibos ||
      rawObj.commonFibonaccis ||
      rawObj.globalDrawings ||
      rawObj.drawings ||
      rawObj.pois ||
      rawObj.zones ||
      rawObj.boxes ||
      rawObj.keyLevels ||
      rawObj.pibos ||
      rawObj.fibonaccis,
    rawObj.commonElements ||
      rawObj.elements ||
      rawObj.commonGroups ||
      rawObj.groups,
  );

  const timeframes: { [tf: string]: TimeframeData } = {};
  let hasExplicitTimeframe = false;

  if (rawObj.timeframes && typeof rawObj.timeframes === 'object') {
    hasExplicitTimeframe = true;
    for (const [tfKey, tfVal] of Object.entries(
      rawObj.timeframes as Record<string, unknown>,
    )) {
      if (tfVal && typeof tfVal === 'object') {
        const tfObj = tfVal as Record<string, unknown>;
        const rawCandles = Array.isArray(tfObj.candles)
          ? tfObj.candles
          : decodeCandlesDelta(tfObj.candlesDelta);
        if (Array.isArray(rawCandles)) {
          const normCandles = normalizeCandles(rawCandles, tfKey);
          const rawDrawings = extractDrawingsWithGroups(
            tfObj.drawings ||
              tfObj.pois ||
              tfObj.lines ||
              tfObj.zones ||
              tfObj.boxes ||
              tfObj.keyLevels ||
              tfObj.key_levels ||
              tfObj.pibos ||
              tfObj.fibonaccis,
            tfObj.elements || tfObj.groups,
            tfKey,
          );
          const embeddedDrawings = extractCandlePois(normCandles, tfKey);
          const deduplicatedEmbedded = embeddedDrawings.filter((emb) => {
            return !rawDrawings.some((raw) => {
              if (raw.type !== 'poi' && raw.type !== 'keyLevel') return false;
              const rawPoi = raw as PoiDrawing;
              const sameTime =
                rawPoi.fromTime !== undefined &&
                rawPoi.fromTime === emb.fromTime;
              const samePrice =
                Math.abs(rawPoi.topPrice - emb.topPrice) < 0.0001 &&
                Math.abs(rawPoi.bottomPrice - emb.bottomPrice) < 0.0001;
              return sameTime && samePrice;
            });
          });

          timeframes[tfKey] = {
            candles: normCandles,
            drawings: [...rawDrawings, ...deduplicatedEmbedded],
          };
        }
      }
    }
  } else if (Array.isArray(rawObj.candles)) {
    hasExplicitTimeframe =
      typeof rawObj.defaultTimeframe === 'string' &&
      rawObj.defaultTimeframe.trim() !== '';
    const normCandles = normalizeCandles(rawObj.candles, 'D1');
    const rawDrawings = extractDrawingsWithGroups(
      rawObj.drawings ||
        rawObj.pois ||
        rawObj.zones ||
        rawObj.boxes ||
        rawObj.keyLevels ||
        rawObj.key_levels ||
        rawObj.pibos ||
        rawObj.fibonaccis,
      rawObj.elements || rawObj.groups,
      'D1',
    );
    const embeddedDrawings = extractCandlePois(normCandles, 'D1');
    const deduplicatedEmbedded = embeddedDrawings.filter((emb) => {
      return !rawDrawings.some((raw) => {
        if (raw.type !== 'poi' && raw.type !== 'keyLevel') return false;
        const rawPoi = raw as PoiDrawing;
        const sameTime =
          rawPoi.fromTime !== undefined && rawPoi.fromTime === emb.fromTime;
        const samePrice =
          Math.abs(rawPoi.topPrice - emb.topPrice) < 0.0001 &&
          Math.abs(rawPoi.bottomPrice - emb.bottomPrice) < 0.0001;
        return sameTime && samePrice;
      });
    });

    timeframes['D1'] = {
      candles: normCandles,
      drawings: [...rawDrawings, ...deduplicatedEmbedded],
    };
  }

  const tfKeys = Object.keys(timeframes);
  if (tfKeys.length === 0) {
    throw new Error('No valid candlestick data found in the file.');
  }

  const defaultTimeframe =
    typeof rawObj.defaultTimeframe === 'string' &&
    timeframes[rawObj.defaultTimeframe]
      ? rawObj.defaultTimeframe
      : tfKeys[0];

  let timeframeUnits: Record<string, number> | undefined = undefined;
  if (rawObj.timeframeUnits && typeof rawObj.timeframeUnits === 'object') {
    timeframeUnits = {};
    for (const [k, v] of Object.entries(
      rawObj.timeframeUnits as Record<string, unknown>,
    )) {
      if (typeof v === 'number' && v > 0) {
        timeframeUnits[k] = v;
      }
    }
  }

  let timeframeConversions: TimeframeConversion[] | undefined = undefined;
  if (Array.isArray(rawObj.timeframeConversions)) {
    timeframeConversions = (
      rawObj.timeframeConversions as Array<Record<string, unknown>>
    )
      .filter(
        (c) =>
          typeof c.from === 'string' &&
          typeof c.to === 'string' &&
          typeof c.ratio === 'number',
      )
      .map((c) => ({
        from: c.from as string,
        to: c.to as string,
        ratio: Number(c.ratio),
      }));
  } else if (timeframeUnits) {
    const tfs = Object.keys(timeframeUnits);
    const derivedConversions: TimeframeConversion[] = [];
    for (let i = 0; i < tfs.length; i++) {
      for (let j = 0; j < tfs.length; j++) {
        if (i !== j) {
          const from = tfs[i]!;
          const to = tfs[j]!;
          const ratio = getTimeframeConversionRatio(from, to, timeframeUnits);
          if (ratio !== null) {
            derivedConversions.push({ from, to, ratio });
          }
        }
      }
    }
    if (derivedConversions.length > 0) {
      timeframeConversions = derivedConversions;
    }
  }

  const highestTf = tfKeys[0] || 'D1';
  for (const d of commonDrawings) {
    if (!d.sourceTimeframe) {
      d.sourceTimeframe = highestTf;
    }
  }

  const group =
    typeof rawObj.group === 'string' && rawObj.group.trim() !== ''
      ? rawObj.group.trim()
      : typeof rawObj.category === 'string' && rawObj.category.trim() !== ''
        ? rawObj.category.trim()
        : undefined;

  const timezone =
    typeof rawObj.timezone === 'string' && rawObj.timezone.trim() !== ''
      ? rawObj.timezone.trim()
      : typeof rawObj.gmt === 'string' && rawObj.gmt.trim() !== ''
        ? rawObj.gmt.trim()
        : undefined;

  const info =
    rawObj.info !== null && typeof rawObj.info === 'object'
      ? (rawObj.info as
          Record<string, unknown> | Array<{ key: string; value: unknown }>)
      : undefined;

  const steps = normalizeReplaySteps(rawObj.steps, highestTf);

  return {
    symbol,
    title,
    group,
    category: group,
    description,
    timezone,
    gmt: timezone,
    info,
    timeframeUnits,
    timeframeConversions,
    commonDrawings,
    timeframes,
    defaultTimeframe,
    hasExplicitTimeframe,
    ...(steps ? { steps } : {}),
  };
}

function normalizeDrawingMutations(
  raw: unknown,
  sourceTimeframe?: string,
): DrawingMutations | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Record<string, unknown>;
  const mutations: DrawingMutations = {};

  if (Array.isArray(obj.add) && obj.add.length > 0) {
    mutations.add = extractDrawingsWithGroups(
      obj.add,
      undefined,
      sourceTimeframe,
    );
  }

  if (Array.isArray(obj.update) && obj.update.length > 0) {
    const updates: DrawingPatch[] = [];
    for (const item of obj.update) {
      if (!item || typeof item !== 'object') continue;
      const patchObj = { ...(item as Record<string, unknown>) };
      if (typeof patchObj.id !== 'string' || patchObj.id.trim() === '') {
        continue;
      }
      if (patchObj.fromTime !== undefined) {
        patchObj.fromTime = normalizeTimestamp(
          patchObj.fromTime as number | string,
        );
      }
      if (patchObj.toTime !== undefined) {
        patchObj.toTime = normalizeTimestamp(
          patchObj.toTime as number | string,
        );
      }
      if (patchObj.filledTime !== undefined) {
        patchObj.filledTime = normalizeTimestamp(
          patchObj.filledTime as number | string,
        );
      }
      if (patchObj.closedTime !== undefined) {
        patchObj.closedTime = normalizeTimestamp(
          patchObj.closedTime as number | string,
        );
      }
      if (
        patchObj.cancelledTime !== undefined ||
        patchObj.canceledTime !== undefined
      ) {
        patchObj.cancelledTime = normalizeTimestamp(
          (patchObj.cancelledTime ?? patchObj.canceledTime) as number | string,
        );
        delete patchObj.canceledTime;
      }
      if (patchObj.editedAt !== undefined) {
        patchObj.editedAt = normalizeTimestamp(
          patchObj.editedAt as number | string,
        );
      }
      if (
        typeof patchObj.status === 'string' &&
        patchObj.status.toLowerCase().trim() === 'canceled'
      ) {
        patchObj.status = 'cancelled';
      }
      updates.push(patchObj as DrawingPatch);
    }
    if (updates.length > 0) {
      mutations.update = updates;
    }
  }

  if (Array.isArray(obj.hide) && obj.hide.length > 0) {
    const hideIds = obj.hide.filter(
      (id): id is string => typeof id === 'string' && id.trim() !== '',
    );
    if (hideIds.length > 0) {
      mutations.hide = hideIds;
    }
  }

  if (Array.isArray(obj.remove) && obj.remove.length > 0) {
    const removeIds = obj.remove.filter(
      (id): id is string => typeof id === 'string' && id.trim() !== '',
    );
    if (removeIds.length > 0) {
      mutations.remove = removeIds;
    }
  }

  return Object.keys(mutations).length > 0 ? mutations : undefined;
}

function normalizeReplaySteps(
  rawSteps: unknown,
  highestTf: string,
): ChartReplayStep[] | undefined {
  if (!Array.isArray(rawSteps) || rawSteps.length === 0) return undefined;
  const steps: ChartReplayStep[] = [];

  for (const rawStep of rawSteps) {
    if (!rawStep || typeof rawStep !== 'object') continue;
    const sObj = rawStep as Record<string, unknown>;
    const step: ChartReplayStep = {};

    if (typeof sObj.id === 'string' && sObj.id.trim() !== '') {
      step.id = sObj.id.trim();
    }
    if (sObj.time !== undefined) {
      step.time = normalizeTimestamp(sObj.time as number | string);
    }
    if (typeof sObj.title === 'string' && sObj.title.trim() !== '') {
      step.title = sObj.title.trim();
    }
    if (
      typeof sObj.description === 'string' &&
      sObj.description.trim() !== ''
    ) {
      step.description = sObj.description.trim();
    }

    const commonDrawings = normalizeDrawingMutations(
      sObj.commonDrawings,
      highestTf,
    );
    if (commonDrawings) {
      step.commonDrawings = commonDrawings;
    }

    if (sObj.timeframes && typeof sObj.timeframes === 'object') {
      const tfPatches: Record<string, StepTimeframePatch> = {};
      for (const [tfKey, tfVal] of Object.entries(
        sObj.timeframes as Record<string, unknown>,
      )) {
        if (!tfVal || typeof tfVal !== 'object') continue;
        const tfObj = tfVal as Record<string, unknown>;
        const tfPatch: StepTimeframePatch = {};

        const rawCandles = Array.isArray(tfObj.candles)
          ? tfObj.candles
          : decodeCandlesDelta(tfObj.candlesDelta);
        if (Array.isArray(rawCandles) && rawCandles.length > 0) {
          tfPatch.candles = normalizeCandles(rawCandles, tfKey);
        }

        const drawings = normalizeDrawingMutations(tfObj.drawings, tfKey);
        if (drawings) {
          tfPatch.drawings = drawings;
        }

        if (
          Array.isArray(tfObj.candleUpdates) &&
          tfObj.candleUpdates.length > 0
        ) {
          const candleUpdates: CandleMutationPatch[] = [];
          for (const rawUpd of tfObj.candleUpdates) {
            if (!rawUpd || typeof rawUpd !== 'object') continue;
            const updObj = rawUpd as Record<string, unknown>;
            if (updObj.time === undefined) continue;
            const patch: CandleMutationPatch = {
              time: normalizeTimestamp(updObj.time as number | string),
            };
            if (
              (Array.isArray(updObj.addLabels) &&
                updObj.addLabels.length > 0) ||
              (Array.isArray(updObj.addNews) && updObj.addNews.length > 0)
            ) {
              const normalizedDummy = normalizeCandles(
                [
                  {
                    time: updObj.time,
                    open: 0,
                    high: 0,
                    low: 0,
                    close: 0,
                    ...(Array.isArray(updObj.addLabels)
                      ? { labels: updObj.addLabels }
                      : {}),
                    ...(Array.isArray(updObj.addNews)
                      ? { news: updObj.addNews }
                      : {}),
                  },
                ],
                tfKey,
              )[0];
              if (
                normalizedDummy?.labels &&
                normalizedDummy.labels.length > 0
              ) {
                patch.addLabels = normalizedDummy.labels;
              }
              if (normalizedDummy?.news && normalizedDummy.news.length > 0) {
                patch.addNews = normalizedDummy.news;
              }
            }
            if (Array.isArray(updObj.updateLabels)) {
              patch.updateLabels = updObj.updateLabels.filter(
                (
                  l,
                ): l is CandleMutationPatch['updateLabels'] extends
                  Array<infer U> | undefined
                  ? U
                  : never =>
                  Boolean(
                    l &&
                    typeof l === 'object' &&
                    typeof (l as Record<string, unknown>).id === 'string',
                  ),
              );
            }
            if (Array.isArray(updObj.hideLabels)) {
              patch.hideLabels = updObj.hideLabels.filter(
                (id): id is string => typeof id === 'string',
              );
            }
            if (Array.isArray(updObj.removeLabels)) {
              patch.removeLabels = updObj.removeLabels.filter(
                (id): id is string => typeof id === 'string',
              );
            }
            if (Array.isArray(updObj.updateNews)) {
              patch.updateNews = updObj.updateNews.filter(
                (
                  n,
                ): n is CandleMutationPatch['updateNews'] extends
                  Array<infer U> | undefined
                  ? U
                  : never =>
                  Boolean(
                    n &&
                    typeof n === 'object' &&
                    typeof (n as Record<string, unknown>).id === 'string',
                  ),
              );
            }
            if (Array.isArray(updObj.removeNews)) {
              patch.removeNews = updObj.removeNews.filter(
                (id): id is string => typeof id === 'string',
              );
            }
            candleUpdates.push(patch);
          }
          if (candleUpdates.length > 0) {
            tfPatch.candleUpdates = candleUpdates;
          }
        }

        if (Object.keys(tfPatch).length > 0) {
          tfPatches[tfKey] = tfPatch;
        }
      }
      if (Object.keys(tfPatches).length > 0) {
        step.timeframes = tfPatches;
      }
    }

    steps.push(step);
  }

  return steps.length > 0 ? steps : undefined;
}

export async function decompressGzip(
  buffer: ArrayBuffer | Uint8Array,
): Promise<string> {
  const uint8 = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);

  try {
    return pako.ungzip(uint8, { to: 'string' });
  } catch (pakoErr) {
    if (typeof DecompressionStream !== 'undefined') {
      try {
        const stream = new Response(
          new Blob([uint8.buffer as ArrayBuffer]),
        ).body?.pipeThrough(new DecompressionStream('gzip'));
        if (stream) {
          const decompressedBuffer = await new Response(stream).arrayBuffer();
          return new TextDecoder().decode(decompressedBuffer);
        }
      } catch {
        throw new Error(
          `Gzip decompression failed: ${(pakoErr as Error).message}`,
        );
      }
    }
    throw pakoErr;
  }
}

export async function parseChartFile(file: File): Promise<{
  data: ForexChartData;
  fileInfo: {
    name: string;
    size: number;
    isGzip: boolean;
    originalSize?: number;
  };
}> {
  const isGzip = file.name.endsWith('.gz') || file.name.endsWith('.gzip');
  let jsonString = '';
  let originalSize = file.size;

  if (isGzip) {
    const arrayBuffer = await file.arrayBuffer();
    jsonString = await decompressGzip(arrayBuffer);
    originalSize = new Blob([jsonString]).size;
  } else {
    jsonString = await file.text();
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonString);
  } catch (e) {
    throw new Error(`JSON Syntax Error: ${(e as Error).message}`);
  }

  return {
    data: standardizeChartData(parsed),
    fileInfo: {
      name: file.name,
      size: file.size,
      isGzip,
      originalSize,
    },
  };
}

export interface ChartCase {
  id: string;
  name: string;
  title?: string;
  caseName?: string;
  group?: string;
  filename: string;
  data: ForexChartData;
}

const IGNORED_DIRECTORIES = new Set([
  'node_modules',
  '.git',
  '.husky',
  '.zed',
  'dist',
  'build',
  '.next',
  '.cache',
  'coverage',
  'verify-script',
]);

export function isChartFileName(name: string): boolean {
  if (!name || typeof name !== 'string') return false;
  const lower = name.toLowerCase();
  return (
    lower.endsWith('.json.gz') ||
    lower.endsWith('.gz') ||
    lower.endsWith('.gzip') ||
    lower.endsWith('.json')
  );
}

export async function parseMultipleChartFiles(
  files: File[],
): Promise<ChartCase[]> {
  const chartFiles = files.filter((f) => isChartFileName(f.name));

  const parsedCases = await Promise.all(
    chartFiles.map(async (file) => {
      try {
        const { data, fileInfo } = await parseChartFile(file);
        const cleanName =
          data.symbol ||
          fileInfo.name.replace(/\.(json|gz|gzip|\.json\.gz)$/i, '');
        const rawData = data as unknown as Record<string, unknown>;
        const title =
          (typeof data.title === 'string' && data.title.trim()) ||
          (typeof rawData.scenario === 'string' &&
            String(rawData.scenario).trim()) ||
          undefined;
        const group =
          (typeof data.group === 'string' && data.group.trim()) ||
          (typeof data.category === 'string' && data.category.trim()) ||
          undefined;

        return {
          id: file.name,
          name: cleanName,
          title,
          caseName: title || cleanName,
          group,
          filename: file.name,
          data,
        } as ChartCase;
      } catch (e) {
        console.warn(`Failed to parse ${file.name}:`, e);
        return null;
      }
    }),
  );

  const results = parsedCases.filter(Boolean) as ChartCase[];
  results.sort((a, b) => a.name.localeCompare(b.name));
  return results;
}

interface WebkitFileSystemEntry {
  isFile: boolean;
  isDirectory: boolean;
  name: string;
}

interface WebkitFileEntry extends WebkitFileSystemEntry {
  file: (
    successCallback: (file: File) => void,
    errorCallback?: (error: unknown) => void,
  ) => void;
}

interface WebkitDirectoryReader {
  readEntries: (
    successCallback: (entries: WebkitFileSystemEntry[]) => void,
    errorCallback?: (error: unknown) => void,
  ) => void;
}

interface WebkitDirectoryEntry extends WebkitFileSystemEntry {
  createReader: () => WebkitDirectoryReader;
}

export async function getFilesFromDataTransfer(
  dataTransfer: DataTransfer,
): Promise<File[]> {
  const files: File[] = [];
  const items = dataTransfer.items;

  if (
    items &&
    items.length > 0 &&
    typeof (items[0] as unknown as { webkitGetAsEntry?: () => unknown })
      ?.webkitGetAsEntry === 'function'
  ) {
    const entries: WebkitFileSystemEntry[] = [];
    for (let i = 0; i < items.length; i++) {
      const entry = (
        items[i] as unknown as {
          webkitGetAsEntry: () => WebkitFileSystemEntry | null;
        }
      ).webkitGetAsEntry();
      if (entry) entries.push(entry);
    }

    const readEntry = async (entry: WebkitFileSystemEntry): Promise<void> => {
      if (entry.isFile) {
        if (isChartFileName(entry.name)) {
          await new Promise<void>((resolve) => {
            (entry as WebkitFileEntry).file(
              (f: File) => {
                files.push(f);
                resolve();
              },
              () => resolve(),
            );
          });
        }
      } else if (entry.isDirectory) {
        const dirName = entry.name.toLowerCase();
        if (dirName.startsWith('.') || IGNORED_DIRECTORIES.has(dirName)) {
          return;
        }
        const dirReader = (entry as WebkitDirectoryEntry).createReader();
        const subEntries = await new Promise<WebkitFileSystemEntry[]>(
          (resolve) => {
            dirReader.readEntries(
              (ents: WebkitFileSystemEntry[]) => resolve(ents),
              () => resolve([]),
            );
          },
        );
        for (const sub of subEntries) {
          await readEntry(sub);
        }
      }
    };

    for (const entry of entries) {
      await readEntry(entry);
    }

    if (files.length > 0) return files;
  }

  if (dataTransfer.files && dataTransfer.files.length > 0) {
    return Array.from(dataTransfer.files).filter((f) =>
      isChartFileName(f.name),
    );
  }
  return files;
}

export interface FileSystemHandleLike {
  kind: 'file' | 'directory';
  name: string;
}

export interface FileSystemFileHandleLike extends FileSystemHandleLike {
  kind: 'file';
  getFile: () => Promise<File>;
}

export interface FileSystemDirectoryHandleLike extends FileSystemHandleLike {
  kind: 'directory';
  values: () => AsyncIterable<FileSystemHandleLike>;
}

export async function getFilesFromDirectoryHandle(
  dirHandle: unknown,
  maxDepth: number = 4,
  currentDepth: number = 0,
): Promise<File[]> {
  const files: File[] = [];
  if (!dirHandle || typeof dirHandle !== 'object') return files;
  if (currentDepth > maxDepth) return files;

  const typedHandle = dirHandle as FileSystemDirectoryHandleLike;
  if (typeof typedHandle.values !== 'function') return files;

  const pendingSubDirs: FileSystemDirectoryHandleLike[] = [];

  for await (const entry of typedHandle.values()) {
    if (entry.kind === 'file') {
      if (isChartFileName(entry.name)) {
        try {
          const file = await (entry as FileSystemFileHandleLike).getFile();
          files.push(file);
        } catch {}
      }
    } else if (entry.kind === 'directory') {
      const dirName = entry.name.toLowerCase();
      if (!dirName.startsWith('.') && !IGNORED_DIRECTORIES.has(dirName)) {
        pendingSubDirs.push(entry as FileSystemDirectoryHandleLike);
      }
    }
  }

  if (pendingSubDirs.length > 0) {
    const subDirFiles = await Promise.all(
      pendingSubDirs.map((subDir) =>
        getFilesFromDirectoryHandle(subDir, maxDepth, currentDepth + 1),
      ),
    );
    for (const sub of subDirFiles) {
      files.push(...sub);
    }
  }

  return files;
}
