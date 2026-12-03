import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import pako from 'pako';
import {
  extractCaseIdFromPath,
  fetchRemoteCase,
  fetchR2ChartData,
  clearR2ChartCache,
  getCloudflareConfig,
  isValidGuid,
  type CaseHttpError,
} from '../src/utils/cloudCaseService.js';

describe('Cloud Case Routing and Remote Fetch Service', () => {
  describe('isValidGuid & extractCaseIdFromPath', () => {
    it('validates standard UUID/GUID strings and rejects invalid ones', () => {
      expect(isValidGuid('550e8400-e29b-41d4-a716-446655440000')).toBe(true);
      expect(isValidGuid('550E8400-E29B-41D4-A716-446655440000')).toBe(true);
      expect(isValidGuid('  550e8400-e29b-41d4-a716-446655440000  ')).toBe(
        true,
      );
      expect(isValidGuid('EUR_USD_test')).toBe(false);
      expect(isValidGuid('not-a-guid')).toBe(false);
      expect(isValidGuid('')).toBe(false);
      expect(isValidGuid(null)).toBe(false);
      expect(isValidGuid(undefined)).toBe(false);
    });

    it('should extract valid GUID case ID from /cases/<guid> and /case/<guid>', () => {
      const guid1 = '550e8400-e29b-41d4-a716-446655440000';
      const guid2 = '123e4567-e89b-12d3-a456-426614174000';
      expect(extractCaseIdFromPath(`/cases/${guid1}`)).toBe(guid1);
      expect(extractCaseIdFromPath(`/cases/${guid1}/`)).toBe(guid1);
      expect(extractCaseIdFromPath(`/case/${guid2}`)).toBe(guid2);
    });

    it('should return null for non-GUID slugs, extra segments, or unrelated paths', () => {
      expect(extractCaseIdFromPath('/cases/EUR_USD_test')).toBeNull();
      expect(extractCaseIdFromPath('/case/gold_trade_123')).toBeNull();
      expect(
        extractCaseIdFromPath(
          '/cases/550e8400-e29b-41d4-a716-446655440000/extra',
        ),
      ).toBeNull();
      expect(extractCaseIdFromPath('/')).toBeNull();
      expect(extractCaseIdFromPath('')).toBeNull();
      expect(extractCaseIdFromPath('/cases')).toBeNull();
      expect(extractCaseIdFromPath('/cases/')).toBeNull();
      expect(extractCaseIdFromPath('/dashboard/settings')).toBeNull();
    });
  });

  describe('getCloudflareConfig', () => {
    afterEach(() => {
      vi.unstubAllEnvs();
    });

    it('never exposes Cloudflare API tokens, account IDs, or D1 IDs to client config', () => {
      vi.stubEnv('VITE_CLOUDFLARE_ACCOUNT_ID', 'secret-acc');
      vi.stubEnv('VITE_CLOUDFLARE_API_TOKEN', 'secret-token');
      vi.stubEnv('VITE_CLOUDFLARE_D1_DATABASE_ID', 'secret-d1');

      const config = getCloudflareConfig();
      expect(config.accountId).toBe('');
      expect(config.apiToken).toBe('');
      expect(config.d1DatabaseId).toBe('');
      expect(config.r2Bucket).toBe('tickmint-case-data');
      expect('d1ApiToken' in config).toBe(false);
    });
  });

  describe('fetchRemoteCase', () => {
    const originalFetch = globalThis.fetch;

    beforeEach(async () => {
      vi.restoreAllMocks();
      await clearR2ChartCache();
    });

    afterEach(() => {
      globalThis.fetch = originalFetch;
    });

    it('should throw an error if caseId is empty', async () => {
      await expect(fetchRemoteCase('   ')).rejects.toThrow(
        'Case ID cannot be empty',
      );
    });

    it('should fetch and parse uncompressed JSON case data successfully', async () => {
      const mockData = {
        symbol: 'GBP/USD',
        title: 'Breakout Scenario',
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

      const mockJson = JSON.stringify(mockData);
      const encoder = new TextEncoder();
      const buffer = encoder.encode(mockJson).buffer;

      globalThis.fetch = vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        headers: new Headers({ 'content-type': 'application/json' }),
        arrayBuffer: async () => buffer,
      } as unknown as Response);

      const result = await fetchRemoteCase('GBP_USD_test');

      expect(result.id).toBe('GBP_USD_test');
      expect(result.name).toBe('GBP/USD');
      expect(result.title).toBe('Breakout Scenario');
      expect(result.group).toBe('Forex Majors');
      expect(result.data.symbol).toBe('GBP/USD');
      expect(result.data.timeframes?.['H1']?.candles.length).toBe(1);
    });

    it('should fetch and decompress gzipped case data (.json.gz) successfully', async () => {
      const mockData = {
        symbol: 'EUR/USD',
        title: 'Asian Liquidity Sweep',
        group: 'Forex Majors',
        timeframes: {
          M15: {
            candles: [
              {
                time: 1700000000,
                open: 1.08,
                high: 1.085,
                low: 1.079,
                close: 1.082,
              },
            ],
            drawings: [],
          },
        },
      };

      const mockJson = JSON.stringify(mockData);
      const compressed = pako.gzip(mockJson);

      globalThis.fetch = vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        headers: new Headers({ 'content-type': 'application/gzip' }),
        arrayBuffer: async () => compressed.buffer,
      } as unknown as Response);

      const result = await fetchRemoteCase('EUR_USD_test');

      expect(result.id).toBe('EUR_USD_test');
      expect(result.name).toBe('EUR/USD');
      expect(result.title).toBe('Asian Liquidity Sweep');
      expect(result.data.timeframes?.['M15']?.candles.length).toBe(1);
    });

    it('should fetch from Cloudflare R2 proxy URL with Bearer token authorization header when credentials are provided', async () => {
      const mockData = {
        symbol: 'USD/JPY',
        timeframes: {
          H1: {
            candles: [
              {
                time: 1700000000,
                open: 150,
                high: 151,
                low: 149,
                close: 150.5,
              },
            ],
            drawings: [],
          },
        },
      };

      const mockJson = JSON.stringify(mockData);
      const encoder = new TextEncoder();
      const buffer = encoder.encode(mockJson).buffer;

      const fetchMock = vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        headers: new Headers({ 'content-type': 'application/json' }),
        arrayBuffer: async () => buffer,
      } as unknown as Response);

      globalThis.fetch = fetchMock;

      const result = await fetchRemoteCase('USD_JPY_case', {
        accountId: 'test-account-id',
        apiToken: 'test-api-token',
        r2Bucket: 'custom-bucket',
      });

      expect(result.id).toBe('USD_JPY_case');
      expect(result.name).toBe('USD/JPY');
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/cloudflare/accounts/test-account-id/r2/buckets/custom-bucket/objects/cases-data/USD_JPY_case.json.gz',
        {
          headers: {
            Authorization: 'Bearer test-api-token',
          },
        },
      );
    });

    it('should throw an error when case is not found on any candidate url (404)', async () => {
      globalThis.fetch = vi.fn().mockResolvedValue({
        ok: false,
        status: 404,
      } as unknown as Response);

      await expect(fetchRemoteCase('non_existent_case')).rejects.toThrow(
        "Case 'non_existent_case' not found on server.",
      );
    });
  });

  describe('R2 Client-Side Caching (.json.gz)', () => {
    const originalFetch = globalThis.fetch;
    const originalCaches = globalThis.caches;

    beforeEach(async () => {
      vi.restoreAllMocks();
      await clearR2ChartCache();
    });

    afterEach(() => {
      globalThis.fetch = originalFetch;
      Object.defineProperty(globalThis, 'caches', {
        value: originalCaches,
        configurable: true,
        writable: true,
      });
      vi.unstubAllEnvs();
    });

    it('should serve repeated fetchR2ChartData calls from in-memory cache with only 1 network request', async () => {
      const mockData = {
        symbol: 'EUR/USD',
        timeframes: {
          H1: {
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
      const compressed = pako.gzip(JSON.stringify(mockData));
      const fetchMock = vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        headers: new Headers({ 'content-type': 'application/gzip' }),
        arrayBuffer: async () => compressed.buffer,
      } as unknown as Response);
      globalThis.fetch = fetchMock;

      const first = await fetchR2ChartData('cases-data/EUR_USD.json.gz');
      const second = await fetchR2ChartData('cases-data/EUR_USD.json.gz');

      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(first.symbol).toBe('EUR/USD');
      expect(second.symbol).toBe('EUR/USD');
    });

    it('should persist .json.gz in Browser Cache API and serve across reloads without network fetch', async () => {
      const store = new Map<string, Response>();
      const mockCache: Cache = {
        match: vi.fn(async (req: RequestInfo | URL) => {
          const key = typeof req === 'string' ? req : req.toString();
          const hit = store.get(key);
          return hit ? hit.clone() : undefined;
        }),
        put: vi.fn(async (req: RequestInfo | URL, res: Response) => {
          const key = typeof req === 'string' ? req : req.toString();
          store.set(key, res.clone());
        }),
        delete: vi.fn(async (req: RequestInfo | URL) => {
          const key = typeof req === 'string' ? req : req.toString();
          return store.delete(key);
        }),
        add: vi.fn(),
        addAll: vi.fn(),
        keys: vi.fn(async () => []),
        matchAll: vi.fn(async () => []),
      };
      const mockCaches = {
        open: vi.fn(async () => mockCache),
        delete: vi.fn(async () => {
          store.clear();
          return true;
        }),
        has: vi.fn(async () => true),
        keys: vi.fn(async () => []),
        match: vi.fn(),
      } as unknown as CacheStorage;
      Object.defineProperty(globalThis, 'caches', {
        value: mockCaches,
        configurable: true,
        writable: true,
      });

      const mockData = {
        symbol: 'AUD/USD',
        timeframes: {
          M5: {
            candles: [
              {
                time: 1700000000,
                open: 0.65,
                high: 0.66,
                low: 0.64,
                close: 0.655,
              },
            ],
            drawings: [],
          },
        },
      };
      const compressed = pako.gzip(JSON.stringify(mockData));
      const fetchMock = vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        headers: new Headers({ 'content-type': 'application/gzip' }),
        arrayBuffer: async () => compressed.buffer,
      } as unknown as Response);
      globalThis.fetch = fetchMock;

      await fetchR2ChartData('cases-data/AUD_USD.json.gz');
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(store.size).toBe(1);

      const savedCacheEntries = new Map(store);
      Object.defineProperty(globalThis, 'caches', {
        value: undefined,
        configurable: true,
        writable: true,
      });
      await clearR2ChartCache();
      store.clear();
      for (const [k, v] of savedCacheEntries.entries()) {
        store.set(k, v);
      }
      Object.defineProperty(globalThis, 'caches', {
        value: mockCaches,
        configurable: true,
        writable: true,
      });

      const fromBrowserCache = await fetchR2ChartData(
        'cases-data/AUD_USD.json.gz',
      );
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(fromBrowserCache.symbol).toBe('AUD/USD');
    });

    it('should evict expired Browser Cache API entries and re-fetch from network', async () => {
      const validCandle = {
        time: 1700000000,
        open: 1.08,
        high: 1.09,
        low: 1.07,
        close: 1.085,
      };
      const staleData = pako.gzip(
        JSON.stringify({
          symbol: 'OLD/USD',
          timeframes: { H1: { candles: [validCandle], drawings: [] } },
        }),
      );
      const freshData = pako.gzip(
        JSON.stringify({
          symbol: 'NEW/USD',
          timeframes: { H1: { candles: [validCandle], drawings: [] } },
        }),
      );

      const store = new Map<string, Response>([
        [
          'https://r2-cache.local/tickmint-case-data/cases-data%2Fstale.json.gz',
          new Response(staleData.buffer, {
            status: 200,
            headers: {
              'Content-Type': 'application/gzip',
              'X-Cached-At': '1000',
            },
          }),
        ],
      ]);

      const mockCache: Cache = {
        match: vi.fn(async (req: RequestInfo | URL) => {
          const key = typeof req === 'string' ? req : req.toString();
          const hit = store.get(key);
          return hit ? hit.clone() : undefined;
        }),
        put: vi.fn(async (req: RequestInfo | URL, res: Response) => {
          const key = typeof req === 'string' ? req : req.toString();
          store.set(key, res.clone());
        }),
        delete: vi.fn(async (req: RequestInfo | URL) => {
          const key = typeof req === 'string' ? req : req.toString();
          return store.delete(key);
        }),
        add: vi.fn(),
        addAll: vi.fn(),
        keys: vi.fn(async () => []),
        matchAll: vi.fn(async () => []),
      };
      Object.defineProperty(globalThis, 'caches', {
        value: {
          open: vi.fn(async () => mockCache),
          delete: vi.fn(async () => true),
        },
        configurable: true,
        writable: true,
      });

      const fetchMock = vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        headers: new Headers({ 'content-type': 'application/gzip' }),
        arrayBuffer: async () => freshData.buffer,
      } as unknown as Response);
      globalThis.fetch = fetchMock;

      const result = await fetchR2ChartData('cases-data/stale.json.gz');
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(result.symbol).toBe('NEW/USD');
    });

    it('should isolate memory and Browser Cache API entries when different IDs share the same r2Key', async () => {
      const store = new Map<string, Response>();
      const mockCache: Cache = {
        match: vi.fn(async (req: RequestInfo | URL) => {
          const key = typeof req === 'string' ? req : req.toString();
          const hit = store.get(key);
          return hit ? hit.clone() : undefined;
        }),
        put: vi.fn(async (req: RequestInfo | URL, res: Response) => {
          const key = typeof req === 'string' ? req : req.toString();
          store.set(key, res.clone());
        }),
        delete: vi.fn(async (req: RequestInfo | URL) => {
          const key = typeof req === 'string' ? req : req.toString();
          return store.delete(key);
        }),
        add: vi.fn(),
        addAll: vi.fn(),
        keys: vi.fn(async () => []),
        matchAll: vi.fn(async () => []),
      };
      Object.defineProperty(globalThis, 'caches', {
        value: {
          open: vi.fn(async () => mockCache),
          delete: vi.fn(async () => {
            store.clear();
            return true;
          }),
        },
        configurable: true,
        writable: true,
      });

      const validCandle = {
        time: 1700000000,
        open: 1.08,
        high: 1.09,
        low: 1.07,
        close: 1.085,
      };
      const payloadA = pako.gzip(
        JSON.stringify({
          symbol: 'EUR/USD',
          title: 'Case A',
          timeframes: { H1: { candles: [validCandle], drawings: [] } },
        }),
      );
      const payloadB = pako.gzip(
        JSON.stringify({
          symbol: 'GBP/USD',
          title: 'Case B',
          timeframes: { H1: { candles: [validCandle], drawings: [] } },
        }),
      );

      let fetchCount = 0;
      const fetchMock = vi.fn(async () => {
        fetchCount++;
        const payload = fetchCount === 1 ? payloadA : payloadB;
        return new Response(payload.buffer as ArrayBuffer, {
          status: 200,
          headers: new Headers({ 'content-type': 'application/gzip' }),
        });
      });
      globalThis.fetch = fetchMock;

      const first = await fetchR2ChartData(
        'cases-data/shared.json.gz',
        undefined,
        'case-1::item-a',
      );
      const second = await fetchR2ChartData(
        'cases-data/shared.json.gz',
        undefined,
        'case-2::item-b',
      );

      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(store.size).toBe(2);
      expect(first.symbol).toBe('EUR/USD');
      expect(second.symbol).toBe('GBP/USD');

      const firstCached = await fetchR2ChartData(
        'cases-data/shared.json.gz',
        undefined,
        'case-1::item-a',
      );
      const secondCached = await fetchR2ChartData(
        'cases-data/shared.json.gz',
        undefined,
        'case-2::item-b',
      );

      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(firstCached.symbol).toBe('EUR/USD');
      expect(secondCached.symbol).toBe('GBP/USD');
    });

    it('fetches via same-origin server-side /api/cloudflare/r2/objects/* without Authorization header by default', async () => {
      const validCandle = {
        time: 1700000000,
        open: 1.08,
        high: 1.09,
        low: 1.07,
        close: 1.085,
      };
      const payload = pako.gzip(
        JSON.stringify({
          symbol: 'EUR/USD',
          title: 'Server Proxy R2 Case',
          timeframes: { H1: { candles: [validCandle], drawings: [] } },
        }),
      );

      const fetchMock = vi.fn(async () => {
        return new Response(payload.buffer as ArrayBuffer, {
          status: 200,
          headers: new Headers({ 'content-type': 'application/gzip' }),
        });
      });
      globalThis.fetch = fetchMock;

      const data = await fetchR2ChartData(
        'cases-data/server_proxy_case.json.gz',
      );

      expect(data.symbol).toBe('EUR/USD');
      expect(fetchMock).toHaveBeenCalledTimes(1);
      const [calledUrl, calledInit] = fetchMock.mock.calls[0] as unknown as [
        string,
        RequestInit | undefined,
      ];
      expect(calledUrl).toBe(
        '/api/cloudflare/r2/objects/cases-data/server_proxy_case.json.gz',
      );
      expect(calledUrl).not.toContain('api.cloudflare.com');
      expect(calledInit?.headers).toBeUndefined();
    });

    it('should throw CaseHttpError with status 404 when all candidates return 404', async () => {
      globalThis.fetch = vi.fn(
        async () => new Response('Not Found', { status: 404 }),
      );

      await expect(
        fetchR2ChartData('cases-data/missing.json.gz', {
          accountId: '',
          apiToken: '',
          r2Bucket: 'tickmint-case-data',
        }),
      ).rejects.toMatchObject({
        name: 'CaseHttpError',
        status: 404,
      } satisfies Partial<CaseHttpError>);
    });
  });
});
