import { describe, it, expect, vi } from 'vitest';
import {
  MIN_BAR_SPACING,
  MAX_BAR_SPACING,
  DEFAULT_BAR_SPACING,
  DEFAULT_RIGHT_OFFSET,
  DEFAULT_SCALE_MARGINS,
  computeDefaultViewport,
  computeReplayFollowRange,
} from '../src/utils/chartViewportService.js';
import {
  renderCandleLabels,
  computePoiTextLayout,
} from '../src/utils/canvasDrawing.js';
import { evaluatePositionState } from '../src/utils/positionService.js';
import { resolveChartDataAtStep } from '../src/utils/replayService.js';
import type {
  Candle,
  ForexChartData,
  PositionDrawing,
} from '../src/types/chart.js';

function createMockCtx() {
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
    shadowColor: '',
    shadowBlur: 0,
    shadowOffsetY: 0,
  };
}

describe('Chart Minimum Bar Spacing, Default Viewport & M1 Render Performance', () => {
  it('enforces TradingView-like minBarSpacing=4 and avoids squeezing 1,200 M1 candles into one screen', () => {
    expect(MIN_BAR_SPACING).toBe(4);
    expect(MAX_BAR_SPACING).toBe(85);
    expect(DEFAULT_BAR_SPACING).toBe(11);

    const smallView = computeDefaultViewport(30, 1200);
    expect(smallView.minBarSpacing).toBe(4);
    expect(smallView.barSpacing).toBeGreaterThanOrEqual(16);
    expect(smallView.to - smallView.from).toBeGreaterThanOrEqual(30);

    const m1View = computeDefaultViewport(1200, 1200);
    expect(m1View.minBarSpacing).toBe(4);
    expect(m1View.barSpacing).toBe(11);
    expect(m1View.to).toBe(1199 + DEFAULT_RIGHT_OFFSET);
    expect(m1View.to - m1View.from).toBe(Math.floor(1200 / 11));
    expect(m1View.to - m1View.from).toBeLessThan(150);
  });

  it('maintains TradingView-style vertical margins and right-side breathing room during replay playback', () => {
    expect(DEFAULT_SCALE_MARGINS.top).toBeGreaterThanOrEqual(0.15);
    expect(DEFAULT_SCALE_MARGINS.bottom).toBeGreaterThanOrEqual(0.15);

    const follow = computeReplayFollowRange({ from: 100, to: 210 }, 195, 198);
    expect(follow.to - follow.from).toBe(110);
    expect(follow.to).toBeGreaterThanOrEqual(197 + DEFAULT_RIGHT_OFFSET);

    const historyRange = { from: 10, to: 110 };
    const preserved = computeReplayFollowRange(historyRange, 250, 253);
    expect(preserved).toEqual(historyRange);

    const snappedOnPlay = computeReplayFollowRange(
      historyRange,
      250,
      253,
      true,
    );
    expect(snappedOnPlay.to - snappedOnPlay.from).toBe(100);
    expect(snappedOnPlay.to).toBeGreaterThanOrEqual(252 + DEFAULT_RIGHT_OFFSET);

    const snappedSameCount = computeReplayFollowRange(
      historyRange,
      250,
      250,
      true,
    );
    expect(snappedSameCount.to - snappedSameCount.from).toBe(100);
    expect(snappedSameCount.to).toBeGreaterThanOrEqual(
      249 + DEFAULT_RIGHT_OFFSET,
    );
  });

  it('culls off-screen candles and precomputes coordinates in renderCandleLabels for 1,200 M1 candles', () => {
    const candles: Candle[] = Array.from({ length: 1200 }, (_, i) => ({
      time: 1700000000 + i * 60,
      open: 1.08 + (i % 10) * 0.0001,
      high: 1.0815 + (i % 10) * 0.0001,
      low: 1.079 + (i % 10) * 0.0001,
      close: 1.0805 + (i % 10) * 0.0001,
      ...(i >= 1060 && i < 1070
        ? {
            labels: [
              {
                id: `lbl-${i}`,
                text: `BOS ${i}`,
                position: 'above' as const,
                visible: true,
              },
            ],
          }
        : {}),
    }));

    const timeByVal = new Map<number, number>();
    candles.forEach((c, idx) => timeByVal.set(c.time, idx));

    const timeToCoordinate = vi.fn((t: unknown) => {
      const idx = timeByVal.get(Number(t));
      if (idx === undefined) return null;
      return (idx - 1050) * 9;
    });

    const mockTimeScale = {
      timeToCoordinate,
      getVisibleLogicalRange: vi.fn(() => ({ from: 1050, to: 1180 })),
    };

    const mockSeries = {
      priceToCoordinate: vi.fn((p: number) => 400 - (p - 1.08) * 10000),
    };

    const ctx = createMockCtx();
    renderCandleLabels(
      ctx as unknown as CanvasRenderingContext2D,
      candles,
      mockTimeScale as never,
      mockSeries as never,
      1200,
      600,
      true,
      'dark',
    );

    expect(timeToCoordinate.mock.calls.length).toBeLessThan(2000);
    expect(ctx.fillText.mock.calls.length).toBeGreaterThan(0);
  });

  it('memoizes evaluatePositionState for repeated calls with the same drawing and candle array', () => {
    const candles: Candle[] = Array.from({ length: 500 }, (_, i) => ({
      time: 1000 + i * 60,
      open: 1.082,
      high: 1.084,
      low: 1.08,
      close: 1.083,
    }));

    const pos: PositionDrawing = {
      id: 'memo-pos',
      type: 'position',
      side: 'long',
      color: '#089981',
      fromTime: 1000,
      toTime: 1000 + 499 * 60,
      entryPrice: 1.082,
      stopLoss: 1.079,
      takeProfit: 1.086,
    };

    const first = evaluatePositionState(pos, candles, 'M1', { M1: 60 });
    const second = evaluatePositionState(pos, candles, 'M1', { M1: 60 });
    expect(first).not.toBeNull();
    expect(second).toBe(first);
  });

  it('culls and precomputes coordinates in computePoiTextLayout on 1,200 M1 candles', () => {
    const candles: Candle[] = Array.from({ length: 1200 }, (_, i) => ({
      time: 1700000000 + i * 60,
      open: 1.08 + (i % 8) * 0.0001,
      high: 1.0815 + (i % 8) * 0.0001,
      low: 1.079 + (i % 8) * 0.0001,
      close: 1.0805 + (i % 8) * 0.0001,
    }));

    const timeByVal = new Map<number, number>();
    candles.forEach((c, idx) => timeByVal.set(c.time, idx));

    const timeToCoordinate = vi.fn((t: unknown) => {
      const idx = timeByVal.get(Number(t));
      if (idx === undefined) return null;
      return (idx - 1050) * 9;
    });

    const mockTimeScale = {
      timeToCoordinate,
      getVisibleLogicalRange: vi.fn(() => ({ from: 1050, to: 1180 })),
    };

    const mockSeries = {
      priceToCoordinate: vi.fn((p: number) => 400 - (p - 1.08) * 10000),
    };

    const layout = computePoiTextLayout({
      text: 'M1 - POI (Infinite)',
      boxLeft: 50,
      boxRight: 1180,
      boxTop: 280,
      boxBottom: 310,
      midY: 295,
      candles,
      timeScale: mockTimeScale as never,
      series: mockSeries as never,
      measureTextWidth: (s: string) => s.length * 6.5,
    });

    expect(layout.visible).toBe(true);
    expect(timeToCoordinate.mock.calls.length).toBeLessThan(300);
  });

  it('incrementally resolves replay steps with identical results to direct jump', () => {
    const baseCandles: Candle[] = Array.from({ length: 1200 }, (_, i) => ({
      time: 1700000000 + i * 60,
      open: 1.08,
      high: 1.082,
      low: 1.078,
      close: 1.081,
    }));

    const steps = Array.from({ length: 60 }, (_, idx) => {
      const t = 1700000000 + (1200 + idx) * 60;
      return {
        id: `step-${idx + 1}`,
        time: t,
        timeframes: {
          M1: {
            candles: [
              {
                time: t,
                open: 1.081 + idx * 0.0001,
                high: 1.083 + idx * 0.0001,
                low: 1.08 + idx * 0.0001,
                close: 1.082 + idx * 0.0001,
              },
            ],
          },
        },
      };
    });

    const chartData: ForexChartData = {
      symbol: 'EUR/USD',
      timeframeUnits: { M1: 60 },
      timeframes: {
        M1: { candles: baseCandles, drawings: [] },
      },
      steps,
    };

    for (let s = 1; s <= 60; s++) {
      const snap = resolveChartDataAtStep(chartData, s);
      expect(snap.timeframes.M1?.candles.length).toBe(1200 + s);
    }

    const seq60 = resolveChartDataAtStep(chartData, 60);
    const directData: ForexChartData = {
      ...chartData,
      timeframes: {
        M1: { candles: [...baseCandles], drawings: [] },
      },
    };
    const direct60 = resolveChartDataAtStep(directData, 60);
    expect(seq60.timeframes.M1?.candles).toEqual(
      direct60.timeframes.M1?.candles,
    );
  });
});
