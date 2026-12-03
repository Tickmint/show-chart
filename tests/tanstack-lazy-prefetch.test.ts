import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import pako from 'pako';
import { type QueryClient } from '@tanstack/react-query';
import {
  clearR2ChartCache,
  fetchCaseManifest,
  getNextPrefetchIndex,
  getPrefetchIndices,
  CaseHttpError,
  type CloudflareConfig,
} from '../src/utils/cloudCaseService.js';
import {
  createAppQueryClient,
  caseManifestQueryOptions,
  caseItemQueryOptions,
  isNotFoundError,
  shouldRetryCaseQuery,
} from '../src/utils/caseQueryOptions.js';

function createGzippedChartPayload(symbol: string, title: string): Uint8Array {
  const payload = {
    symbol,
    title,
    timeframes: {
      M5: {
        candles: [
          {
            time: 1700000000,
            open: 1.08,
            high: 1.085,
            low: 1.079,
            close: 1.083,
          },
        ],
        drawings: [],
      },
    },
  };
  return pako.gzip(JSON.stringify(payload));
}

const TEST_CF_CONFIG: CloudflareConfig = {
  accountId: 'acc-test',
  apiToken: 'token-test',
  r2Bucket: 'tickmint-case-data',
  d1DatabaseId: 'd1-test',
};

