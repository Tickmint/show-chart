import { describe, it, expect } from 'vitest';
import {
  decodeCandlesDelta,
  standardizeChartData,
} from '../src/utils/fileParser.js';

describe('candlesDelta decoding in show-chart viewer', () => {
  it('decodes 5-decimal Forex, 2-decimal Gold, and sparse extra fields (pois/labels/news) accurately', () => {
    const forexPayload = {
      s: 100000,
      t: [1700000000, 300],
      o: [108512, 0],
      h: [93, 67],
      l: [23, 76],
      c: [65, -44],
      e: {
        '0': {
          news: [{ title: 'CPI Release', impact: 'high' }],
        },
        '1': {
          labels: [{ text: 'BOS', position: 'above' }],
        },
      },
    };

    const decodedForex = decodeCandlesDelta(forexPayload);
    expect(decodedForex).toEqual([
      {
        time: 1700000000,
        open: 1.08512,
        high: 1.08605,
        low: 1.08489,
        close: 1.08577,
        news: [{ title: 'CPI Release', impact: 'high' }],
      },
      {
        time: 1700000300,
        open: 1.08577,
        high: 1.08644,
        low: 1.08501,
        close: 1.08533,
        labels: [{ text: 'BOS', position: 'above' }],
      },
    ]);

    const goldPayload = {
      s: 100,
      t: [1700000000, 300],
      o: [265025, 0],
      h: [555, 654],
      l: [215, 240],
      c: [320, 467],
    };

    const decodedGold = decodeCandlesDelta(goldPayload);
    expect(decodedGold).toEqual([
      {
        time: 1700000000,
        open: 2650.25,
        high: 2655.8,
        low: 2648.1,
        close: 2653.45,
      },
      {
        time: 1700000300,
        open: 2653.45,
        high: 2659.99,
        low: 2651.05,
        close: 2658.12,
      },
    ]);
  });

  it('standardizeChartData decodes timeframes.M5.candlesDelta and preserves legacy candles', () => {
    const chartWithDelta = {
      symbol: 'EUR/USD',
      title: 'Delta Case',
      timeframes: {
        M5: {
          candlesDelta: {
            s: 100000,
            t: [1700000000, 300],
            o: [108500, 0],
            h: [100, 80],
            l: [50, 40],
            c: [50, -30],
            e: {
              '0': {
                pois: [{ topPrice: 1.086, bottomPrice: 1.085, text: 'POI' }],
              },
            },
          },
          drawings: [],
        },
        M15: {
          candles: [
            {
              time: 1700000000,
              open: 1.085,
              high: 1.086,
              low: 1.0845,
              close: 1.0855,
            },
          ],
          drawings: [],
        },
      },
    };

    const standardized = standardizeChartData(chartWithDelta);
    expect(standardized.timeframes.M5?.candles).toHaveLength(2);
    expect(standardized.timeframes.M5?.candles[0]).toMatchObject({
      time: 1700000000,
      open: 1.085,
      high: 1.086,
      low: 1.0845,
      close: 1.0855,
    });
    expect(standardized.timeframes.M5?.candles[1]).toMatchObject({
      time: 1700000300,
      open: 1.0855,
      high: 1.0863,
      low: 1.0851,
      close: 1.0852,
    });
    expect(standardized.timeframes.M15?.candles).toHaveLength(1);
  });
});
