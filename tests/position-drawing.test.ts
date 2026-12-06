import { describe, it, expect, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import pako from 'pako';
import { fileURLToPath } from 'node:url';
import {
  isPositionDrawing,
  type Candle,
  type ForexChartData,
  type PositionDrawing,
} from '../src/types/chart.js';
import {
  normalizeDrawings,
  standardizeChartData,
} from '../src/utils/fileParser.js';
import { evaluatePositionState } from '../src/utils/positionService.js';
import { resolveChartDataAtStep } from '../src/utils/replayService.js';
import { renderPosition } from '../src/utils/canvasDrawing.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const root = path.resolve(__dirname, '..');

function createMockContext() {
  return {
    save: vi.fn(),
    restore: vi.fn(),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    closePath: vi.fn(),
    stroke: vi.fn(),
    fill: vi.fn(),
    fillRect: vi.fn(),
    strokeRect: vi.fn(),
    arc: vi.fn(),
    roundRect: vi.fn(),
    setLineDash: vi.fn(),
    fillText: vi.fn(),
    measureText: vi.fn((text: string) => ({ width: text.length * 6.5 })),
    font: '',
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    textAlign: 'left' as CanvasTextAlign,
    textBaseline: 'alphabetic' as CanvasTextBaseline,
    globalAlpha: 1,
  };
}

function createMockTimeScale(candles: Candle[]) {
  const indexByTime = new Map<number, number>();
  candles.forEach((c, idx) => indexByTime.set(c.time, idx));
  return {
    timeToCoordinate: vi.fn((t: unknown) => {
      const idx = indexByTime.get(Number(t));
      if (idx === undefined) return null;
      return 60 + idx * 24;
    }),
  };
}

function createMockSeries() {
  return {
    priceToCoordinate: vi.fn((p: number) => {
      return 400 - (p - 1.08) * 10000;
    }),
  };
}

describe('Long/Short Position Drawing (SL/TP, Order Type Inference, OHLC Lifecycle & Canvas Rendering)', () => {
  const baseCandles: Candle[] = [
    { time: 1000, open: 1.082, high: 1.0828, low: 1.0815, close: 1.0825 },
    { time: 1300, open: 1.0825, high: 1.0835, low: 1.082, close: 1.0832 },
    { time: 1600, open: 1.0832, high: 1.0842, low: 1.081, close: 1.0818 },
    { time: 1900, open: 1.0818, high: 1.085, low: 1.0814, close: 1.0846 },
    { time: 2200, open: 1.0846, high: 1.0865, low: 1.084, close: 1.086 },
  ];

  describe('Normalization & Visible Override', () => {
    it('normalizes position, long, short, and trade aliases with default visible=true and visible=false override', () => {
      const normalized = normalizeDrawings(
        [
          {
            id: 'pos-1',
            type: 'position',
            side: 'long',
            fromTime: 1000,
            toTime: 2200,
            entryPrice: 1.082,
            stopLoss: 1.0805,
            takeProfit: 1.085,
          },
          {
            id: 'pos-2',
            type: 'short',
            fromTime: 1000,
            entryPrice: 1.083,
            stopLoss: 1.0845,
            takeProfit: 1.08,
            visible: false,
          },
          {
            id: 'pos-3',
            type: 'long',
            fromTime: 1300,
            entryPrice: 1.0825,
            stopLoss: 1.081,
            takeProfit: 1.086,
          },
          {
            id: 'pos-4',
            type: 'trade',
            fromTime: 1300,
            entryPrice: 1.083,
            stopLoss: 1.084,
            takeProfit: 1.081,
          },
        ],
        'M5',
      );

      expect(normalized).toHaveLength(4);
      expect(normalized.every((d) => isPositionDrawing(d))).toBe(true);

      const p1 = normalized[0] as PositionDrawing;
      const p2 = normalized[1] as PositionDrawing;
      const p3 = normalized[2] as PositionDrawing;
      const p4 = normalized[3] as PositionDrawing;

      expect(p1.side).toBe('long');
      expect(p1.visible).toBe(true);
      expect(p2.side).toBe('short');
      expect(p2.visible).toBe(false);
      expect(p3.side).toBe('long');
      expect(p3.visible).toBe(true);
      expect(p4.side).toBe('short');
      expect(p4.visible).toBe(true);
    });
  });

  describe('Automatic Order Type Inference from startCandle.open', () => {
    it('classifies BUY/SELL MARKET, LIMIT, and STOP without orderType in JSON', () => {
      const buyMarket: PositionDrawing = {
        id: 'bm',
        type: 'position',
        side: 'long',
        color: '#22c55e',
        fromTime: 1000,
        entryPrice: 1.082,
        stopLoss: 1.08,
        takeProfit: 1.086,
      };
      const buyLimit: PositionDrawing = {
        ...buyMarket,
        id: 'bl',
        entryPrice: 1.081,
      };
      const buyStop: PositionDrawing = {
        ...buyMarket,
        id: 'bs',
        entryPrice: 1.083,
      };
      const sellMarket: PositionDrawing = {
        id: 'sm',
        type: 'position',
        side: 'short',
        color: '#ef4444',
        fromTime: 1000,
        entryPrice: 1.082,
        stopLoss: 1.084,
        takeProfit: 1.078,
      };
      const sellLimit: PositionDrawing = {
        ...sellMarket,
        id: 'slm',
        entryPrice: 1.083,
      };
      const sellStop: PositionDrawing = {
        ...sellMarket,
        id: 'ss',
        entryPrice: 1.081,
      };

      expect(
        evaluatePositionState(buyMarket, baseCandles)?.orderTypeLabel,
      ).toBe('BUY MARKET');
      expect(evaluatePositionState(buyLimit, baseCandles)?.orderTypeLabel).toBe(
        'BUY LIMIT',
      );
      expect(evaluatePositionState(buyStop, baseCandles)?.orderTypeLabel).toBe(
        'BUY STOP',
      );
      expect(
        evaluatePositionState(sellMarket, baseCandles)?.orderTypeLabel,
      ).toBe('SELL MARKET');
      expect(
        evaluatePositionState(sellLimit, baseCandles)?.orderTypeLabel,
      ).toBe('SELL LIMIT');
      expect(evaluatePositionState(sellStop, baseCandles)?.orderTypeLabel).toBe(
        'SELL STOP',
      );
    });
  });

  describe('5 Trade Lifecycle Scenarios & Edge Cases', () => {
    it('Scenario 1: immediate market entry at startCandle.open fills immediately and hits TP', () => {
      const pos: PositionDrawing = {
        id: 'immediate-tp',
        type: 'position',
        side: 'long',
        color: '#22c55e',
        fromTime: 1000,
        toTime: 2200,
        entryPrice: 1.082,
        stopLoss: 1.0805,
        takeProfit: 1.085,
      };

      const res = evaluatePositionState(pos, baseCandles);
      expect(res).not.toBeNull();
      expect(res?.orderType).toBe('market');
      expect(res?.filledTime).toBe(1000);
      expect(res?.status).toBe('tp');
      expect(res?.closedTime).toBe(1900);
      expect(res?.exitPrice).toBe(1.085);
      expect(res?.riskRewardRatio).toBeCloseTo(2, 2);
      expect(res?.isInProfit).toBe(true);
    });

    it('Scenario 2: pending order that never fills before toTime resolves as missed', () => {
      const pos: PositionDrawing = {
        id: 'pending-missed',
        type: 'position',
        side: 'long',
        color: '#22c55e',
        fromTime: 1000,
        toTime: 1900,
        entryPrice: 1.079,
        stopLoss: 1.0775,
        takeProfit: 1.083,
      };

      const res = evaluatePositionState(pos, baseCandles);
      expect(res?.orderType).toBe('limit');
      expect(res?.orderTypeLabel).toBe('BUY LIMIT');
      expect(res?.status).toBe('missed');
      expect(res?.filledTime).toBeUndefined();
    });

    it('Scenario 3: pending order fills on a later base candle and hits TP', () => {
      const pos: PositionDrawing = {
        id: 'pending-filled',
        type: 'position',
        side: 'long',
        color: '#22c55e',
        fromTime: 1000,
        toTime: 2200,
        entryPrice: 1.0811,
        stopLoss: 1.0802,
        takeProfit: 1.0855,
      };

      const res = evaluatePositionState(pos, baseCandles);
      expect(res?.orderType).toBe('limit');
      expect(res?.filledTime).toBe(1600);
      expect(res?.status).toBe('tp');
      expect(res?.closedTime).toBe(2200);
    });

    it('Scenarios 4 & 5: pending transitions across replay steps (Step 0 pending -> filled or missed in later steps)', () => {
      const replayData: ForexChartData = {
        symbol: 'EUR/USD',
        timeframeUnits: { M5: 300 },
        timeframes: {
          M5: {
            candles: [
              {
                time: 1000,
                open: 1.082,
                high: 1.0826,
                low: 1.0816,
                close: 1.0824,
              },
              {
                time: 1300,
                open: 1.0824,
                high: 1.083,
                low: 1.082,
                close: 1.0828,
              },
            ],
            drawings: [
              {
                id: 'future-fill',
                type: 'position',
                side: 'long',
                color: '#22c55e',
                fromTime: 1300,
                toTime: 2200,
                entryPrice: 1.081,
                stopLoss: 1.08,
                takeProfit: 1.085,
              },
              {
                id: 'future-miss',
                type: 'position',
                side: 'short',
                color: '#ef4444',
                fromTime: 1300,
                toTime: 1900,
                entryPrice: 1.088,
                stopLoss: 1.09,
                takeProfit: 1.083,
              },
            ],
          },
        },
        steps: [
          {
            id: 'step-1',
            time: 1600,
            timeframes: {
              M5: {
                candles: [
                  {
                    time: 1600,
                    open: 1.0828,
                    high: 1.0832,
                    low: 1.0808,
                    close: 1.0815,
                  },
                ],
              },
            },
          },
          {
            id: 'step-2',
            time: 1900,
            timeframes: {
              M5: {
                candles: [
                  {
                    time: 1900,
                    open: 1.0815,
                    high: 1.0855,
                    low: 1.0812,
                    close: 1.0852,
                  },
                ],
              },
            },
          },
        ],
      };

      const step0 = resolveChartDataAtStep(replayData, 0);
      const step0Candles = step0.timeframes.M5!.candles;
      const futureFillDraw0 = step0.timeframes.M5!
        .drawings![0] as PositionDrawing;
      const futureMissDraw0 = step0.timeframes.M5!
        .drawings![1] as PositionDrawing;

      expect(evaluatePositionState(futureFillDraw0, step0Candles)?.status).toBe(
        'pending',
      );
      expect(evaluatePositionState(futureMissDraw0, step0Candles)?.status).toBe(
        'pending',
      );

      const step1 = resolveChartDataAtStep(replayData, 1);
      const step1Candles = step1.timeframes.M5!.candles;
      expect(evaluatePositionState(futureFillDraw0, step1Candles)?.status).toBe(
        'open',
      );
      expect(evaluatePositionState(futureMissDraw0, step1Candles)?.status).toBe(
        'pending',
      );

      const step2 = resolveChartDataAtStep(replayData, 2);
      const step2Candles = step2.timeframes.M5!.candles;
      expect(evaluatePositionState(futureFillDraw0, step2Candles)?.status).toBe(
        'tp',
      );
      expect(evaluatePositionState(futureMissDraw0, step2Candles)?.status).toBe(
        'missed',
      );
    });

    it('uses conservative tie-breaker (SL wins when same candle touches both TP and SL) and respects JSON status override', () => {
      const bothHitCandles: Candle[] = [
        { time: 1000, open: 1.082, high: 1.086, low: 1.079, close: 1.085 },
      ];
      const pos: PositionDrawing = {
        id: 'both-hit',
        type: 'position',
        side: 'long',
        color: '#22c55e',
        fromTime: 1000,
        entryPrice: 1.082,
        stopLoss: 1.08,
        takeProfit: 1.085,
      };
      expect(evaluatePositionState(pos, bothHitCandles)?.status).toBe('sl');

      const overridden: PositionDrawing = {
        ...pos,
        status: 'tp',
        closedTime: 1000,
        exitPrice: 1.085,
      };
      expect(evaluatePositionState(overridden, bothHitCandles)?.status).toBe(
        'tp',
      );
    });
  });

  describe('Canvas Rendering', () => {
    it('renders TP/SL zones, entry line, progress indicator, and labels for all states', () => {
      const positions: PositionDrawing[] = [
        {
          id: 'render-tp',
          type: 'position',
          side: 'long',
          color: '#22c55e',
          fromTime: 1000,
          toTime: 2200,
          entryPrice: 1.082,
          stopLoss: 1.0805,
          takeProfit: 1.085,
        },
        {
          id: 'render-missed',
          type: 'position',
          side: 'short',
          color: '#ef4444',
          fromTime: 1000,
          toTime: 1900,
          entryPrice: 1.089,
          stopLoss: 1.091,
          takeProfit: 1.084,
        },
      ];

      for (const theme of ['dark', 'light'] as const) {
        for (const p of positions) {
          const ctx = createMockContext();
          const ts = createMockTimeScale(baseCandles);
          const ser = createMockSeries();

          renderPosition(
            ctx as unknown as CanvasRenderingContext2D,
            p,
            baseCandles,
            ts as never,
            ser as never,
            1000,
            false,
            'M5',
            { M5: 300 },
            theme,
          );

          expect(ctx.fillRect.mock.calls.length).toBeGreaterThanOrEqual(2);
          expect(ctx.stroke.mock.calls.length).toBeGreaterThanOrEqual(1);
          expect(ctx.fillText.mock.calls.length).toBeGreaterThanOrEqual(1);
        }
      }
    });

    it('uses TradingView gray for unfilled zones, pre-fill waiting segments, entry line, and progress indicator line', () => {
      const missedPos: PositionDrawing = {
        id: 'render-missed-gray',
        type: 'position',
        side: 'short',
        color: '#ef4444',
        fromTime: 1000,
        toTime: 1900,
        entryPrice: 1.089,
        stopLoss: 1.091,
        takeProfit: 1.084,
      };

      const fillStylesMissed: string[] = [];
      const ctxMissed = createMockContext();
      const origFillRectMissed = ctxMissed.fillRect;
      ctxMissed.fillRect = vi.fn((...args: unknown[]) => {
        fillStylesMissed.push(String(ctxMissed.fillStyle));
        return origFillRectMissed(...args);
      });

      renderPosition(
        ctxMissed as unknown as CanvasRenderingContext2D,
        missedPos,
        baseCandles,
        createMockTimeScale(baseCandles) as never,
        createMockSeries() as never,
        1000,
        false,
        'M5',
        { M5: 300 },
        'light',
      );

      expect(fillStylesMissed.some((s) => s.includes('8, 153, 129'))).toBe(
        true,
      );
      expect(fillStylesMissed.some((s) => s.includes('242, 54, 69'))).toBe(
        true,
      );
      expect(fillStylesMissed.some((s) => s.includes('120, 123, 134'))).toBe(
        false,
      );

      const laterFillPos: PositionDrawing = {
        id: 'render-later-fill-gray',
        type: 'position',
        side: 'long',
        color: '#22c55e',
        fromTime: 1000,
        toTime: 2200,
        entryPrice: 1.0811,
        stopLoss: 1.0802,
        takeProfit: 1.0855,
      };

      const fillStylesLater: string[] = [];
      const strokeStylesLater: string[] = [];
      const ctxLater = createMockContext();
      ctxLater.fillRect = vi.fn(() => {
        fillStylesLater.push(String(ctxLater.fillStyle));
      });
      ctxLater.stroke = vi.fn(() => {
        strokeStylesLater.push(String(ctxLater.strokeStyle));
      });

      renderPosition(
        ctxLater as unknown as CanvasRenderingContext2D,
        laterFillPos,
        baseCandles,
        createMockTimeScale(baseCandles) as never,
        createMockSeries() as never,
        1000,
        false,
        'M5',
        { M5: 300 },
        'light',
      );

      expect(fillStylesLater.some((s) => s.includes('8, 153, 129'))).toBe(true);
      expect(fillStylesLater.some((s) => s.includes('242, 54, 69'))).toBe(true);
      expect(
        fillStylesLater.some(
          (s) => s.includes('8, 153, 129') && s.includes('0.22'),
        ),
      ).toBe(true);
      expect(
        strokeStylesLater.some(
          (s) => s === '#787b86' || s.includes('120, 123, 134'),
        ),
      ).toBe(true);
      expect(ctxLater.fillRect.mock.calls.length).toBeGreaterThanOrEqual(3);
      expect(ctxLater.setLineDash).toHaveBeenCalledWith([4, 4]);
    });

    it('hides position labels when panned off-screen instead of clamping them to the top-left corner', () => {
      const pos: PositionDrawing = {
        id: 'offscreen-pos',
        type: 'position',
        side: 'long',
        color: '#089981',
        fromTime: 1000,
        toTime: 2200,
        entryPrice: 1.082,
        stopLoss: 1.0805,
        takeProfit: 1.085,
      };

      const ctxHorizOff = createMockContext();
      const tsHorizOff = {
        timeToCoordinate: vi.fn((t: unknown) =>
          Number(t) === 1000 ? -500 : -200,
        ),
      };
      renderPosition(
        ctxHorizOff as unknown as CanvasRenderingContext2D,
        pos,
        baseCandles,
        tsHorizOff as never,
        createMockSeries() as never,
        1000,
        false,
        'M5',
        { M5: 300 },
        'light',
      );
      expect(ctxHorizOff.fillText).not.toHaveBeenCalled();

      const ctxVertOff = createMockContext();
      const seriesVertOff = {
        priceToCoordinate: vi.fn(() => -150),
      };
      renderPosition(
        ctxVertOff as unknown as CanvasRenderingContext2D,
        pos,
        baseCandles,
        createMockTimeScale(baseCandles) as never,
        seriesVertOff as never,
        1000,
        false,
        'M5',
        { M5: 300 },
        'light',
      );
      expect(ctxVertOff.fillText).not.toHaveBeenCalled();
    });
  });

  describe('Test Data Fixture Verification', () => {
    it('EUR_USD_test_data.json.gz contains valid position drawings including visible override', () => {
      const gzPath = path.join(
        root,
        'tests',
        'fixtures',
        'EUR_USD_test_data.json.gz',
      );
      const raw = JSON.parse(
        pako.ungzip(fs.readFileSync(gzPath), { to: 'string' }),
      );
      const chart = standardizeChartData(raw);
      const allDrawings = Object.values(chart.timeframes).flatMap(
        (tf) => tf.drawings || [],
      );
      const positions = allDrawings.filter(isPositionDrawing);
      expect(positions.length).toBeGreaterThanOrEqual(2);
      expect(positions.some((p) => p.visible === false)).toBe(true);
      expect(positions.some((p) => p.visible !== false)).toBe(true);
    });
  });
});
