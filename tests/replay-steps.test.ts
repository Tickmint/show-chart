import { describe, it, expect, beforeEach, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { standardizeChartData } from '../src/utils/fileParser.js';
import {
  hasReplaySteps,
  getReplayStepCount,
  clampStepIndex,
  getStepMetadata,
  resolveChartDataAtStep,
  REPLAY_SPEED_OPTIONS,
  DEFAULT_REPLAY_SPEED,
  BASE_REPLAY_INTERVAL_MS,
  getReplayIntervalMs,
  formatReplaySpeed,
  getNextPlaybackStep,
  getPlayToggleResult,
  REPLAY_BAR_STORAGE_KEY,
  getSavedReplayBarState,
  saveReplayBarState,
  clampReplayBarPosition,
} from '../src/utils/replayService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const root = path.resolve(__dirname, '..');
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

  it('computes playback interval and formats replay speeds accurately', () => {
    expect(REPLAY_SPEED_OPTIONS).toEqual([0.5, 1, 2, 3, 5, 10]);
    expect(DEFAULT_REPLAY_SPEED).toBe(1);
    expect(BASE_REPLAY_INTERVAL_MS).toBe(1000);

    expect(getReplayIntervalMs(0.5)).toBe(2000);
    expect(getReplayIntervalMs(1)).toBe(1000);
    expect(getReplayIntervalMs(2)).toBe(500);
    expect(getReplayIntervalMs(3)).toBe(333);
    expect(getReplayIntervalMs(5)).toBe(200);
    expect(getReplayIntervalMs(10)).toBe(100);

    expect(getReplayIntervalMs(0)).toBe(BASE_REPLAY_INTERVAL_MS);
    expect(getReplayIntervalMs(-1)).toBe(BASE_REPLAY_INTERVAL_MS);
    expect(getReplayIntervalMs(Number.NaN)).toBe(BASE_REPLAY_INTERVAL_MS);

    expect(formatReplaySpeed(0.5)).toBe('0.5x');
    expect(formatReplaySpeed(2)).toBe('2x');
    expect(formatReplaySpeed(10)).toBe('10x');
  });

  it('handles playback step progression and play/pause toggle including restart at end', () => {
    expect(getNextPlaybackStep(0, 4)).toEqual({
      nextStep: 1,
      shouldContinue: true,
    });
    expect(getNextPlaybackStep(3, 4)).toEqual({
      nextStep: 4,
      shouldContinue: false,
    });
    expect(getNextPlaybackStep(4, 4)).toEqual({
      nextStep: 4,
      shouldContinue: false,
    });
    expect(getNextPlaybackStep(0, 0)).toEqual({
      nextStep: 0,
      shouldContinue: false,
    });

    expect(getPlayToggleResult(false, 1, 4)).toEqual({
      isPlaying: true,
      nextStep: 1,
    });
    expect(getPlayToggleResult(true, 2, 4)).toEqual({
      isPlaying: false,
      nextStep: 2,
    });
    expect(getPlayToggleResult(false, 4, 4)).toEqual({
      isPlaying: true,
      nextStep: 0,
    });
    expect(getPlayToggleResult(false, 0, 0)).toEqual({
      isPlaying: false,
      nextStep: 0,
    });
  });

  it('uses compact top playback badge and TradingView-style bottom ReplayBar in UI', () => {
    const appSource = fs.readFileSync(
      path.join(root, 'src', 'App.tsx'),
      'utf8',
    );
    expect(appSource).toContain('btn-replay-toggle');
    expect(appSource).toContain('ReplayBar');
    expect(appSource).toContain('getSavedReplayBarState');
    expect(appSource).toContain('saveReplayBarState');
    expect(appSource).not.toContain(
      'Step {currentStepIndex + 1}/{totalSteps + 1}',
    );

    const replayBarSource = fs.readFileSync(
      path.join(root, 'src', 'components', 'Controls', 'ReplayBar.tsx'),
      'utf8',
    );
    expect(replayBarSource).toContain('fixed bottom-[74px]');
    expect(replayBarSource).toContain('absolute bottom-full');
    expect(replayBarSource).toContain('min-w-[52px]');
    expect(replayBarSource).toContain('GripVertical');
    expect(replayBarSource).toContain('onPointerDown');
    expect(replayBarSource).toContain('REPLAY_SPEED_OPTIONS');
    expect(replayBarSource).toContain('formatReplaySpeed');
    expect(replayBarSource).toContain('type="range"');
    expect(replayBarSource).toContain('Pause');
    expect(replayBarSource).toContain('Play');
  });

  it('does not generate spammed Replay Impulse Line, Replay Structure Line, or Replay Order Block drawings', () => {
    const genSource = fs.readFileSync(
      path.join(root, 'tests', 'fixtures', 'generate_test_data.ts'),
      'utf8',
    );
    expect(genSource).not.toContain('Replay Impulse Line');
    expect(genSource).not.toContain('Replay Structure Line');
    expect(genSource).not.toContain('Replay Order Block');
  });
});

describe('ReplayBar persistence & drag clamping', () => {
  const store = new Map<string, string>();
  const mockStorage: Storage = {
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
    getItem: (key: string) => store.get(key) ?? null,
    key: (index: number) => Array.from(store.keys())[index] ?? null,
    removeItem: (key: string) => {
      store.delete(key);
    },
    setItem: (key: string, value: string) => {
      store.set(key, String(value));
    },
  };

  beforeEach(() => {
    store.clear();
    vi.stubGlobal('localStorage', mockStorage);
    vi.stubGlobal('window', { localStorage: mockStorage });
  });

  it('defaults to closed bar with null position and 1x speed when empty or corrupted', () => {
    expect(getSavedReplayBarState()).toEqual({
      isOpen: false,
      position: null,
      speed: DEFAULT_REPLAY_SPEED,
    });

    store.set(REPLAY_BAR_STORAGE_KEY, '{bad-json');
    expect(getSavedReplayBarState()).toEqual({
      isOpen: false,
      position: null,
      speed: DEFAULT_REPLAY_SPEED,
    });
  });

  it('persists and restores open state, dragged position, and playback speed', () => {
    saveReplayBarState({
      isOpen: true,
      position: { x: 120, y: 240 },
      speed: 2,
    });

    expect(getSavedReplayBarState()).toEqual({
      isOpen: true,
      position: { x: 120, y: 240 },
      speed: 2,
    });
  });

  it('clamps dragged ReplayBar position inside viewport bounds with margin', () => {
    expect(
      clampReplayBarPosition(
        { x: -50, y: -20 },
        { width: 320, height: 40 },
        { width: 1280, height: 720 },
      ),
    ).toEqual({ x: 8, y: 8 });

    expect(
      clampReplayBarPosition(
        { x: 1200, y: 710 },
        { width: 320, height: 40 },
        { width: 1280, height: 720 },
      ),
    ).toEqual({ x: 952, y: 672 });

    expect(
      clampReplayBarPosition(
        { x: 300, y: 400 },
        { width: 320, height: 40 },
        { width: 1280, height: 720 },
      ),
    ).toEqual({ x: 300, y: 400 });
  });
});
