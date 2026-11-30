import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  computeChartTimeRange,
  formatDateTime,
  getStandardizedInfoEntries,
} from '../src/utils/chartInfoService.js';
import { parseChartFile } from '../src/utils/fileParser.js';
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
      expect(entries.length).toBe(1);
      expect(entries[0]?.key).toBe('Time Range');
      expect(entries[0]?.value).toMatch(
        /^\d{2}:\d{2} \d{4}-\d{2}-\d{2} - \d{2}:\d{2} \d{4}-\d{2}-\d{2}$/,
      );
      expect(entries[0]?.value).not.toContain('GMT');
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
      const gzPath = path.join(root, 'test_data', 'EUR_USD_test_data.json.gz');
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
});
