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

    it('normalizes cancelled status, canceled alias, cancelledTime, modifications, and step update mutations', () => {
      const normalized = normalizeDrawings(
        [
          {
            id: 'pos-cancelled',
            type: 'position',
            side: 'long',
            fromTime: 1000,
            entryPrice: 1.082,
            stopLoss: 1.08,
            takeProfit: 1.086,
            status: 'canceled',
            canceledTime: 1600,
            modifications: [
              {
                time: 1300,
                stopLoss: 1.081,
                takeProfit: 1.087,
                note: 'Move SL',
              },
              {
                time: 1600,
                status: 'canceled',
                canceledTime: 1600,
              },
            ],
          },
        ],
        'M5',
      );

      expect(normalized).toHaveLength(1);
      const pos = normalized[0] as PositionDrawing;
      expect(pos.status).toBe('cancelled');
      expect(pos.cancelledTime).toBe(1600);
      expect(pos.modifications).toHaveLength(2);
      expect(pos.modifications?.[1]?.status).toBe('cancelled');
      expect(pos.modifications?.[1]?.cancelledTime).toBe(1600);

      const chartWithSteps = standardizeChartData({
        symbol: 'EUR/USD',
        timeframes: {
          M5: {
            candles: [
              {
                time: 1000,
                open: 1.082,
                high: 1.083,
                low: 1.0815,
                close: 1.0825,
              },
            ],
            drawings: [],
          },
        },
        steps: [
          {
            id: 'step-1',
            time: 1300,
            timeframes: {
              M5: {
                candles: [
                  {
                    time: 1300,
                    open: 1.0825,
                    high: 1.0835,
                    low: 1.082,
                    close: 1.083,
                  },
                ],
                drawings: {
                  update: [
                    {
                      id: 'pos-cancelled',
                      status: 'canceled',
                      canceledTime: 1300,
                      editedAt: 1300,
                    },
                  ],
                },
              },
            },
          },
        ],
      });

      const upd = chartWithSteps.steps?.[0]?.timeframes?.M5?.drawings
        ?.update?.[0] as Record<string, unknown>;
      expect(upd.status).toBe('cancelled');
      expect(upd.cancelledTime).toBe(1300);
      expect(upd.editedAt).toBe(1300);
    });

    it('cancels a pending order via replay step and does not fill on later candles touching old entry', () => {
      const data: ForexChartData = {
        symbol: 'EUR/USD',
        timeframeUnits: { M5: 300 },
        timeframes: {
          M5: {
            candles: [
              {
                time: 1000,
                open: 1.082,
                high: 1.0828,
                low: 1.0815,
                close: 1.0825,
              },
              {
                time: 1300,
                open: 1.0825,
                high: 1.0835,
                low: 1.082,
                close: 1.083,
              },
            ],
            drawings: [
              {
                id: 'pending-cancel',
                type: 'position',
                side: 'long',
                color: '#22c55e',
                fromTime: 1300,
                toTime: 2200,
                entryPrice: 1.08,
                stopLoss: 1.0785,
                takeProfit: 1.084,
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
                    open: 1.083,
                    high: 1.0838,
                    low: 1.0822,
                    close: 1.0834,
                  },
                ],
                drawings: {
                  update: [
                    {
                      id: 'pending-cancel',
                      status: 'cancelled',
                      cancelledTime: 1600,
                    },
                  ],
                },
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
                    open: 1.0834,
                    high: 1.0836,
                    low: 1.0795,
                    close: 1.081,
                  },
                ],
              },
            },
          },
        ],
      };

      const step0 = resolveChartDataAtStep(data, 0);
      const eval0 = evaluatePositionState(
        step0.timeframes.M5!.drawings![0] as PositionDrawing,
        step0.timeframes.M5!.candles,
      );
      expect(eval0?.status).toBe('pending');

      const step1 = resolveChartDataAtStep(data, 1);
      const eval1 = evaluatePositionState(
        step1.timeframes.M5!.drawings![0] as PositionDrawing,
        step1.timeframes.M5!.candles,
      );
      expect(eval1?.status).toBe('cancelled');
      expect(eval1?.cancelledTime).toBe(1600);
      expect(eval1?.filledTime).toBeUndefined();

      const step2 = resolveChartDataAtStep(data, 2);
      const eval2 = evaluatePositionState(
        step2.timeframes.M5!.drawings![0] as PositionDrawing,
        step2.timeframes.M5!.candles,
      );
      expect(eval2?.status).toBe('cancelled');
      expect(eval2?.cancelledTime).toBe(1600);
      expect(eval2?.filledTime).toBeUndefined();
    });

    it('cancels (early closes) an open market order via replay step and locks exitPrice before later SL/TP hits', () => {
      const data: ForexChartData = {
        symbol: 'EUR/USD',
        timeframeUnits: { M5: 300 },
        timeframes: {
          M5: {
            candles: [
              {
                time: 1000,
                open: 1.082,
                high: 1.0828,
                low: 1.0815,
                close: 1.0825,
              },
            ],
            drawings: [
              {
                id: 'open-cancel',
                type: 'position',
                side: 'long',
                color: '#22c55e',
                fromTime: 1000,
                toTime: 2200,
                entryPrice: 1.082,
                stopLoss: 1.08,
                takeProfit: 1.086,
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
                    open: 1.0825,
                    high: 1.0836,
                    low: 1.082,
                    close: 1.0832,
                  },
                ],
                drawings: {
                  update: [
                    {
                      id: 'open-cancel',
                      status: 'cancelled',
                      cancelledTime: 1600,
                    },
                  ],
                },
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
                    open: 1.0832,
                    high: 1.087,
                    low: 1.079,
                    close: 1.0865,
                  },
                ],
              },
            },
          },
        ],
      };

      const step1 = resolveChartDataAtStep(data, 1);
      const eval1 = evaluatePositionState(
        step1.timeframes.M5!.drawings![0] as PositionDrawing,
        step1.timeframes.M5!.candles,
      );
      expect(eval1?.status).toBe('cancelled');
      expect(eval1?.cancelledTime).toBe(1600);
      expect(eval1?.exitPrice).toBe(1.0832);

      const step2 = resolveChartDataAtStep(data, 2);
      const eval2 = evaluatePositionState(
        step2.timeframes.M5!.drawings![0] as PositionDrawing,
        step2.timeframes.M5!.candles,
      );
      expect(eval2?.status).toBe('cancelled');
      expect(eval2?.cancelledTime).toBe(1600);
      expect(eval2?.exitPrice).toBe(1.0832);
    });

    it('edits a pending order across replay steps without falsely triggering historical candles', () => {
      const data: ForexChartData = {
        symbol: 'EUR/USD',
        timeframeUnits: { M5: 300 },
        timeframes: {
          M5: {
            candles: [
              {
                time: 1000,
                open: 1.0825,
                high: 1.083,
                low: 1.082,
                close: 1.0826,
              },
            ],
            drawings: [
              {
                id: 'pending-edit',
                type: 'position',
                side: 'long',
                color: '#22c55e',
                fromTime: 1000,
                toTime: 2200,
                entryPrice: 1.08,
                stopLoss: 1.0785,
                takeProfit: 1.085,
              },
            ],
          },
        },
        steps: [
          {
            id: 'step-1',
            time: 1300,
            timeframes: {
              M5: {
                candles: [
                  {
                    time: 1300,
                    open: 1.0826,
                    high: 1.0832,
                    low: 1.081,
                    close: 1.0822,
                  },
                ],
              },
            },
          },
          {
            id: 'step-2',
            time: 1600,
            timeframes: {
              M5: {
                candles: [
                  {
                    time: 1600,
                    open: 1.0822,
                    high: 1.0828,
                    low: 1.0812,
                    close: 1.0825,
                  },
                ],
                drawings: {
                  update: [
                    {
                      id: 'pending-edit',
                      entryPrice: 1.0815,
                      stopLoss: 1.0798,
                      takeProfit: 1.0855,
                    },
                  ],
                },
              },
            },
          },
        ],
      };

      const step2 = resolveChartDataAtStep(data, 2);
      const eval2 = evaluatePositionState(
        step2.timeframes.M5!.drawings![0] as PositionDrawing,
        step2.timeframes.M5!.candles,
      );
      expect(eval2?.isEdited).toBe(true);
      expect(eval2?.filledTime).toBe(1600);
      expect(eval2?.segments).toHaveLength(2);
      expect(eval2?.status).toBe('open');
    });

    it('edits an open order SL/TP across replay steps and evaluates future candles against updated levels', () => {
      const data: ForexChartData = {
        symbol: 'EUR/USD',
        timeframeUnits: { M5: 300 },
        timeframes: {
          M5: {
            candles: [
              {
                time: 1000,
                open: 1.082,
                high: 1.0828,
                low: 1.0816,
                close: 1.0824,
              },
            ],
            drawings: [
              {
                id: 'open-edit',
                type: 'position',
                side: 'long',
                color: '#22c55e',
                fromTime: 1000,
                toTime: 2500,
                entryPrice: 1.082,
                stopLoss: 1.08,
                takeProfit: 1.088,
              },
            ],
          },
        },
        steps: [
          {
            id: 'step-1',
            time: 1300,
            timeframes: {
              M5: {
                candles: [
                  {
                    time: 1300,
                    open: 1.0824,
                    high: 1.083,
                    low: 1.081,
                    close: 1.0828,
                  },
                ],
              },
            },
          },
          {
            id: 'step-2',
            time: 1600,
            timeframes: {
              M5: {
                candles: [
                  {
                    time: 1600,
                    open: 1.0828,
                    high: 1.0854,
                    low: 1.0826,
                    close: 1.085,
                  },
                ],
                drawings: {
                  update: [
                    {
                      id: 'open-edit',
                      stopLoss: 1.082,
                      takeProfit: 1.09,
                    },
                  ],
                },
              },
            },
          },
          {
            id: 'step-3',
            time: 1900,
            timeframes: {
              M5: {
                candles: [
                  {
                    time: 1900,
                    open: 1.085,
                    high: 1.0852,
                    low: 1.0818,
                    close: 1.0821,
                  },
                ],
              },
            },
          },
        ],
      };

      const step2 = resolveChartDataAtStep(data, 2);
      const eval2 = evaluatePositionState(
        step2.timeframes.M5!.drawings![0] as PositionDrawing,
        step2.timeframes.M5!.candles,
      );
      expect(eval2?.status).toBe('open');
      expect(eval2?.isEdited).toBe(true);
      expect(eval2?.activeStopLoss).toBe(1.082);
      expect(eval2?.activeTakeProfit).toBe(1.09);

      const step3 = resolveChartDataAtStep(data, 3);
      const eval3 = evaluatePositionState(
        step3.timeframes.M5!.drawings![0] as PositionDrawing,
        step3.timeframes.M5!.candles,
      );
      expect(eval3?.status).toBe('sl');
      expect(eval3?.closedTime).toBe(1900);
      expect(eval3?.exitPrice).toBe(1.082);
    });

    it('fills immediately on placement candle when entryPrice is inside startCandle range (open ngay khi gia vao)', () => {
      const candles: Candle[] = [
        { time: 1000, open: 1.082, high: 1.0835, low: 1.081, close: 1.083 },
      ];
      const pos: PositionDrawing = {
        id: 'instant-on-entry',
        type: 'position',
        side: 'long',
        color: '#22c55e',
        fromTime: 1000,
        entryPrice: 1.0815,
        stopLoss: 1.08,
        takeProfit: 1.085,
      };

      const res = evaluatePositionState(pos, candles);
      expect(res?.orderTypeLabel).toBe('BUY LIMIT');
      expect(res?.filledTime).toBe(1000);
      expect(res?.status).toBe('open');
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

    it('renders CANCELLED label/bounds for cancelled positions and multi-segment stepped zones without EDITED label', () => {
      const cancelledPos: PositionDrawing = {
        id: 'render-cancelled',
        type: 'position',
        side: 'long',
        color: '#22c55e',
        fromTime: 1000,
        toTime: 2200,
        entryPrice: 1.079,
        stopLoss: 1.0775,
        takeProfit: 1.083,
        status: 'cancelled',
        cancelledTime: 1600,
      };

      const ctxCancelled = createMockContext();
      renderPosition(
        ctxCancelled as unknown as CanvasRenderingContext2D,
        cancelledPos,
        baseCandles,
        createMockTimeScale(baseCandles) as never,
        createMockSeries() as never,
        1000,
        false,
        'M5',
        { M5: 300 },
        'light',
      );

      const cancelledTexts = ctxCancelled.fillText.mock.calls.map((c) =>
        String(c[0]),
      );
      expect(cancelledTexts.some((t) => t.includes('CANCELLED'))).toBe(true);

      const editedPos: PositionDrawing = {
        id: 'render-edited',
        type: 'position',
        side: 'long',
        color: '#22c55e',
        fromTime: 1000,
        toTime: 2200,
        initialEntryPrice: 1.082,
        initialStopLoss: 1.08,
        initialTakeProfit: 1.086,
        entryPrice: 1.082,
        stopLoss: 1.0815,
        takeProfit: 1.088,
        modifications: [
          {
            time: 1600,
            stopLoss: 1.0815,
            takeProfit: 1.088,
          },
        ],
      };

      const ctxEdited = createMockContext();
      renderPosition(
        ctxEdited as unknown as CanvasRenderingContext2D,
        editedPos,
        baseCandles,
        createMockTimeScale(baseCandles) as never,
        createMockSeries() as never,
        1000,
        false,
        'M5',
        { M5: 300 },
        'light',
      );

      const editedTexts = ctxEdited.fillText.mock.calls.map((c) =>
        String(c[0]),
      );
      expect(editedTexts.some((t) => t.includes('EDITED'))).toBe(false);
      expect(ctxEdited.fillRect.mock.calls.length).toBeGreaterThanOrEqual(4);
      expect(ctxEdited.setLineDash).toHaveBeenCalledWith([3, 3]);
    });

    it('renders translucent position labels so candles remain visible behind them', () => {
      const widePos: PositionDrawing = {
        id: 'render-translucent-labels',
        type: 'position',
        side: 'long',
        color: '#22c55e',
        fromTime: 1000,
        toTime: 2200,
        entryPrice: 1.082,
        stopLoss: 1.0805,
        takeProfit: 1.085,
      };
      const wideTimeScale = {
        timeToCoordinate: vi.fn((t: unknown) => {
          const idx = baseCandles.findIndex((c) => c.time === Number(t));
          if (idx === -1) return null;
          return 60 + idx * 60;
        }),
      };

      for (const theme of ['light', 'dark'] as const) {
        const fillStyles: string[] = [];
        const ctx = createMockContext();
        ctx.fill = vi.fn(() => {
          fillStyles.push(String(ctx.fillStyle));
        });

        renderPosition(
          ctx as unknown as CanvasRenderingContext2D,
          widePos,
          baseCandles,
          wideTimeScale as never,
          createMockSeries() as never,
          1000,
          false,
          'M5',
          { M5: 300 },
          theme,
        );

        expect(fillStyles.length).toBeGreaterThanOrEqual(3);
        for (const fs of fillStyles) {
          const m = fs.match(/rgba\([^,]+,[^,]+,[^,]+,\s*([0-9.]+)\)/);
          expect(m).not.toBeNull();
          const alpha = Number(m![1]);
          expect(alpha).toBeGreaterThan(0);
          expect(alpha).toBeLessThanOrEqual(0.45);
        }

        const texts = ctx.fillText.mock.calls.map((c) => String(c[0]));
        expect(texts.some((t) => t.includes('TP HIT'))).toBe(true);
        expect(texts.some((t) => t.startsWith('Target:'))).toBe(true);
        expect(texts.some((t) => t.startsWith('Stop:'))).toBe(true);
      }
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

    it('EUR_USD_test_data.json.gz includes partial-close step mutations (partial-half and partial-third)', () => {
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
      const updates = (chart.steps ?? []).flatMap((step) =>
        Object.values(step.timeframes ?? {}).flatMap(
          (tf) => tf.drawings?.update ?? [],
        ),
      );
      const partialUpdates = updates.filter(
        (u) => typeof u.partialClosePercent === 'number',
      );
      expect(partialUpdates.length).toBeGreaterThanOrEqual(2);
      expect(
        partialUpdates.some(
          (u) =>
            String(u.id).includes('partial-half') &&
            u.partialClosePercent === 50,
        ),
      ).toBe(true);
      expect(
        partialUpdates.some(
          (u) =>
            String(u.id).includes('partial-third') &&
            u.partialClosePercent === 33.3,
        ),
      ).toBe(true);
    });
  });

  describe('Partial Close (Scale-Out) at End of Step', () => {
    it('normalizes partialCloses and modifications[].partialClosePercent', () => {
      const normalized = normalizeDrawings(
        [
          {
            id: 'pos-norm-partial',
            type: 'position',
            side: 'long',
            fromTime: 1000,
            toTime: 2200,
            entryPrice: 1.082,
            stopLoss: 1.0805,
            takeProfit: 1.085,
            partialCloses: [
              { time: 1300, percent: 50, price: 1.0832, note: 'Half off' },
            ],
            modifications: [
              {
                time: 1600,
                stopLoss: 1.082,
                partialClosePercent: 25,
                partialClosePrice: 1.0835,
              },
            ],
          },
        ],
        'M5',
      );

      expect(normalized).toHaveLength(1);
      const pos = normalized[0] as PositionDrawing;
      expect(pos.partialCloses).toEqual([
        { time: 1300, percent: 50, price: 1.0832, note: 'Half off' },
      ]);
      expect(pos.modifications?.[0]?.partialClosePercent).toBe(25);
      expect(pos.modifications?.[0]?.partialClosePrice).toBe(1.0835);
    });

    it('resolveChartDataAtStep applies partialClosePercent at end of step alongside breakeven SL', () => {
      const baseData: ForexChartData = {
        symbol: 'EUR/USD',
        defaultTimeframe: 'M5',
        timeframes: {
          M5: {
            candles: [baseCandles[0]!],
            drawings: [
              {
                id: 'pos-step-cut',
                type: 'position',
                side: 'long',
                color: '#22c55e',
                fromTime: 1000,
                toTime: 2200,
                entryPrice: 1.082,
                stopLoss: 1.0805,
                takeProfit: 1.0865,
              },
            ],
          },
        },
        steps: [
          {
            time: 1300,
            timeframes: {
              M5: {
                candles: [baseCandles[1]!],
                drawings: {
                  update: [
                    {
                      id: 'pos-step-cut',
                      partialClosePercent: 50,
                      stopLoss: 1.082,
                      note: 'Cut 50% & BE',
                    },
                  ],
                },
              },
            },
          },
          {
            time: 1600,
            timeframes: {
              M5: {
                candles: [baseCandles[2]!],
                drawings: {
                  update: [
                    {
                      id: 'pos-step-cut',
                      partialClosePercent: 33.3,
                      note: 'Cut 1/3',
                    },
                  ],
                },
              },
            },
          },
        ],
      };

      const resolved = resolveChartDataAtStep(baseData, 2);
      const pos = resolved.timeframes.M5?.drawings?.[0] as PositionDrawing;
      expect(pos.stopLoss).toBe(1.082);
      expect(pos.initialStopLoss).toBe(1.0805);
      expect(pos.partialCloses).toEqual([
        { time: 1300, percent: 50, note: 'Cut 50% & BE' },
        { time: 1600, percent: 33.3, note: 'Cut 1/3' },
      ]);
    });

    it('evaluates 50% partial close with breakeven SL move using initial risk for weighted PnL', () => {
      const pos: PositionDrawing = {
        id: 'pos-eval-half',
        type: 'position',
        side: 'long',
        color: '#22c55e',
        fromTime: 1000,
        toTime: 2200,
        entryPrice: 1.082,
        initialStopLoss: 1.0805,
        stopLoss: 1.0805,
        takeProfit: 1.0865,
        partialCloses: [{ time: 1300, percent: 50 }],
        modifications: [{ time: 1600, stopLoss: 1.082 }],
      };

      const res = evaluatePositionState(pos, baseCandles);
      expect(res).not.toBeNull();
      expect(res?.closedPercent).toBe(50);
      expect(res?.remainingPercent).toBe(50);
      expect(res?.partialCloses).toHaveLength(1);
      expect(res?.partialCloses[0]?.price).toBe(1.0832);
      expect(res?.status).toBe('sl');
      expect(res?.pnlRatio).toBeCloseTo(0.4, 2);
      expect(res?.isInProfit).toBe(true);
    });

    it('evaluates two 33.3% partial closes leaving 33.4% remaining', () => {
      const pos: PositionDrawing = {
        id: 'pos-eval-thirds',
        type: 'position',
        side: 'long',
        color: '#22c55e',
        fromTime: 1000,
        toTime: 2200,
        entryPrice: 1.082,
        stopLoss: 1.0805,
        takeProfit: 1.085,
        partialCloses: [
          { time: 1300, percent: 33.3 },
          { time: 1600, percent: 33.3 },
        ],
      };

      const res = evaluatePositionState(pos, baseCandles);
      expect(res).not.toBeNull();
      expect(res?.closedPercent).toBeCloseTo(66.6, 1);
      expect(res?.remainingPercent).toBeCloseTo(33.4, 1);
      expect(res?.partialCloses).toHaveLength(2);
      expect(res?.status).toBe('tp');
    });

    it('marks position as closed when partial closes reach 100%', () => {
      const pos: PositionDrawing = {
        id: 'pos-eval-full-partial',
        type: 'position',
        side: 'long',
        color: '#22c55e',
        fromTime: 1000,
        toTime: 2200,
        entryPrice: 1.082,
        stopLoss: 1.0805,
        takeProfit: 1.088,
        partialCloses: [
          { time: 1300, percent: 50 },
          { time: 1600, percent: 50 },
        ],
      };

      const res = evaluatePositionState(pos, baseCandles);
      expect(res).not.toBeNull();
      expect(res?.status).toBe('closed');
      expect(res?.closedPercent).toBe(100);
      expect(res?.remainingPercent).toBe(0);
      expect(res?.closedTime).toBe(1600);
      expect(res?.exitPrice).toBe(1.0818);
    });

    it('supports closing in multiple steps across 3+ steps via resolveChartDataAtStep', () => {
      const baseData: ForexChartData = {
        symbol: 'EUR/USD',
        defaultTimeframe: 'M5',
        timeframes: {
          M5: {
            candles: [baseCandles[0]!],
            drawings: [
              {
                id: 'pos-multi-step-cut',
                type: 'position',
                side: 'long',
                color: '#22c55e',
                fromTime: 1000,
                toTime: 2200,
                entryPrice: 1.082,
                stopLoss: 1.0805,
                takeProfit: 1.088,
              },
            ],
          },
        },
        steps: [
          {
            time: 1300,
            timeframes: {
              M5: {
                candles: [baseCandles[1]!],
                drawings: {
                  update: [
                    {
                      id: 'pos-multi-step-cut',
                      partialClosePercent: 25,
                      note: 'Cut 1 (25%)',
                    },
                  ],
                },
              },
            },
          },
          {
            time: 1600,
            timeframes: {
              M5: {
                candles: [baseCandles[2]!],
                drawings: {
                  update: [
                    {
                      id: 'pos-multi-step-cut',
                      partialClosePercent: 25,
                      note: 'Cut 2 (25%)',
                    },
                  ],
                },
              },
            },
          },
          {
            time: 1900,
            timeframes: {
              M5: {
                candles: [baseCandles[3]!],
                drawings: {
                  update: [
                    {
                      id: 'pos-multi-step-cut',
                      partialClosePercent: 25,
                      note: 'Cut 3 (25%)',
                    },
                  ],
                },
              },
            },
          },
        ],
      };

      const resolved = resolveChartDataAtStep(baseData, 3);
      const pos = resolved.timeframes.M5?.drawings?.[0] as PositionDrawing;
      const evaluated = evaluatePositionState(
        pos,
        resolved.timeframes.M5?.candles ?? [],
      );
      expect(evaluated?.partialCloses).toHaveLength(3);
      expect(evaluated?.closedPercent).toBe(75);
      expect(evaluated?.remainingPercent).toBe(25);
    });

    it('renders Closed 50% with diagonal P&L line, Remaining 50%, and keeps TP/SL boxes only after the cut', () => {
      const pos: PositionDrawing = {
        id: 'pos-render-partial',
        type: 'position',
        side: 'long',
        color: '#22c55e',
        fromTime: 1000,
        toTime: 2200,
        entryPrice: 1.082,
        stopLoss: 1.0805,
        takeProfit: 1.085,
        partialCloses: [{ time: 1300, percent: 50 }],
      };
      const wideTimeScale = {
        timeToCoordinate: vi.fn((t: unknown) => {
          const idx = baseCandles.findIndex((c) => c.time === Number(t));
          if (idx === -1) return null;
          return 60 + idx * 60;
        }),
      };
      const series = createMockSeries();
      const ctx = createMockContext();

      renderPosition(
        ctx as unknown as CanvasRenderingContext2D,
        pos,
        baseCandles,
        wideTimeScale as never,
        series as never,
        1000,
        false,
        'M5',
        { M5: 300 },
        'dark',
      );

      const texts = ctx.fillText.mock.calls.map((c) => String(c[0]));
      expect(texts.some((t) => t.includes('Closed 50% (+0.8R)'))).toBe(true);
      expect(texts.some((t) => t.includes('Remaining 50%'))).toBe(true);

      const xFill = 60;
      const xCut = 120;
      const yEntry = series.priceToCoordinate(1.082);
      const yCut = series.priceToCoordinate(1.0832);
      const yTp = series.priceToCoordinate(1.085);
      const ySl = series.priceToCoordinate(1.0805);

      const moveCalls = ctx.moveTo.mock.calls;
      const lineCalls = ctx.lineTo.mock.calls;
      const hasDiagonal = moveCalls.some(
        (m, idx) =>
          Math.abs(Number(m[0]) - xFill) < 1 &&
          Math.abs(Number(m[1]) - yEntry) < 1 &&
          Math.abs(Number(lineCalls[idx]?.[0]) - xCut) < 1 &&
          Math.abs(Number(lineCalls[idx]?.[1]) - yCut) < 1,
      );
      expect(hasDiagonal).toBe(true);

      const fullTpHeight = Math.abs(yTp - yEntry);
      const fullSlHeight = Math.abs(ySl - yEntry);
      const fullTpBeforeCut = ctx.fillRect.mock.calls.some(([x, , , h]) => {
        const rectX = Number(x);
        const rectH = Number(h);
        return rectX < xCut - 1 && Math.abs(rectH - fullTpHeight) < 1;
      });
      const fullSlBeforeCut = ctx.fillRect.mock.calls.some(([x, , , h]) => {
        const rectX = Number(x);
        const rectH = Number(h);
        return rectX < xCut - 1 && Math.abs(rectH - fullSlHeight) < 1;
      });
      expect(fullTpBeforeCut).toBe(false);
      expect(fullSlBeforeCut).toBe(true);
    });

    it('keeps TP side intact when partial close is taken on the SL side (loss)', () => {
      const pos: PositionDrawing = {
        id: 'pos-render-partial-sl-side',
        type: 'position',
        side: 'long',
        color: '#22c55e',
        fromTime: 1000,
        toTime: 2200,
        entryPrice: 1.082,
        stopLoss: 1.0805,
        takeProfit: 1.085,
        partialCloses: [{ time: 1300, percent: 50, price: 1.0812 }],
      };
      const wideTimeScale = {
        timeToCoordinate: vi.fn((t: unknown) => {
          const idx = baseCandles.findIndex((c) => c.time === Number(t));
          if (idx === -1) return null;
          return 60 + idx * 60;
        }),
      };
      const series = createMockSeries();
      const ctx = createMockContext();

      renderPosition(
        ctx as unknown as CanvasRenderingContext2D,
        pos,
        baseCandles,
        wideTimeScale as never,
        series as never,
        1000,
        false,
        'M5',
        { M5: 300 },
        'dark',
      );

      const texts = ctx.fillText.mock.calls.map((c) => String(c[0]));
      expect(texts.some((t) => t.startsWith('Closed 50% (-'))).toBe(true);
      expect(texts.some((t) => t.includes('Remaining 50%'))).toBe(true);

      const xFill = 60;
      const xCut = 120;
      const yEntry = series.priceToCoordinate(1.082);
      const yCut = series.priceToCoordinate(1.0812);
      const yTp = series.priceToCoordinate(1.085);
      const ySl = series.priceToCoordinate(1.0805);

      const moveCalls = ctx.moveTo.mock.calls;
      const lineCalls = ctx.lineTo.mock.calls;
      const hasDiagonal = moveCalls.some(
        (m, idx) =>
          Math.abs(Number(m[0]) - xFill) < 1 &&
          Math.abs(Number(m[1]) - yEntry) < 1 &&
          Math.abs(Number(lineCalls[idx]?.[0]) - xCut) < 1 &&
          Math.abs(Number(lineCalls[idx]?.[1]) - yCut) < 1,
      );
      expect(hasDiagonal).toBe(true);

      const fullTpHeight = Math.abs(yTp - yEntry);
      const fullSlHeight = Math.abs(ySl - yEntry);
      const fullTpBeforeCut = ctx.fillRect.mock.calls.some(([x, , , h]) => {
        const rectX = Number(x);
        const rectH = Number(h);
        return rectX < xCut - 1 && Math.abs(rectH - fullTpHeight) < 1;
      });
      const fullSlBeforeCut = ctx.fillRect.mock.calls.some(([x, , , h]) => {
        const rectX = Number(x);
        const rectH = Number(h);
        return rectX < xCut - 1 && Math.abs(rectH - fullSlHeight) < 1;
      });
      expect(fullTpBeforeCut).toBe(true);
      expect(fullSlBeforeCut).toBe(false);
    });

    it('renders two diagonal P&L lines, both Closed 33.3% labels, and Remaining 33.4% for 2 partial closes', () => {
      const pos: PositionDrawing = {
        id: 'pos-render-two-partials',
        type: 'position',
        side: 'long',
        color: '#22c55e',
        fromTime: 1000,
        toTime: 2200,
        entryPrice: 1.082,
        stopLoss: 1.0805,
        takeProfit: 1.085,
        partialCloses: [
          { time: 1300, percent: 33.3 },
          { time: 1600, percent: 33.3 },
        ],
      };
      const wideTimeScale = {
        timeToCoordinate: vi.fn((t: unknown) => {
          const idx = baseCandles.findIndex((c) => c.time === Number(t));
          if (idx === -1) return null;
          return 60 + idx * 60;
        }),
      };
      const series = createMockSeries();
      const ctx = createMockContext();

      renderPosition(
        ctx as unknown as CanvasRenderingContext2D,
        pos,
        baseCandles,
        wideTimeScale as never,
        series as never,
        1000,
        false,
        'M5',
        { M5: 300 },
        'dark',
      );

      const texts = ctx.fillText.mock.calls.map((c) => String(c[0]));
      const closedLabels = texts.filter((t) => t.startsWith('Closed 33.3%'));
      expect(closedLabels).toHaveLength(2);
      expect(texts.some((t) => t.includes('Remaining 33.4%'))).toBe(true);

      const xFill = 60;
      const yEntry = series.priceToCoordinate(1.082);
      const moveCalls = ctx.moveTo.mock.calls;
      const lineCalls = ctx.lineTo.mock.calls;
      const hasCut1Diag = moveCalls.some(
        (m, idx) =>
          Math.abs(Number(m[0]) - xFill) < 1 &&
          Math.abs(Number(m[1]) - yEntry) < 1 &&
          Math.abs(Number(lineCalls[idx]?.[0]) - 120) < 1,
      );
      const hasCut2Diag = moveCalls.some(
        (m, idx) =>
          Math.abs(Number(m[0]) - xFill) < 1 &&
          Math.abs(Number(m[1]) - yEntry) < 1 &&
          Math.abs(Number(lineCalls[idx]?.[0]) - 180) < 1,
      );
      expect(hasCut1Diag).toBe(true);
      expect(hasCut2Diag).toBe(true);
    });

    it('renders Closed 100% and CLOSED status with no TP/SL boxes when partial closes reach 100%', () => {
      const pos: PositionDrawing = {
        id: 'pos-render-full-partial',
        type: 'position',
        side: 'long',
        color: '#22c55e',
        fromTime: 1000,
        toTime: 2200,
        entryPrice: 1.082,
        stopLoss: 1.0805,
        takeProfit: 1.088,
        partialCloses: [
          { time: 1300, percent: 50 },
          { time: 1600, percent: 50 },
        ],
      };
      const wideTimeScale = {
        timeToCoordinate: vi.fn((t: unknown) => {
          const idx = baseCandles.findIndex((c) => c.time === Number(t));
          if (idx === -1) return null;
          return 60 + idx * 60;
        }),
      };
      const series = createMockSeries();
      const ctx = createMockContext();

      renderPosition(
        ctx as unknown as CanvasRenderingContext2D,
        pos,
        baseCandles,
        wideTimeScale as never,
        series as never,
        1000,
        false,
        'M5',
        { M5: 300 },
        'dark',
      );

      const texts = ctx.fillText.mock.calls.map((c) => String(c[0]));
      expect(texts.some((t) => t.includes('CLOSED'))).toBe(true);
      expect(texts.some((t) => t.includes('Closed 100%'))).toBe(true);
      expect(texts.some((t) => t.startsWith('Target:'))).toBe(false);
      expect(texts.some((t) => t.startsWith('Stop:'))).toBe(false);
    });
  });
});
