import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import pako from 'pako';
import {
  queryD1,
  fetchCaseWithItemsFromD1,
  fetchAllCasesFromD1,
} from '../src/utils/d1DatabaseService.js';
import {
  fetchCaseBundle,
  fetchCaseManifest,
} from '../src/utils/cloudCaseService.js';

describe('Cloudflare D1 Database Service & Multi-Scenario Bundle Loading', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  describe('queryD1', () => {
    it('should throw an error if accountId or d1DatabaseId is missing', async () => {
      await expect(
        queryD1('SELECT * FROM cases', [], {
          accountId: '',
          d1DatabaseId: '',
        }),
      ).rejects.toThrow('Cloudflare Account ID or D1 Database ID is missing.');
    });

    it('should throw an error if API token is missing', async () => {
      await expect(
        queryD1('SELECT * FROM cases', [], {
          accountId: 'acc-123',
          d1DatabaseId: 'db-123',
          apiToken: '',
        }),
      ).rejects.toThrow('Cloudflare API Token is missing.');
    });

    it('should send POST request with SQL query, params and authorization header', async () => {
      const mockRows = [{ id: 'case-1', name: 'EUR/USD Setup' }];
      const fetchMock = vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          success: true,
          result: [
            {
              success: true,
              results: mockRows,
            },
          ],
        }),
      } as unknown as Response);

      globalThis.fetch = fetchMock;

      const rows = await queryD1<{ id: string; name: string }>(
        'SELECT id, name FROM cases WHERE id = ?',
        ['case-1'],
        {
          accountId: 'acc-123',
          d1DatabaseId: 'db-456',
          apiToken: 'token-xyz',
        },
      );

      expect(rows).toEqual(mockRows);
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/cloudflare/accounts/acc-123/d1/database/db-456/query',
        {
          method: 'POST',
          headers: {
            Authorization: 'Bearer token-xyz',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            sql: 'SELECT id, name FROM cases WHERE id = ?',
            params: ['case-1'],
          }),
        },
      );
    });

    it('should throw error when D1 API returns success: false', async () => {
      globalThis.fetch = vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          success: false,
          errors: [{ code: 1000, message: 'no such table: cases' }],
        }),
      } as unknown as Response);

      await expect(
        queryD1('SELECT * FROM cases', [], {
          accountId: 'acc-123',
          d1DatabaseId: 'db-456',
          apiToken: 'token-xyz',
        }),
      ).rejects.toThrow('D1 query execution error: no such table: cases');
    });

    it('calls same-origin /api/cloudflare/d1/query without Authorization header when customConfig is omitted', async () => {
      const mockRows = [{ id: 'case-1', name: 'EUR/USD Setup' }];
      const fetchMock = vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          success: true,
          result: [{ success: true, results: mockRows }],
        }),
      } as unknown as Response);
      globalThis.fetch = fetchMock;

      const rows = await queryD1<{ id: string; name: string }>(
        'SELECT id, name FROM cases WHERE id = ?',
        ['case-1'],
      );

      expect(rows).toEqual(mockRows);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(fetchMock).toHaveBeenCalledWith('/api/cloudflare/d1/query', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          sql: 'SELECT id, name FROM cases WHERE id = ?',
          params: ['case-1'],
        }),
      });
    });
  });

  describe('fetchCaseWithItemsFromD1', () => {
    it('should query cases and case_items, returning combined case with items', async () => {
      const mockCase = {
        id: 'study-1',
        name: 'Forex Majors Study',
        title: 'Forex Majors Multi-Pair Analysis',
        description: 'Comprehensive Study',
        group_name: 'Forex Majors',
      };

      const mockItems = [
        {
          id: 'item-1',
          case_id: 'study-1',
          name: 'EUR/USD',
          title: 'EUR/USD Scenario',
          order_index: 1,
          r2_key: 'cases-data/EUR_USD.json.gz',
        },
        {
          id: 'item-2',
          case_id: 'study-1',
          name: 'GBP/USD',
          title: 'GBP/USD Scenario',
          order_index: 2,
          r2_key: 'cases-data/GBP_USD.json.gz',
        },
      ];

      let callCount = 0;
      globalThis.fetch = vi
        .fn()
        .mockImplementation(async (_url: string, opts: RequestInit) => {
          callCount++;
          const parsed = JSON.parse(opts.body as string);
          if (parsed.sql.includes('FROM cases WHERE id = ?')) {
            return {
              ok: true,
              status: 200,
              json: async () => ({
                success: true,
                result: [{ success: true, results: [mockCase] }],
              }),
            };
          }
          if (parsed.sql.includes('FROM case_items')) {
            return {
              ok: true,
              status: 200,
              json: async () => ({
                success: true,
                result: [{ success: true, results: mockItems }],
              }),
            };
          }
          return { ok: false, status: 400 };
        });

      const res = await fetchCaseWithItemsFromD1('study-1', {
        accountId: 'acc-123',
        d1DatabaseId: 'db-456',
        apiToken: 'token-xyz',
      });

      expect(callCount).toBe(2);
      expect(res).not.toBeNull();
      expect(res?.id).toBe('study-1');
      expect(res?.name).toBe('Forex Majors Study');
      expect(res?.items.length).toBe(2);
      expect(res?.items[0]?.id).toBe('item-1');
      expect(res?.items[0]?.title).toBe('EUR/USD Scenario');
      expect(res?.items[1]?.id).toBe('item-2');
      expect(res?.items[1]?.title).toBe('GBP/USD Scenario');
    });

    it('should return null if case is not found in D1', async () => {
      globalThis.fetch = vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          success: true,
          result: [{ success: true, results: [] }],
        }),
      } as unknown as Response);

      const res = await fetchCaseWithItemsFromD1('unknown-case', {
        accountId: 'acc-123',
        d1DatabaseId: 'db-456',
        apiToken: 'token-xyz',
      });

      expect(res).toBeNull();
    });

    it('should fallback to category AS group_name and case_scenarios when schema is legacy', async () => {
      const legacyCase = {
        id: 'legacy-study',
        name: 'Legacy Case',
        title: 'Legacy Title',
        group_name: 'Majors',
      };
      const legacyScenarios = [
        {
          id: 'scen-legacy-1',
          case_id: 'legacy-study',
          name: 'EUR/USD',
          title: 'Scenario 1',
          group_name: null,
          order_index: 0,
          r2_key: 'cases-data/EUR_USD.json.gz',
        },
      ];

      globalThis.fetch = vi
        .fn()
        .mockImplementation(async (_url: string, opts: RequestInit) => {
          const parsed = JSON.parse(opts.body as string) as { sql: string };
          if (parsed.sql.includes('category AS group_name')) {
            return {
              ok: true,
              status: 200,
              json: async () => ({
                success: true,
                result: [{ success: true, results: [legacyCase] }],
              }),
            };
          }
          if (parsed.sql.includes('FROM cases WHERE id = ?')) {
            return {
              ok: false,
              status: 400,
            };
          }
          if (parsed.sql.includes('FROM case_items')) {
            return {
              ok: false,
              status: 400,
            };
          }
          if (parsed.sql.includes('FROM case_scenarios WHERE case_id = ?')) {
            return {
              ok: true,
              status: 200,
              json: async () => ({
                success: true,
                result: [{ success: true, results: legacyScenarios }],
              }),
            };
          }
          return { ok: false, status: 400 };
        });

      const res = await fetchCaseWithItemsFromD1('legacy-study', {
        accountId: 'acc-123',
        d1DatabaseId: 'db-456',
        apiToken: 'token-xyz',
      });

      expect(res).not.toBeNull();
      expect(res?.group_name).toBe('Majors');
      expect(res?.items).toHaveLength(1);
      expect(res?.items[0]?.id).toBe('scen-legacy-1');
    });

    it('should fallback to case_scenarios when case_items table exists but returns empty', async () => {
      const mockCase = {
        id: 'empty-items-study',
        name: 'Empty Items Case',
        group_name: 'General',
      };
      const fallbackScenarios = [
        {
          id: 'scen-fallback-1',
          case_id: 'empty-items-study',
          name: 'GBP/USD',
          order_index: 0,
          r2_key: 'cases-data/GBP_USD.json.gz',
        },
      ];

      globalThis.fetch = vi
        .fn()
        .mockImplementation(async (_url: string, opts: RequestInit) => {
          const parsed = JSON.parse(opts.body as string) as { sql: string };
          if (parsed.sql.includes('FROM cases WHERE id = ?')) {
            return {
              ok: true,
              status: 200,
              json: async () => ({
                success: true,
                result: [{ success: true, results: [mockCase] }],
              }),
            };
          }
          if (parsed.sql.includes('FROM case_items')) {
            return {
              ok: true,
              status: 200,
              json: async () => ({
                success: true,
                result: [{ success: true, results: [] }],
              }),
            };
          }
          if (parsed.sql.includes('FROM case_scenarios WHERE case_id = ?')) {
            return {
              ok: true,
              status: 200,
              json: async () => ({
                success: true,
                result: [{ success: true, results: fallbackScenarios }],
              }),
            };
          }
          return { ok: false, status: 400 };
        });

      const res = await fetchCaseWithItemsFromD1('empty-items-study', {
        accountId: 'acc-123',
        d1DatabaseId: 'db-456',
        apiToken: 'token-xyz',
      });

      expect(res).not.toBeNull();
      expect(res?.items).toHaveLength(1);
      expect(res?.items[0]?.id).toBe('scen-fallback-1');
    });

    it('should support 3-tier hierarchy (cases, case_groups, case_items) with grouped and ungrouped items', async () => {
      const mockBatchCase = {
        id: 'batch_uuid_123',
        name: 'Tập hợp 3 cases',
      };

      const mockItemsWithGroups = [
        {
          id: 'item-ungrouped',
          case_id: 'batch_uuid_123',
          group_id: null,
          r2_key: 'cases-data/item-ungrouped.json.gz',
          group_name: null,
        },
        {
          id: 'item-grouped-1',
          case_id: null,
          group_id: 'grp_forex_1',
          r2_key: 'cases-data/item-grouped-1.json.gz',
          group_name: 'Forex Majors',
        },
        {
          id: 'item-grouped-2',
          case_id: null,
          group_id: 'grp_forex_1',
          r2_key: 'cases-data/item-grouped-2.json.gz',
          group_name: 'Forex Majors',
        },
      ];

      globalThis.fetch = vi
        .fn()
        .mockImplementation(async (_url: string, opts: RequestInit) => {
          const parsed = JSON.parse(opts.body as string) as { sql: string };
          if (parsed.sql.includes('FROM cases WHERE id = ?')) {
            return {
              ok: true,
              status: 200,
              json: async () => ({
                success: true,
                result: [{ success: true, results: [mockBatchCase] }],
              }),
            };
          }
          if (
            parsed.sql.includes('FROM case_items ci LEFT JOIN case_groups cg')
          ) {
            return {
              ok: true,
              status: 200,
              json: async () => ({
                success: true,
                result: [{ success: true, results: mockItemsWithGroups }],
              }),
            };
          }
          return { ok: false, status: 400 };
        });

      const res = await fetchCaseWithItemsFromD1('batch_uuid_123', {
        accountId: 'acc-123',
        d1DatabaseId: 'db-456',
        apiToken: 'token-xyz',
      });

      expect(res).not.toBeNull();
      expect(res?.id).toBe('batch_uuid_123');
      expect(res?.name).toBe('Tập hợp 3 cases');
      expect(res?.items).toHaveLength(3);
      expect(res?.items[0]?.id).toBe('item-ungrouped');
      expect(res?.items[0]?.group_name).toBeNull();
      expect(res?.items[1]?.id).toBe('item-grouped-1');
      expect(res?.items[1]?.group_name).toBe('Forex Majors');
    });

    it('should select ci.title from case_items and return item titles in fetchCaseManifest without fetching R2', async () => {
      const executedSqls: string[] = [];
      globalThis.fetch = vi
        .fn()
        .mockImplementation(async (_url: string, opts: RequestInit) => {
          const parsed = JSON.parse(opts.body as string) as { sql: string };
          executedSqls.push(parsed.sql);
          if (parsed.sql.includes('FROM cases WHERE id = ?')) {
            return {
              ok: true,
              status: 200,
              json: async () => ({
                success: true,
                result: [
                  {
                    success: true,
                    results: [{ id: 'case_1', name: 'Parent Case' }],
                  },
                ],
              }),
            };
          }
          if (
            parsed.sql.includes('FROM case_items ci LEFT JOIN case_groups cg')
          ) {
            return {
              ok: true,
              status: 200,
              json: async () => ({
                success: true,
                result: [
                  {
                    success: true,
                    results: [
                      {
                        id: 'item_uuid_1',
                        case_id: 'case_1',
                        group_id: null,
                        title: 'London Breakout Setup',
                        r2_key: 'cases-data/london.json.gz',
                        group_name: null,
                      },
                    ],
                  },
                ],
              }),
            };
          }
          return { ok: false, status: 400 };
        });

      const manifest = await fetchCaseManifest('case_1', {
        accountId: 'acc-123',
        d1DatabaseId: 'db-456',
        apiToken: 'token-xyz',
      });

      expect(executedSqls.some((sql) => sql.includes('ci.title'))).toBe(true);
      expect(manifest).toHaveLength(1);
      expect(manifest[0]?.id).toBe('item_uuid_1');
      expect(manifest[0]?.title).toBe('London Breakout Setup');
      expect(manifest[0]?.caseName).toBe('Parent Case');
    });

    it('should resolve parent case when accessed by individual item id', async () => {
      const mockItemLookup = [
        {
          id: 'single-item-id',
          case_id: null,
          group_id: 'grp_1',
          group_case_id: 'parent_case_789',
        },
      ];

      const mockParentCase = {
        id: 'parent_case_789',
        name: 'Parent Study Case',
      };

      const mockParentItems = [
        {
          id: 'single-item-id',
          case_id: null,
          group_id: 'grp_1',
          r2_key: 'cases-data/single-item-id.json.gz',
          group_name: 'Group 1',
        },
      ];

      globalThis.fetch = vi
        .fn()
        .mockImplementation(async (_url: string, opts: RequestInit) => {
          const parsed = JSON.parse(opts.body as string) as {
            sql: string;
            params: unknown[];
          };
          if (
            parsed.sql.includes('FROM cases WHERE id = ?') &&
            parsed.params[0] === 'single-item-id'
          ) {
            return {
              ok: true,
              status: 200,
              json: async () => ({
                success: true,
                result: [{ success: true, results: [] }],
              }),
            };
          }
          if (parsed.sql.includes('WHERE ci.id = ? LIMIT 1')) {
            return {
              ok: true,
              status: 200,
              json: async () => ({
                success: true,
                result: [{ success: true, results: mockItemLookup }],
              }),
            };
          }
          if (
            parsed.sql.includes('FROM cases WHERE id = ?') &&
            parsed.params[0] === 'parent_case_789'
          ) {
            return {
              ok: true,
              status: 200,
              json: async () => ({
                success: true,
                result: [{ success: true, results: [mockParentCase] }],
              }),
            };
          }
          if (
            parsed.sql.includes('FROM case_items ci LEFT JOIN case_groups cg')
          ) {
            return {
              ok: true,
              status: 200,
              json: async () => ({
                success: true,
                result: [{ success: true, results: mockParentItems }],
              }),
            };
          }
          return { ok: false, status: 400 };
        });

      const res = await fetchCaseWithItemsFromD1('single-item-id', {
        accountId: 'acc-123',
        d1DatabaseId: 'db-456',
        apiToken: 'token-xyz',
      });

      expect(res).not.toBeNull();
      expect(res?.id).toBe('parent_case_789');
      expect(res?.name).toBe('Parent Study Case');
      expect(res?.items).toHaveLength(1);
      expect(res?.items[0]?.id).toBe('single-item-id');
    });
  });

  describe('fetchAllCasesFromD1', () => {
    it('should return a list of all cases', async () => {
      const mockList = [
        { id: 'case-1', name: 'EUR/USD' },
        { id: 'case-2', name: 'GBP/USD' },
      ];

      globalThis.fetch = vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          success: true,
          result: [{ success: true, results: mockList }],
        }),
      } as unknown as Response);

      const res = await fetchAllCasesFromD1({
        accountId: 'acc-123',
        d1DatabaseId: 'db-456',
        apiToken: 'token-xyz',
      });

      expect(res).toEqual(mockList);
    });
  });

  describe('fetchCaseBundle (Multi-Scenario & Fallback)', () => {
    it('should throw an error if caseId is empty', async () => {
      await expect(fetchCaseBundle('   ')).rejects.toThrow(
        'Case ID cannot be empty',
      );
    });

    it('should load multiple items when D1 has the case and fetch their R2 chart data', async () => {
      const mockCase = {
        id: 'multi-study',
        name: 'Multi Study',
        title: 'Multi Scenario Analysis',
        group_name: 'Majors',
      };

      const mockItems = [
        {
          id: 'scen-1',
          case_id: 'multi-study',
          name: 'EUR/USD Bullish',
          title: 'H4 Breakout',
          group_name: 'Bullish',
          order_index: 1,
          r2_key: 'cases-data/eur.json.gz',
        },
        {
          id: 'scen-2',
          case_id: 'multi-study',
          name: 'EUR/USD Bearish',
          title: 'H4 Reversal',
          group_name: 'Bearish',
          order_index: 2,
          r2_key: 'cases-data/eur-bear.json.gz',
        },
      ];

      const chartData1 = {
        symbol: 'EUR/USD',
        timeframes: {
          H4: {
            candles: [
              {
                time: 1700000000,
                open: 1.08,
                high: 1.09,
                low: 1.07,
                close: 1.085,
              },
            ],
            drawings: [],
          },
        },
      };

      const chartData2 = {
        symbol: 'EUR/USD',
        timeframes: {
          H4: {
            candles: [
              {
                time: 1700000000,
                open: 1.085,
                high: 1.088,
                low: 1.06,
                close: 1.065,
              },
            ],
            drawings: [],
          },
        },
      };

      const gz1 = pako.gzip(JSON.stringify(chartData1));
      const gz2 = pako.gzip(JSON.stringify(chartData2));

      globalThis.fetch = vi
        .fn()
        .mockImplementation(async (url: string, opts?: RequestInit) => {
          if (opts?.method === 'POST') {
            const parsed = JSON.parse(opts.body as string);
            if (parsed.sql.includes('FROM cases WHERE id = ?')) {
              return {
                ok: true,
                status: 200,
                json: async () => ({
                  success: true,
                  result: [{ success: true, results: [mockCase] }],
                }),
              };
            }
            if (parsed.sql.includes('FROM case_items')) {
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
            if (url.includes('eur-bear')) {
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

      const bundle = await fetchCaseBundle('multi-study', {
        accountId: 'acc-123',
        d1DatabaseId: 'db-456',
        apiToken: 'token-xyz',
      });

      expect(bundle.length).toBe(2);
      expect(bundle[0]?.id).toBe('scen-1');
      expect(bundle[0]?.name).toBe('EUR/USD Bullish');
      expect(bundle[0]?.title).toBe('H4 Breakout');
      expect(bundle[0]?.group).toBe('Bullish');
      expect(bundle[0]?.data.symbol).toBe('EUR/USD');
      expect(bundle[0]?.data.timeframes?.['H4']?.candles[0]?.close).toBe(1.085);

      expect(bundle[1]?.id).toBe('scen-2');
      expect(bundle[1]?.name).toBe('EUR/USD Bearish');
      expect(bundle[1]?.title).toBe('H4 Reversal');
      expect(bundle[1]?.group).toBe('Bearish');
      expect(bundle[1]?.data.timeframes?.['H4']?.candles[0]?.close).toBe(1.065);
    });

    it('should fallback to direct R2 single case fetch when case is not found in D1', async () => {
      const mockDirectR2Chart = {
        symbol: 'GBP/USD',
        title: 'Direct R2 Fallback Case',
        group: 'Forex Majors',
        timeframes: {
          H1: {
            candles: [
              {
                time: 1700000000,
                open: 1.25,
                high: 1.26,
                low: 1.24,
                close: 1.255,
              },
            ],
            drawings: [],
          },
        },
      };

      const compressed = pako.gzip(JSON.stringify(mockDirectR2Chart));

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

      const bundle = await fetchCaseBundle('standalone_r2_file', {
        accountId: 'acc-123',
        d1DatabaseId: 'db-456',
        apiToken: 'token-xyz',
      });

      expect(bundle.length).toBe(1);
      expect(bundle[0]?.id).toBe('standalone_r2_file');
      expect(bundle[0]?.name).toBe('GBP/USD');
      expect(bundle[0]?.title).toBe('Direct R2 Fallback Case');
      expect(bundle[0]?.data.symbol).toBe('GBP/USD');
    });
  });
});
