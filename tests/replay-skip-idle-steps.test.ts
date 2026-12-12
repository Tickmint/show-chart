import { describe, it, expect } from 'vitest';
import {
  isStepActiveForTimeframe,
  getNextActiveStep,
  getPrevActiveStep,
} from '../src/utils/replayService.js';
import { type Drawing, type ForexChartData } from '../src/types/chart.js';

const candle = (time: number) => ({
  time,
  open: 1,
  high: 2,
  low: 0.5,
  close: 1.5,
});

function fixture(): ForexChartData {
  return {
    timeframeUnits: { M15: 900, H1: 3600 },
    timeframes: {
      M15: { candles: [candle(0)], drawings: [] },
      H1: { candles: [], drawings: [] },
    },
    steps: [
      { id: 's1', timeframes: { M15: { candles: [candle(900)] } } },
      { id: 's2', timeframes: { M15: { candles: [candle(1800)] } } },
      {
        id: 's3',
        timeframes: {
          M15: { candles: [candle(2700)] },
          H1: { candles: [candle(0)] },
        },
      },
      { id: 's4', timeframes: { M15: { candles: [candle(3600)] } } },
      {
        id: 's5',
        timeframes: {
          M15: { candles: [candle(4500)] },
          H1: { drawings: { add: [{ id: 'h1-line', type: 'line' }] } },
        },
      },
      { id: 's6', timeframes: { M15: { candles: [candle(5400)] } } },
    ],
  } as unknown as ForexChartData;
}

describe('isStepActiveForTimeframe', () => {
  const data = fixture();
  const steps = data.steps ?? [];

  it('counts candles, drawings and candle updates of the same timeframe', () => {
    expect(isStepActiveForTimeframe(steps[0], 'M15', data.timeframeUnits)).toBe(
      true,
    );
    expect(isStepActiveForTimeframe(steps[0], 'H1', data.timeframeUnits)).toBe(
      false,
    );
    expect(isStepActiveForTimeframe(steps[2], 'H1', data.timeframeUnits)).toBe(
      true,
    );
    expect(
      isStepActiveForTimeframe(
        { timeframes: { H1: { candleUpdates: [{ time: 0 }] } } },
        'H1',
        data.timeframeUnits,
      ),
    ).toBe(true);
  });

  it('ignores empty patches and empty mutation lists', () => {
    expect(
      isStepActiveForTimeframe(
        {
          timeframes: {
            H1: { candles: [], drawings: { add: [], remove: [] } },
          },
        },
        'H1',
        data.timeframeUnits,
      ),
    ).toBe(false);
    expect(isStepActiveForTimeframe(undefined, 'H1')).toBe(false);
  });

  it('treats common drawings as a change on every timeframe', () => {
    expect(
      isStepActiveForTimeframe(
        { commonDrawings: { hide: ['zone-1'] } },
        'H1',
        data.timeframeUnits,
      ),
    ).toBe(true);
  });

  it('counts drawings of a higher timeframe on a lower one but not its candles', () => {
    expect(isStepActiveForTimeframe(steps[4], 'M15', data.timeframeUnits)).toBe(
      true,
    );
    expect(
      isStepActiveForTimeframe(
        { timeframes: { H1: { candles: [candle(0)] } } },
        'M15',
        data.timeframeUnits,
      ),
    ).toBe(false);
    expect(
      isStepActiveForTimeframe(
        {
          timeframes: {
            M15: { drawings: { add: [{ id: 'x' } as unknown as Drawing] } },
          },
        },
        'H1',
        data.timeframeUnits,
      ),
    ).toBe(false);
  });
});

describe('getNextActiveStep / getPrevActiveStep', () => {
  const data = fixture();

  it('jumps over idle steps of the viewed timeframe', () => {
    expect(getNextActiveStep(data, 0, 'H1')).toBe(3);
    expect(getNextActiveStep(data, 3, 'H1')).toBe(5);
    expect(getPrevActiveStep(data, 5, 'H1')).toBe(3);
    expect(getPrevActiveStep(data, 3, 'H1')).toBe(0);
  });

  it('goes to the last step when nothing changes any more', () => {
    expect(getNextActiveStep(data, 5, 'H1')).toBe(6);
    expect(getNextActiveStep(data, 6, 'H1')).toBe(6);
    const idle = {
      ...data,
      steps: [{ id: 'a' }, { id: 'b' }, { id: 'c' }],
    } as ForexChartData;
    expect(getNextActiveStep(idle, 0, 'H1')).toBe(3);
    expect(getPrevActiveStep(idle, 3, 'H1')).toBe(0);
  });

  it('moves one step at a time when every step changes the timeframe', () => {
    expect(getNextActiveStep(data, 0, 'M15')).toBe(1);
    expect(getNextActiveStep(data, 4, 'M15')).toBe(5);
    expect(getPrevActiveStep(data, 4, 'M15')).toBe(3);
  });

  it('clamps out of range indices', () => {
    expect(getNextActiveStep(data, -4, 'H1')).toBe(3);
    expect(getPrevActiveStep(data, 99, 'H1')).toBe(5);
    expect(getPrevActiveStep(data, 0, 'H1')).toBe(0);
    expect(getNextActiveStep(null, 0, 'H1')).toBe(0);
  });
});