describe('TanStack Query lazy case loading and n+1 prefetch', () => {
  let queryClient: QueryClient;

  beforeEach(async () => {
    await clearR2ChartCache();
    queryClient = createAppQueryClient();
  });

  afterEach(() => {
    queryClient.clear();
    vi.restoreAllMocks();
  });

  it('fetches 100-item D1 manifest with 0 R2 fetches and only loads/decodes active item n plus prefetches n+1', async () => {
    const bundleGuid = '11111111-1111-4111-8111-111111111111';
    const totalCases = 100;
    const d1Items = Array.from({ length: totalCases }, (_, idx) => {
      const padded = String(idx).padStart(3, '0');
      return {
        id: `item-${padded}`,
        case_id: bundleGuid,
        name: `EUR_USD_${padded}`,
        title: `Case ${padded}`,
        r2_key: `cases-data/CASE_${padded}.json.gz`,
        sort_order: idx,
        group_id: null,
        group_name: idx < 10 ? 'Group A' : undefined,
      };
    });

    const r2FetchKeys: string[] = [];

    const fetchMock = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);

        if (url.includes('/d1/database/')) {
          const body = init?.body ? JSON.parse(String(init.body)) : {};
          const sql = String(body.sql || '');

          if (sql.includes('FROM cases')) {
            return new Response(
              JSON.stringify({
                success: true,
                result: [{ results: [{ id: bundleGuid, name: '100 Cases' }] }],
              }),
              {
                status: 200,
                headers: { 'Content-Type': 'application/json' },
              },
            );
          }

          if (sql.includes('FROM case_items')) {
            return new Response(
              JSON.stringify({
                success: true,
                result: [{ results: d1Items }],
              }),
              {
                status: 200,
                headers: { 'Content-Type': 'application/json' },
              },
            );
          }
        }

        if (url.includes('/r2/buckets/')) {
          const match = url.match(/\/objects\/(.+)$/);
          const key = match ? match[1]! : url;
          r2FetchKeys.push(key);

          const numMatch = key.match(/CASE_(\d+)\.json\.gz$/);
          const idxStr = numMatch ? numMatch[1]! : '000';
          const gz = createGzippedChartPayload(
            `SYM_${idxStr}`,
            `Case ${idxStr}`,
          );

          return new Response(gz.buffer as ArrayBuffer, {
            status: 200,
            headers: { 'Content-Type': 'application/gzip' },
          });
        }

        return new Response('Not Found', { status: 404 });
      },
    );

    vi.stubGlobal('fetch', fetchMock);

    const manifest = await queryClient.fetchQuery(
      caseManifestQueryOptions(bundleGuid, TEST_CF_CONFIG),
    );

    expect(manifest).toHaveLength(totalCases);
    expect(r2FetchKeys).toEqual([]);

    const item0 = await queryClient.fetchQuery(
      caseItemQueryOptions(manifest[0]!, TEST_CF_CONFIG),
    );
    expect(item0.id).toBe('item-000');
    expect(item0.data.symbol).toBe('SYM_000');
    expect(r2FetchKeys).toEqual(['cases-data/CASE_000.json.gz']);

    const nextFrom0 = getNextPrefetchIndex(0, manifest.length);
    expect(nextFrom0).toBe(1);
    await queryClient.prefetchQuery(
      caseItemQueryOptions(manifest[nextFrom0!]!, TEST_CF_CONFIG),
    );
    expect(r2FetchKeys).toEqual([
      'cases-data/CASE_000.json.gz',
      'cases-data/CASE_001.json.gz',
    ]);

    const item1 = await queryClient.ensureQueryData(
      caseItemQueryOptions(manifest[1]!, TEST_CF_CONFIG),
    );
    expect(item1.id).toBe('item-001');
    expect(item1.data.symbol).toBe('SYM_001');
    expect(r2FetchKeys).toHaveLength(2);

    const nextFrom1 = getNextPrefetchIndex(1, manifest.length);
    expect(nextFrom1).toBe(2);
    await queryClient.prefetchQuery(
      caseItemQueryOptions(manifest[nextFrom1!]!, TEST_CF_CONFIG),
    );
    expect(r2FetchKeys).toEqual([
      'cases-data/CASE_000.json.gz',
      'cases-data/CASE_001.json.gz',
      'cases-data/CASE_002.json.gz',
    ]);
  });

  it('returns null from getNextPrefetchIndex at the last item or single-item bundles', () => {
    expect(getNextPrefetchIndex(99, 100)).toBeNull();
    expect(getNextPrefetchIndex(0, 1)).toBeNull();
    expect(getNextPrefetchIndex(-1, 5)).toBeNull();
    expect(getNextPrefetchIndex(0, 0)).toBeNull();
  });

  it('falls back to a single-item R2 manifest when D1 has no matching case', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/d1/database/')) {
        return new Response(
          JSON.stringify({
            success: true,
            result: [{ results: [] }],
          }),
          {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          },
        );
      }

      if (url.includes('/r2/buckets/') && url.endsWith('solo_case.json.gz')) {
        const gz = createGzippedChartPayload('GBPUSD', 'Solo Trade');
        return new Response(gz.buffer as ArrayBuffer, {
          status: 200,
          headers: { 'Content-Type': 'application/gzip' },
        });
      }

      return new Response('Not Found', { status: 404 });
    });

    vi.stubGlobal('fetch', fetchMock);

    const manifest = await fetchCaseManifest('solo_case', TEST_CF_CONFIG);
    expect(manifest).toEqual([
      {
        id: 'solo_case',
        name: 'solo_case',
        r2Key: 'solo_case',
      },
    ]);

    const loaded = await queryClient.fetchQuery(
      caseItemQueryOptions(manifest[0]!, TEST_CF_CONFIG),
    );
    expect(loaded.name).toBe('GBPUSD');
    expect(loaded.title).toBe('Solo Trade');
    expect(loaded.data.timeframes.M5?.candles).toHaveLength(1);
  });

  it('keeps TanStack Query and R2 cache entries separate for items with different IDs sharing the same r2Key', async () => {
    const itemA = {
      id: 'item-a',
      caseId: 'case-1',
      name: 'Alpha',
      title: 'Alpha Setup',
      r2Key: 'cases-data/shared.json.gz',
    };
    const itemB = {
      id: 'item-b',
      caseId: 'case-2',
      name: 'Beta',
      title: 'Beta Setup',
      r2Key: 'cases-data/shared.json.gz',
    };

    const optA = caseItemQueryOptions(itemA, TEST_CF_CONFIG);
    const optB = caseItemQueryOptions(itemB, TEST_CF_CONFIG);
    expect(optA.queryKey).not.toEqual(optB.queryKey);

    let fetchCount = 0;
    const fetchMock = vi.fn(async () => {
      fetchCount++;
      const gz =
        fetchCount === 1
          ? createGzippedChartPayload('EURUSD', 'Alpha Payload')
          : createGzippedChartPayload('USDJPY', 'Beta Payload');
      return new Response(gz.buffer as ArrayBuffer, {
        status: 200,
        headers: { 'Content-Type': 'application/gzip' },
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    const loadedA = await queryClient.fetchQuery(optA);
    const loadedB = await queryClient.fetchQuery(optB);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(loadedA.id).toBe('item-a');
    expect(loadedA.data.symbol).toBe('EURUSD');
    expect(loadedB.id).toBe('item-b');
    expect(loadedB.data.symbol).toBe('USDJPY');

    const cachedA = await queryClient.ensureQueryData(optA);
    const cachedB = await queryClient.ensureQueryData(optB);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(cachedA.data.symbol).toBe('EURUSD');
    expect(cachedB.data.symbol).toBe('USDJPY');
  });

  it('disables manifest query and rejects with 404 without calling fetch for non-GUID caseId', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const options = caseManifestQueryOptions('not-a-guid', TEST_CF_CONFIG);
    expect(options.enabled).toBe(false);

    await expect(options.queryFn!({} as never)).rejects.toMatchObject({
      name: 'CaseHttpError',
      status: 404,
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('does not retry 404 or 429 errors in shouldRetryCaseQuery', () => {
    expect(isNotFoundError(new CaseHttpError('Not found', 404))).toBe(true);
    expect(isNotFoundError(new Error('Case not found'))).toBe(true);
    expect(isNotFoundError(new Error('HTTP 500'))).toBe(false);

    expect(shouldRetryCaseQuery(0, new CaseHttpError('Not found', 404))).toBe(
      false,
    );
    expect(
      shouldRetryCaseQuery(0, new CaseHttpError('Too many requests', 429)),
    ).toBe(false);
    expect(shouldRetryCaseQuery(0, new Error('Network error'))).toBe(true);
    expect(shouldRetryCaseQuery(1, new Error('Network error'))).toBe(false);
  });

  it('computes circular prefetch indices for n+1, n-1, n+2, and n-2 without duplicates', () => {
    expect(getPrefetchIndices(0, 0)).toEqual([]);
    expect(getPrefetchIndices(0, 1)).toEqual([]);
    expect(getPrefetchIndices(-1, 5)).toEqual([]);
    expect(getPrefetchIndices(5, 5)).toEqual([]);

    expect(getPrefetchIndices(0, 2)).toEqual([1]);
    expect(getPrefetchIndices(0, 3)).toEqual([1, 2]);
    expect(getPrefetchIndices(0, 4)).toEqual([1, 3, 2]);
    expect(getPrefetchIndices(0, 10)).toEqual([1, 9, 2, 8]);
    expect(getPrefetchIndices(9, 10)).toEqual([0, 8, 1, 7]);
    expect(getPrefetchIndices(4, 10)).toEqual([5, 3, 6, 2]);
  });

  it('prefetches n+1, n-1, n+2, and n-2 circularly and skips already-cached cases', async () => {
    const items = Array.from({ length: 6 }, (_, idx) => ({
      id: `item-${idx}`,
      caseId: '11111111-1111-4111-8111-111111111111',
      name: `CASE_${idx}`,
      title: `Case ${idx}`,
      r2Key: `cases-data/CASE_${idx}.json.gz`,
    }));

    const fetchedKeys: string[] = [];
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      const match = url.match(/CASE_(\d+)\.json\.gz/);
      const idx = match ? match[1]! : '0';
      fetchedKeys.push(`CASE_${idx}`);
      const gz = createGzippedChartPayload(`SYM_${idx}`, `Case ${idx}`);
      return new Response(gz.buffer as ArrayBuffer, {
        status: 200,
        headers: { 'Content-Type': 'application/gzip' },
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    await queryClient.fetchQuery(
      caseItemQueryOptions(items[0]!, TEST_CF_CONFIG),
    );
    expect(fetchedKeys).toEqual(['CASE_0']);

    for (const idx of getPrefetchIndices(0, items.length)) {
      const opt = caseItemQueryOptions(items[idx]!, TEST_CF_CONFIG);
      if (queryClient.getQueryData(opt.queryKey) === undefined) {
        await queryClient.prefetchQuery(opt);
      }
    }
    expect(fetchedKeys).toEqual([
      'CASE_0',
      'CASE_1',
      'CASE_5',
      'CASE_2',
      'CASE_4',
    ]);

    for (const idx of getPrefetchIndices(1, items.length)) {
      const opt = caseItemQueryOptions(items[idx]!, TEST_CF_CONFIG);
      if (queryClient.getQueryData(opt.queryKey) === undefined) {
        await queryClient.prefetchQuery(opt);
      }
    }
    expect(fetchedKeys).toEqual([
      'CASE_0',
      'CASE_1',
      'CASE_5',
      'CASE_2',
      'CASE_4',
      'CASE_3',
    ]);
  });
});
