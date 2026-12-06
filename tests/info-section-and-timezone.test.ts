import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  computeChartTimeRange,
  formatDateTime,
  formatChartPrice,
  detectPricePrecision,
  getStandardizedInfoEntries,
  getSingleDeclaredTimeframe,
  shouldShowTimeframeSelector,
} from '../src/utils/chartInfoService.js';
import {
  parseChartFile,
  standardizeChartData,
} from '../src/utils/fileParser.js';
import { type ForexChartData } from '../src/types/chart.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const root = path.resolve(__dirname, '..');

describe('Chart Info Section & Timezone Verification', () => {
  describe('Test 1: formatDateTime in Local Time without GMT', () => {
    it('should format timestamp with minute/hour first and omit seconds by default', () => {
      const ts = 1791158400;
      const formattedWithSeconds = formatDateTime(ts, true);
      expect(formattedWithSeconds).toMatch(
        /^\d{2}:\d{2}:\d{2} \d{4}-\d{2}-\d{2}$/,
      );
      expect(formattedWithSeconds).not.toContain('GMT');
      expect(formattedWithSeconds).not.toContain('UTC');

      const formattedNoSeconds = formatDateTime(ts, false);
      expect(formattedNoSeconds).toMatch(/^\d{2}:\d{2} \d{4}-\d{2}-\d{2}$/);
      expect(formattedNoSeconds).not.toContain('GMT');

      const formattedDefault = formatDateTime(ts);
      expect(formattedDefault).toBe(formattedNoSeconds);
    });

    it('should handle invalid timestamps safely', () => {
      expect(formatDateTime(0)).toBe('');
      expect(formatDateTime(-1)).toBe('');
      expect(formatDateTime(NaN)).toBe('');
    });
  });

  describe('Test 2: computeChartTimeRange across multiple timeframes', () => {
    it('should deduce min time and max candle close time across timeframes', () => {
      const mockTimeframes = {
        M5: {
          candles: [
            { time: 1000, open: 1, high: 2, low: 1, close: 2 },
            { time: 1300, open: 2, high: 3, low: 2, close: 2.5 },
          ],
        },
        M1: {
          candles: [
            { time: 950, open: 1, high: 2, low: 0.9, close: 1.1 },
            { time: 1500, open: 2.5, high: 3, low: 2.4, close: 2.8 },
          ],
        },
      };

      const tfUnits = {
        M5: 300,
        M1: 60,
      };

      const range = computeChartTimeRange(mockTimeframes, tfUnits);
      expect(range).not.toBeNull();

      expect(range?.minTime).toBe(950);

      expect(range?.maxCloseTime).toBe(1600);
      expect(range?.totalCandles).toBe(4);
      expect(range?.range).toBe(`${range?.start} - ${range?.end}`);
      expect(range?.range).not.toContain('GMT');
    });

    it('should return null when timeframes is empty or invalid', () => {
      expect(computeChartTimeRange(undefined)).toBeNull();
      expect(computeChartTimeRange({})).toBeNull();
      expect(computeChartTimeRange({ M1: { candles: [] } })).toBeNull();
    });
  });

  describe('Test 3: Mandatory Time Range requirement in getStandardizedInfoEntries', () => {
    it('should ALWAYS include Time Range row even if chartData.info is empty', () => {
      const mockData: ForexChartData = {
        symbol: 'TEST/USD',
        timeframes: {
          M1: {
            candles: [
              { time: 1700000000, open: 1, high: 2, low: 1, close: 2 },
              { time: 1700000060, open: 2, high: 2.5, low: 1.9, close: 2.2 },
            ],
          },
        },
      };

      const entries = getStandardizedInfoEntries(mockData);
      expect(entries.length).toBe(2);
      expect(entries[0]?.key).toBe('Time Range');
      expect(entries[0]?.value).toMatch(
        /^\d{2}:\d{2} \d{4}-\d{2}-\d{2} - \d{2}:\d{2} \d{4}-\d{2}-\d{2}$/,
      );
      expect(entries[0]?.value).not.toContain('GMT');
      expect(entries[1]).toEqual({ key: 'Timeframe', value: 'M1' });
    });

    it('should filter out duplicate time range or timezone keys and format values cleanly', () => {
      const mockData: ForexChartData = {
        symbol: 'EUR/USD',
        info: {
          'Time Range': 'Precomputed value that should be excluded',
          Timezone: 'GMT+7',
          Strategy: 'Smart Money Concepts',
          'Risk / Reward': '1:3.5',
          'High Impact News': true,
          Sessions: ['Asian', 'London', 'New York'],
        },
        timeframes: {
          M5: {
            candles: [{ time: 1700000000, open: 1, high: 2, low: 1, close: 2 }],
          },
        },
      };

      const entries = getStandardizedInfoEntries(mockData);

      expect(entries[0]?.key).toBe('Time Range');
      expect(entries.some((e) => e.value.includes('Precomputed'))).toBe(false);
      expect(entries.some((e) => e.key.toLowerCase() === 'timezone')).toBe(
        false,
      );

      const strat = entries.find((e) => e.key === 'Strategy');
      expect(strat?.value).toBe('Smart Money Concepts');

      const rr = entries.find((e) => e.key === 'Risk / Reward');
      expect(rr?.value).toBe('1:3.5');

      const news = entries.find((e) => e.key === 'High Impact News');
      expect(news?.value).toBe('Yes');

      const sess = entries.find((e) => e.key === 'Sessions');
      expect(sess?.value).toBe('Asian, London, New York');
    });
  });

  describe('Test 4: Real Generated Test Datasets Verification', () => {
    it('should verify that EUR_USD_test_data.json.gz does not precompute time range and dynamically computes it', async () => {
      const gzPath = path.join(
        root,
        'tests',
        'fixtures',
        'EUR_USD_test_data.json.gz',
      );
      const fileBuffer = fs.readFileSync(gzPath);
      const file = new File([fileBuffer], 'EUR_USD_test_data.json.gz', {
        type: 'application/gzip',
      });

      const { data } = await parseChartFile(file);
      expect(data.symbol).toBe('EUR/USD');
      expect(data.info).toBeDefined();

      const rawInfo = data.info as Record<string, unknown>;

      expect(rawInfo['Time Range']).toBeUndefined();
      expect(rawInfo['Timezone']).toBeUndefined();
      expect(rawInfo.Strategy).toBe('Smart Money Concepts (SMC)');

      const timeRange = computeChartTimeRange(
        data.timeframes,
        data.timeframeUnits,
      );
      expect(timeRange).not.toBeNull();
      expect(timeRange?.minTime).toBe(1791158400);
      expect(timeRange?.maxCloseTime).toBe(1791230400);
      expect(timeRange?.totalCandles).toBe(2040);

      const standardized = getStandardizedInfoEntries(data);
      expect(standardized.length).toBe(5);
      expect(standardized[0]?.key).toBe('Time Range');
      expect(standardized[0]?.value).toBe(timeRange?.range);
      expect(standardized.some((e) => e.key.includes('GMT'))).toBe(false);
      expect(standardized.some((e) => e.value.includes('GMT'))).toBe(false);
    });
  });

  describe('Test 5: InfoPopover & LineItemsPopover Flat Style, Right Alignment & Hover Support', () => {
    it('should verify InfoPopover source file implements flat styling and hover handlers', () => {
      const infoPopoverPath = path.join(
        root,
        'src',
        'components',
        'Controls',
        'InfoPopover.tsx',
      );
      const source = fs.readFileSync(infoPopoverPath, 'utf8');

      expect(source).toContain('shadow-none');
      expect(source).toContain('w-[420px]');
      expect(source).toContain('onMouseEnter');
      expect(source).toContain('onMouseLeave');
      expect(source).toContain('right-0');
    });

    it('should verify LineItemsPopover source file implements flat styling and hover handlers', () => {
      const linePopoverPath = path.join(
        root,
        'src',
        'components',
        'Controls',
        'LineItemsPopover.tsx',
      );
      const source = fs.readFileSync(linePopoverPath, 'utf8');

      expect(source).toContain('shadow-none');
      expect(source).toContain('w-[360px]');
      expect(source).toContain('onMouseEnter');
      expect(source).toContain('onMouseLeave');
      expect(source).toContain('right-0');
      expect(source).toContain('sortedTimeframes.length === 1');
      expect(source).toContain('isSingleTimeframe');
    });
  });

  describe('Test 6: Formats Time Range omitting seconds and with minute/hour placed before date', () => {
    it('should format range as HH:mm YYYY-MM-DD - HH:mm YYYY-MM-DD without seconds', () => {
      const date1 = new Date(2026, 9, 5, 7, 0, 0);
      const ts1 = Math.floor(date1.getTime() / 1000);

      const date2 = new Date(2026, 9, 6, 3, 0, 0);
      const ts2 = Math.floor(date2.getTime() / 1000);

      const mockData: ForexChartData = {
        symbol: 'EUR/USD',
        timeframes: {
          H1: {
            candles: [
              { time: ts1, open: 1.1, high: 1.2, low: 1.0, close: 1.15 },

              {
                time: ts2 - 3600,
                open: 1.15,
                high: 1.25,
                low: 1.1,
                close: 1.2,
              },
            ],
          },
        },
        timeframeUnits: {
          H1: 3600,
        },
      };

      const range = computeChartTimeRange(
        mockData.timeframes,
        mockData.timeframeUnits,
      );
      expect(range).not.toBeNull();
      expect(range?.start).toBe('07:00 2026-10-05');
      expect(range?.end).toBe('03:00 2026-10-06');
      expect(range?.range).toBe('07:00 2026-10-05 - 03:00 2026-10-06');

      const entries = getStandardizedInfoEntries(mockData);
      expect(entries[0]?.key).toBe('Time Range');
      expect(entries[0]?.value).toBe('07:00 2026-10-05 - 03:00 2026-10-06');
    });
  });

  describe('formatChartPrice', () => {
    it('should preserve fixed decimal places matching the specified precision', () => {
      expect(formatChartPrice(2678)).toBe('2678.00');
      expect(formatChartPrice(2670)).toBe('2670.00');
      expect(formatChartPrice(1.0)).toBe('1.00');
      expect(formatChartPrice(1.1)).toBe('1.10');
      expect(formatChartPrice(2645.28)).toBe('2645.28');
      expect(formatChartPrice(1.085, 5)).toBe('1.08500');
      expect(formatChartPrice(1.08, 6)).toBe('1.080000');
      expect(formatChartPrice(1.074931, 6)).toBe('1.074931');
      expect(formatChartPrice(100, 0)).toBe('100');
      expect(formatChartPrice(0.00001234, 8)).toBe('0.00001234');
    });

    it('should support optional minDecimals smaller than decimals', () => {
      expect(formatChartPrice(1.085, 5, 2)).toBe('1.085');
      expect(formatChartPrice(1.0854, 5, 2)).toBe('1.0854');
      expect(formatChartPrice(1.08543, 5, 2)).toBe('1.08543');
      expect(formatChartPrice(1.1, 5, 2)).toBe('1.10');
    });

    it('should clean floating-point noise', () => {
      expect(formatChartPrice(2645.2800000000002, 2)).toBe('2645.28');
      expect(formatChartPrice(2678.0000000000005, 2)).toBe('2678.00');
    });

    it('should handle zero, negative zero, and non-finite inputs', () => {
      expect(formatChartPrice(0)).toBe('0.00');
      expect(formatChartPrice(-0)).toBe('0.00');
      expect(formatChartPrice(-0, 0)).toBe('0');
      expect(formatChartPrice(-0.0000001, 5)).toBe('0.00000');
      expect(formatChartPrice(-0.0000001, 0)).toBe('0');
      expect(formatChartPrice(Number.NaN)).toBe('');
      expect(formatChartPrice(Number.POSITIVE_INFINITY)).toBe('');
    });
  });

  describe('detectPricePrecision', () => {
    it('should return 0 for empty or whole-number candles', () => {
      expect(detectPricePrecision([])).toBe(0);
      expect(
        detectPricePrecision([
          { time: 1700000000, open: 100, high: 110, low: 95, close: 105 },
        ]),
      ).toBe(0);
    });

    it('should return 1 for 1-decimal candles', () => {
      expect(
        detectPricePrecision([
          { time: 1700000000, open: 100.5, high: 101, low: 99.5, close: 100 },
        ]),
      ).toBe(1);
    });

    it('should return 2 for 2-decimal instruments like BTC and Gold including FP noise', () => {
      expect(
        detectPricePrecision([
          {
            time: 1700000000,
            open: 97400,
            high: 97450.5,
            low: 94733.49,
            close: 95000.1,
          },
          {
            time: 1700000300,
            open: 2645.2800000000002,
            high: 2650,
            low: 2632.75,
            close: 2640,
          },
        ]),
      ).toBe(2);
    });

    it('should return 3 for 3-decimal JPY pairs and ignore trailing zeros', () => {
      expect(
        detectPricePrecision([
          {
            time: 1700000000,
            open: 150.123,
            high: 150.5,
            low: 150.1,
            close: 150.25,
          },
          {
            time: 1700000300,
            open: 1.085,
            high: 1.09,
            low: 1.08,
            close: 1.085,
          },
        ]),
      ).toBe(3);
    });

    it('should return 5 for 5-decimal Forex pairs', () => {
      expect(
        detectPricePrecision([
          {
            time: 1700000000,
            open: 1.085,
            high: 1.0861,
            low: 1.0842,
            close: 1.08543,
          },
        ]),
      ).toBe(5);
    });

    it('should return 6 for 6-decimal candles and 8 for 8-decimal candles', () => {
      expect(
        detectPricePrecision([
          {
            time: 1700000000,
            open: 1.074931,
            high: 1.0855,
            low: 1.0725,
            close: 1.08,
          },
        ]),
      ).toBe(6);
      expect(
        detectPricePrecision([
          {
            time: 1700000000,
            open: 0.001234,
            high: 0.0013,
            low: 0.0012,
            close: 0.00125,
          },
        ]),
      ).toBe(6);
      expect(
        detectPricePrecision([
          {
            time: 1700000000,
            open: 0.00001234,
            high: 0.000013,
            low: 0.000012,
            close: 0.0000125,
          },
        ]),
      ).toBe(8);
    });
  });

  describe('Single Timeframe Info Row & Selector Visibility', () => {
    it('shows Timeframe row on 1 line when a single timeframe is explicitly declared and deduplicates manual Timeframe', () => {
      const data = standardizeChartData({
        symbol: 'EUR/USD',
        info: {
          Timeframe: 'Custom duplicate',
          Strategy: 'ICT',
        },
        timeframes: {
          M5: {
            candles: [
              { time: 1700000000, open: 1.1, high: 1.2, low: 1.0, close: 1.15 },
            ],
          },
        },
      });

      expect(data.hasExplicitTimeframe).toBe(true);
      expect(getSingleDeclaredTimeframe(data)).toBe('M5');

      const entries = getStandardizedInfoEntries(data);
      const tfEntries = entries.filter((e) => e.key === 'Timeframe');
      expect(tfEntries).toEqual([{ key: 'Timeframe', value: 'M5' }]);
      expect(entries.some((e) => e.value === 'Custom duplicate')).toBe(false);
    });

    it('omits Timeframe row when timeframe is not explicitly declared (top-level candles shorthand)', () => {
      const data = standardizeChartData({
        symbol: 'EUR/USD',
        candles: [
          { time: 1700000000, open: 1.1, high: 1.2, low: 1.0, close: 1.15 },
        ],
      });

      expect(data.hasExplicitTimeframe).toBe(false);
      expect(getSingleDeclaredTimeframe(data)).toBeNull();

      const entries = getStandardizedInfoEntries(data);
      expect(entries.some((e) => e.key === 'Timeframe')).toBe(false);
    });

    it('omits auto Timeframe row when multiple timeframes exist', () => {
      const data = standardizeChartData({
        symbol: 'EUR/USD',
        timeframes: {
          M5: {
            candles: [
              { time: 1700000000, open: 1.1, high: 1.2, low: 1.0, close: 1.15 },
            ],
          },
          M1: {
            candles: [
              { time: 1700000000, open: 1.1, high: 1.2, low: 1.0, close: 1.15 },
            ],
          },
        },
      });

      expect(getSingleDeclaredTimeframe(data)).toBeNull();
      const entries = getStandardizedInfoEntries(data);
      expect(entries.some((e) => e.key === 'Timeframe')).toBe(false);
    });

    it('hides timeframe selector bar when 0 or 1 timeframe exists and shows when > 1', () => {
      expect(shouldShowTimeframeSelector(0)).toBe(false);
      expect(shouldShowTimeframeSelector(1)).toBe(false);
      expect(shouldShowTimeframeSelector(2)).toBe(true);

      const appSource = fs.readFileSync(
        path.join(root, 'src', 'App.tsx'),
        'utf8',
      );
      expect(appSource).toContain(
        'shouldShowTimeframeSelector(availableTimeframes.length)',
      );
    });
  });
});
