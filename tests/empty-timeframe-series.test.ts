import { describe, it, expect } from 'vitest';
import {
  EMPTY_SERIES_STATE,
  planCandleSeriesUpdate,
} from '../src/utils/chartViewportService.js';
import { type Candle } from '../src/types/chart.js';

const bar = (time: number): Candle => ({
  time,
  open: 1,
  high: 2,
  low: 0.5,
  close: 1.5,
});

const m15 = [bar(0), bar(900)];
const drawn = { count: 2, firstTime: 0, lastTime: 900 };

describe('planCandleSeriesUpdate', () => {
  it('clears the series when the viewed timeframe has no candles', () => {
    expect(planCandleSeriesUpdate(drawn, [], false)).toEqual({
      mode: 'clear',
      next: EMPTY_SERIES_STATE,
    });
    expect(planCandleSeriesUpdate(drawn, [], true).mode).toBe('clear');
  });

  it('does nothing when an empty series stays empty', () => {
    expect(planCandleSeriesUpdate(EMPTY_SERIES_STATE, [], true).mode).toBe(
      'none',
    );
  });

  it('replaces the data after switching from an empty timeframe', () => {
    expect(planCandleSeriesUpdate(EMPTY_SERIES_STATE, m15, true)).toEqual({
      mode: 'replace',
      next: drawn,
    });
  });

  it('updates incrementally only for the same viewport growing forward', () => {
    expect(planCandleSeriesUpdate(drawn, [...m15, bar(1800)], true).mode).toBe(
      'incremental',
    );
    expect(planCandleSeriesUpdate(drawn, [...m15, bar(1800)], false).mode).toBe(
      'replace',
    );
    expect(planCandleSeriesUpdate(drawn, [bar(3600)], true).mode).toBe(
      'replace',
    );
  });
});
