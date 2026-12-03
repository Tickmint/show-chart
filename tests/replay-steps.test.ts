import { describe, it, expect } from 'vitest';
import { standardizeChartData } from '../src/utils/fileParser.js';
import {
  hasReplaySteps,
  getReplayStepCount,
  clampStepIndex,
  getStepMetadata,
  resolveChartDataAtStep,
} from '../src/utils/replayService.js';
import { resolvePoiBounds } from '../src/utils/timeframeService.js';
import {
  type ForexChartData,
  type PoiDrawing,
  type PiboDrawing,
} from '../src/types/chart.js';

function createBaseFixture(): ForexChartData {
  return standardizeChartData({
    symbol: 'EUR/USD',
    timeframeUnits: { M5: 300, M1: 60 },
    commonDrawings: [
      {
        id: 'common-box-1',
        type: 'zone',
        color: '#3b82f6',
        fromTime: 1000,
        toTime: 1600,
        topPrice: 1.1,
        bottomPrice: 1.09,
        visible: true,
      },
    ],
    timeframes: {
      M5: {
        candles: [
          { time: 1000, open: 1.08, high: 1.085, low: 1.078, close: 1.084 },
          { time: 1300, open: 1.084, high: 1.086, low: 1.083, close: 1.085 },
        ],
        drawings: [
          {
            id: 'poi-infi',
            type: 'poi',
            mode: 'infinite',
            isInfinite: true,
            color: '#8a264c',
            fromTime: 1000,
            topPrice: 1.085,
            bottomPrice: 1.083,
            text: 'M5 POI Infi',
            visible: true,
          },
          {
            id: 'pibo-ext',
            type: 'pibo',
            color: '#fb7185',
            fromTime: 1000,
            toTime: 1300,
            fromPrice: 1.078,
            toPrice: 1.086,
            extendRight: true,
            visible: true,
          },
        ],
      },
      M1: {
        candles: [
          { time: 1000, open: 1.08, high: 1.082, low: 1.079, close: 1.081 },
          { time: 1300, open: 1.084, high: 1.086, low: 1.083, close: 1.085 },
        ],
        drawings: [],
      },
    },
    steps: [
      {
        id: 'step-1',
        time: 1420,
        timeframes: {
          M5: {
            candles: [
              {
                time: 1300,
                open: 1.084,
                high: 1.089,
                low: 1.083,
                close: 1.088,
              },
            ],
            drawings: {
              add: [
                {
                  id: 'line-step-1',
                  type: 'line',
                  direction: 'up',
                  color: '#10b981',
                  fromTime: 1000,
                  toTime: 1300,
                  fromPrice: 'low',
                  toPrice: 'high',
                },
              ],
            },
            candleUpdates: [
              {
                time: 1300,
                addNews: [
                  {
                    id: 'news-1',
                    title: 'US CPI',
                    impact: 'high',
                  },
                ],
                addLabels: [
                  {
                    id: 'lbl-1',
                    text: 'BOS',
                    position: 'above',
                    pointPrice: 'high',
                  },
                ],
              },
            ],
          },
          M1: {
            candles: [
              {
                time: 1360,
                open: 1.085,
                high: 1.087,
                low: 1.084,
                close: 1.086,
              },
              {
                time: 1420,
                open: 1.086,
                high: 1.089,
                low: 1.085,
                close: 1.088,
              },
            ],
          },
        },
      },
      {
        id: 'step-2',
        time: 1600,
        title: 'POI Infinite -> Finite',
        description: 'M5 POI ends at 1600 and common box hides',
        commonDrawings: {
          hide: ['common-box-1'],
        },
        timeframes: {
          M5: {
            candles: [
              { time: 1600, open: 1.088, high: 1.091, low: 1.087, close: 1.09 },
            ],
            drawings: {
              update: [
                {
                  id: 'poi-infi',
                  mode: 'finite',
                  toTime: 1600,
                  text: 'POI Bounded',
                },
                {
                  id: 'pibo-ext',
                  extendRight: false,
                  toTime: 1600,
                },
              ],
            },
            candleUpdates: [
              {
                time: 1300,
                updateLabels: [{ id: 'lbl-1', text: 'BOS Confirmed' }],
                updateNews: [{ id: 'news-1', title: 'US CPI Revised' }],
              },
            ],
          },
        },
      },
      {
        id: 'step-3',
        time: 1900,
        title: 'Cleanup',
        timeframes: {
          M5: {
            drawings: {
              remove: ['line-step-1'],
            },
            candleUpdates: [
              {
                time: 1300,
                hideLabels: ['lbl-1'],
                removeNews: ['news-1'],
              },
            ],
          },
        },
      },
    ],
  });
}

