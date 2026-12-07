import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pako from 'pako';
import {
  getCaseDocumentTitle,
  DEFAULT_DOCUMENT_TITLE,
  shouldShowCaseSelector,
} from '../src/utils/titleService.js';
import { fetchCaseBundle } from '../src/utils/cloudCaseService.js';
import { type ChartCase } from '../src/types/chart.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const root = path.resolve(__dirname, '..');

describe('Case Title & Header Management', () => {
  describe('getCaseDocumentTitle helper function', () => {
    it('should return DEFAULT_DOCUMENT_TITLE when both caseItem and chartData are empty or null', () => {
      expect(getCaseDocumentTitle(null, null)).toBe(DEFAULT_DOCUMENT_TITLE);
      expect(getCaseDocumentTitle(undefined, undefined)).toBe(
        DEFAULT_DOCUMENT_TITLE,
      );
      expect(getCaseDocumentTitle({}, { symbol: '', timeframes: {} })).toBe(
        DEFAULT_DOCUMENT_TITLE,
      );
    });

    it('should fallback to chartData title or symbol when caseItem is missing', () => {
      expect(
        getCaseDocumentTitle(null, {
          symbol: '',
          title: 'Direct Chart Title',
          timeframes: {},
        }),
      ).toBe('Direct Chart Title');

      expect(
        getCaseDocumentTitle(null, {
          symbol: 'EUR/USD',
          timeframes: {},
        }),
      ).toBe('EUR/USD');
    });

    it('should format document title combining item title and overall case name when different', () => {
      const mockCase: Partial<ChartCase> = {
        title: 'Asian Liquidity Sweep & London Expansion',
        caseName: 'EUR/USD Market Structure',
        name: 'EUR/USD',
      };

      const result = getCaseDocumentTitle(mockCase);
      expect(result).toBe(
        'Asian Liquidity Sweep & London Expansion - EUR/USD Market Structure',
      );
    });

    it('should not duplicate when title and caseName are identical', () => {
      const mockCase: Partial<ChartCase> = {
        title: 'EUR/USD Breakout Study',
        caseName: 'EUR/USD Breakout Study',
        name: 'EUR/USD',
      };

      const result = getCaseDocumentTitle(mockCase);
      expect(result).toBe('EUR/USD Breakout Study');
    });

    it('should return title when caseName is missing', () => {
      const mockCase: Partial<ChartCase> = {
        title: 'Marubozu Breakout',
        name: 'GBP/USD',
      };

      const result = getCaseDocumentTitle(mockCase);
      expect(result).toBe('Marubozu Breakout');
    });

    it('should return caseName when title is missing', () => {
      const mockCase: Partial<ChartCase> = {
        caseName: 'Forex Majors Multi-Pair Analysis',
        name: 'EUR/USD',
      };

      const result = getCaseDocumentTitle(mockCase);
      expect(result).toBe('Forex Majors Multi-Pair Analysis');
    });

    it('should fallback to name when title and caseName are missing', () => {
      const mockCase: Partial<ChartCase> = {
        name: 'USD/JPY',
      };

      const result = getCaseDocumentTitle(mockCase);
      expect(result).toBe('USD/JPY');
    });
  });

  describe('shouldShowCaseSelector helper function', () => {
    it('should return false when there are 0 or 1 cases', () => {
      expect(shouldShowCaseSelector(0)).toBe(false);
      expect(shouldShowCaseSelector(1)).toBe(false);
    });

    it('should return true when there are 2 or more cases', () => {
      expect(shouldShowCaseSelector(2)).toBe(true);
      expect(shouldShowCaseSelector(5)).toBe(true);
    });
  });

  describe('fetchCaseBundle integration with caseName preservation', () => {
    const originalFetch = globalThis.fetch;

    beforeEach(() => {
      vi.restoreAllMocks();
    });

    afterEach(() => {
      globalThis.fetch = originalFetch;
    });

    it('should preserve overall case name from D1 in caseName property of each scenario item', async () => {
      const mockD1Case = {
        id: 'multi_study_1',
        name: 'Cặp tiền EURUSD ngày 28/11',
        title: 'EUR/USD Deep Dive Study',
      };

      const mockItems = [
        {
          id: 'scen_1',
          case_id: 'multi_study_1',
          r2_key: 'cases-data/scen_1.json.gz',
        },
        {
          id: 'scen_2',
          case_id: 'multi_study_1',
          r2_key: 'cases-data/scen_2.json.gz',
        },
      ];

      const chartData1 = {
        symbol: 'EUR/USD',
        title: 'Scenario 1: Bullish Breakout',
        timeframes: { H1: { candles: [], drawings: [] } },
      };
      const chartData2 = {
        symbol: 'EUR/USD',
        title: 'Scenario 2: Bearish Retest',
        timeframes: { H1: { candles: [], drawings: [] } },
      };

      const gz1 = pako.gzip(JSON.stringify(chartData1));
      const gz2 = pako.gzip(JSON.stringify(chartData2));

      globalThis.fetch = vi
        .fn()
        .mockImplementation(async (url: string, opts?: RequestInit) => {
          if (opts?.method === 'POST') {
            const body = JSON.parse(opts.body as string) as { sql: string };
            if (body.sql.includes('FROM cases WHERE id = ?')) {
              return {
                ok: true,
                status: 200,
                json: async () => ({
                  success: true,
                  result: [{ success: true, results: [mockD1Case] }],
                }),
              };
            }
            if (body.sql.includes('FROM case_items')) {
              return {
                ok: true,
                status: 200,
                json: async () => ({
                  success: true,
                  result: [{ success: true, results: mockItems }],
                }),
              };
            }
          }

          if (typeof url === 'string') {
            if (url.includes('scen_2')) {
              return {
                ok: true,
                status: 200,
                headers: new Headers({ 'content-type': 'application/gzip' }),
                arrayBuffer: async () => gz2.buffer,
              };
            }
            return {
              ok: true,
              status: 200,
              headers: new Headers({ 'content-type': 'application/gzip' }),
              arrayBuffer: async () => gz1.buffer,
            };
          }

          return { ok: false, status: 404 };
        });

      const bundle = await fetchCaseBundle('multi_study_1', {
        accountId: 'test-acc',
        d1DatabaseId: 'test-db',
        apiToken: 'test-token',
      });

      expect(bundle).toHaveLength(2);
      expect(bundle[0]?.caseName).toBe('EUR/USD Deep Dive Study');
      expect(bundle[0]?.title).toBe('Scenario 1: Bullish Breakout');
      expect(getCaseDocumentTitle(bundle[0])).toBe(
        'Scenario 1: Bullish Breakout - EUR/USD Deep Dive Study',
      );

      expect(bundle[1]?.caseName).toBe('EUR/USD Deep Dive Study');
      expect(bundle[1]?.title).toBe('Scenario 2: Bearish Retest');
      expect(getCaseDocumentTitle(bundle[1])).toBe(
        'Scenario 2: Bearish Retest - EUR/USD Deep Dive Study',
      );
    });

    it('should set caseName for fallback single R2 cases', async () => {
      const mockSingleData = {
        symbol: 'XAU/USD',
        title: 'Gold Daily Analysis',
        timeframes: { H1: { candles: [], drawings: [] } },
      };
      const compressed = pako.gzip(JSON.stringify(mockSingleData));

      globalThis.fetch = vi
        .fn()
        .mockImplementation(async (_url: string, opts?: RequestInit) => {
          if (opts?.method === 'POST') {
            return {
              ok: true,
              status: 200,
              json: async () => ({
                success: true,
                result: [{ success: true, results: [] }],
              }),
            };
          }
          return {
            ok: true,
            status: 200,
            headers: new Headers({ 'content-type': 'application/gzip' }),
            arrayBuffer: async () => compressed.buffer,
          };
        });

      const bundle = await fetchCaseBundle('gold_case', {
        accountId: 'test-acc',
        d1DatabaseId: 'test-db',
        apiToken: 'test-token',
      });

      expect(bundle).toHaveLength(1);
      expect(bundle[0]?.title).toBe('Gold Daily Analysis');
      expect(bundle[0]?.caseName).toBe('Gold Daily Analysis');
      expect(getCaseDocumentTitle(bundle[0])).toBe('Gold Daily Analysis');
    });
  });

  describe('Loading overlay with public GitHub repository link', () => {
    it('displays Loading... and a safe link to the public GitHub repository', () => {
      const appSource = fs.readFileSync(
        path.join(root, 'src', 'App.tsx'),
        'utf8',
      );
      const loadingStart = appSource.indexOf('{isLoadingCase && (');
      expect(loadingStart).toBeGreaterThan(-1);
      const loadingBlock = appSource.slice(loadingStart);

      expect(appSource).toContain('https://github.com/Tickmint/show-chart');
      expect(loadingBlock).toContain('Loading...');
      expect(loadingBlock).toContain('target="_blank"');
      expect(loadingBlock).toContain('rel="noopener noreferrer"');
    });
  });
});