describe('Step-based Chart Replay', () => {
  it('treats legacy static JSON without steps as non-replay and hides controls', () => {
    const staticData = standardizeChartData({
      symbol: 'GBP/USD',
      timeframes: {
        M5: {
          candles: [
            { time: 1000, open: 1.25, high: 1.255, low: 1.248, close: 1.253 },
          ],
          drawings: [],
        },
      },
    });

    expect(staticData.steps).toBeUndefined();
    expect(hasReplaySteps(staticData)).toBe(false);
    expect(getReplayStepCount(staticData)).toBe(0);
    expect(clampStepIndex(5, staticData)).toBe(0);
    expect(getStepMetadata(staticData, 0)).toBeNull();
    expect(resolveChartDataAtStep(staticData, 0)).toBe(staticData);
  });

  it('decodes candlesDelta inside steps during standardizeChartData', () => {
    const parsed = standardizeChartData({
      symbol: 'XAU/USD',
      timeframes: {
        M5: {
          candles: [
            { time: 1000, open: 2650, high: 2652, low: 2649, close: 2651 },
          ],
        },
      },
      steps: [
        {
          time: 1300,
          timeframes: {
            M5: {
              candlesDelta: {
                s: 1,
                t: [1300],
                o: [2651],
                h: [3],
                l: [1],
                c: [2],
              },
            },
          },
        },
      ],
    });

    expect(hasReplaySteps(parsed)).toBe(true);
    const step1 = resolveChartDataAtStep(parsed, 1);
    expect(step1.timeframes.M5?.candles).toHaveLength(2);
    expect(step1.timeframes.M5?.candles[1]).toMatchObject({
      time: 1300,
      open: 2651,
      high: 2654,
      low: 2650,
      close: 2653,
    });
  });

  it('upserts forming candles by time and restores exact state when stepping backward', () => {
    const data = createBaseFixture();

    const step0 = resolveChartDataAtStep(data, 0);
    expect(step0.timeframes.M5?.candles).toHaveLength(2);
    expect(step0.timeframes.M5?.candles[1]?.close).toBe(1.085);
    expect(step0.timeframes.M1?.candles).toHaveLength(2);

    const step1 = resolveChartDataAtStep(data, 1);
    expect(step1.timeframes.M5?.candles).toHaveLength(2);
    expect(step1.timeframes.M5?.candles[1]?.high).toBe(1.089);
    expect(step1.timeframes.M5?.candles[1]?.close).toBe(1.088);
    expect(step1.timeframes.M1?.candles).toHaveLength(4);

    const step2 = resolveChartDataAtStep(data, 2);
    expect(step2.timeframes.M5?.candles).toHaveLength(3);
    expect(step2.timeframes.M5?.candles[2]?.time).toBe(1600);

    const backToStep0 = resolveChartDataAtStep(data, 0);
    expect(backToStep0.timeframes.M5?.candles).toHaveLength(2);
    expect(backToStep0.timeframes.M5?.candles[1]?.close).toBe(1.085);
  });

  it('handles infinite -> finite POI transition, toTime bounds, pibo extendRight, hide, and remove', () => {
    const data = createBaseFixture();

    const step0 = resolveChartDataAtStep(data, 0);
    const step0Poi = step0.timeframes.M5?.drawings?.find(
      (d) => d.id === 'poi-infi',
    ) as PoiDrawing;
    expect(step0Poi.isInfinite).toBe(true);
    expect(step0Poi.mode).toBe('infinite');

    const step2 = resolveChartDataAtStep(data, 2);
    const step2Poi = step2.timeframes.M5?.drawings?.find(
      (d) => d.id === 'poi-infi',
    ) as PoiDrawing;
    expect(step2Poi.mode).toBe('finite');
    expect(step2Poi.isInfinite).toBe(false);
    expect(step2Poi.toTime).toBe(1600);
    expect(step2Poi.text).toBe('POI Bounded');

    const boundedPoi = resolvePoiBounds({
      fromTime: step2Poi.fromTime,
      toTime: step2Poi.toTime,
      topPrice: step2Poi.topPrice,
      bottomPrice: step2Poi.bottomPrice,
      isInfinite: step2Poi.isInfinite,
      mode: step2Poi.mode,
      sourceTimeframe: 'M5',
      targetTimeframe: 'M5',
      targetCandles: step2.timeframes.M5!.candles,
      customUnits: data.timeframeUnits,
    });
    expect(boundedPoi).not.toBeNull();
    expect(boundedPoi?.isInfinite).toBe(false);
    expect(boundedPoi?.endTime).toBe(1600);
    expect(boundedPoi?.endCandle?.time).toBe(1600);

    const step2Pibo = step2.timeframes.M5?.drawings?.find(
      (d) => d.id === 'pibo-ext',
    ) as PiboDrawing;
    expect(step2Pibo.extendRight).toBe(false);
    expect(step2Pibo.toTime).toBe(1600);

    const hiddenCommon = step2.commonDrawings?.find(
      (d) => d.id === 'common-box-1',
    );
    expect(hiddenCommon?.visible).toBe(false);

    const step3 = resolveChartDataAtStep(data, 3);
    expect(
      step3.timeframes.M5?.drawings?.find((d) => d.id === 'line-step-1'),
    ).toBeUndefined();
  });

  it('applies candleUpdates for news and labels and returns null metadata when title/description are absent', () => {
    const data = createBaseFixture();

    expect(getStepMetadata(data, 0)).toBeNull();
    expect(getStepMetadata(data, 1)).toBeNull();
    expect(getStepMetadata(data, 2)).toEqual({
      title: 'POI Infinite -> Finite',
      description: 'M5 POI ends at 1600 and common box hides',
    });
    expect(getStepMetadata(data, 3)).toEqual({ title: 'Cleanup' });

    const step1 = resolveChartDataAtStep(data, 1);
    const c1 = step1.timeframes.M5?.candles.find((c) => c.time === 1300);
    expect(c1?.news?.[0]?.title).toBe('US CPI');
    expect(c1?.labels?.[0]?.text).toBe('BOS');

    const step2 = resolveChartDataAtStep(data, 2);
    const c2 = step2.timeframes.M5?.candles.find((c) => c.time === 1300);
    expect(c2?.news?.[0]?.title).toBe('US CPI Revised');
    expect(c2?.labels?.[0]?.text).toBe('BOS Confirmed');

    const step3 = resolveChartDataAtStep(data, 3);
    const c3 = step3.timeframes.M5?.candles.find((c) => c.time === 1300);
    expect(c3?.news).toHaveLength(0);
    expect(c3?.labels?.[0]?.visible).toBe(false);
  });
});
