import {
  decompressGzip,
  standardizeChartData,
  type ChartCase,
} from './fileParser.js';
import { type ForexChartData } from '../types/chart.js';
import { fetchCaseWithItemsFromD1 } from './d1DatabaseService.js';

const CLOUDFLARE_API_BASE = 'https://api.cloudflare.com/client/v4';
export const R2_CACHE_NAME = 'tickmint-r2-chart-cache-v1';
const R2_CACHE_TTL_MS = 86400 * 1000;
const GUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class CaseHttpError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'CaseHttpError';
    this.status = status;
  }
}

export function isValidGuid(value: string | null | undefined): boolean {
  if (!value || typeof value !== 'string') return false;
  return GUID_REGEX.test(value.trim());
}

const memoryChartCache = new Map<
  string,
  { data: ForexChartData; expiresAt: number }
>();

export async function clearR2ChartCache(): Promise<void> {
  memoryChartCache.clear();
  try {
    if (typeof globalThis.caches?.delete === 'function') {
      await globalThis.caches.delete(R2_CACHE_NAME);
    }
  } catch {}
}

function buildR2CacheUrl(
  bucket: string,
  cleanKey: string,
  cacheScopeId?: string,
): string {
  const cleanScopeId = cacheScopeId?.trim();
  if (cleanScopeId) {
    return `https://r2-cache.local/${encodeURIComponent(bucket || 'default')}/${encodeURIComponent(cleanScopeId)}/${encodeURIComponent(cleanKey)}`;
  }
  return `https://r2-cache.local/${encodeURIComponent(bucket || 'default')}/${encodeURIComponent(cleanKey)}`;
}

function buildCaseItemCacheScopeId(
  itemId?: string,
  caseId?: string,
): string | undefined {
  const cleanItemId = itemId?.trim() || '';
  const cleanCaseId = caseId?.trim() || '';
  if (cleanCaseId && cleanItemId) {
    return `${cleanCaseId}::${cleanItemId}`;
  }
  return cleanItemId || cleanCaseId || undefined;
}

async function parseChartPayload(
  uint8: Uint8Array,
  contentType: string,
  urlHint: string,
): Promise<ForexChartData> {
  const jsonString =
    (uint8[0] === 0x1f && uint8[1] === 0x8b) ||
    contentType.includes('gzip') ||
    urlHint.endsWith('.gz')
      ? await decompressGzip(uint8)
      : new TextDecoder().decode(uint8);

  const parsed = JSON.parse(jsonString);
  return standardizeChartData(parsed);
}

export interface RemoteCaseResponse {
  id: string;
  name: string;
  title?: string;
  group?: string;
  data: ForexChartData;
}

export interface CaseManifestItem {
  id: string;
  caseId?: string;
  name: string;
  title?: string;
  caseName?: string;
  group?: string;
  r2Key: string;
  fallbackGroup?: string;
  fallbackTitle?: string;
  fallbackName?: string;
}

export function getNextPrefetchIndex(
  currentIndex: number,
  totalCount: number,
): number | null {
  if (totalCount <= 1 || currentIndex < 0 || currentIndex + 1 >= totalCount) {
    return null;
  }
  return currentIndex + 1;
}

export function getPrefetchIndices(
  currentIndex: number,
  totalCount: number,
): number[] {
  if (totalCount <= 1 || currentIndex < 0 || currentIndex >= totalCount) {
    return [];
  }
  const offsets = [1, -1, 2, -2];
  const result: number[] = [];
  for (const offset of offsets) {
    const idx =
      (((currentIndex + offset) % totalCount) + totalCount) % totalCount;
    if (idx !== currentIndex && !result.includes(idx)) {
      result.push(idx);
    }
  }
  return result;
}

export interface CloudflareConfig {
  accountId: string;
  apiToken: string;
  r2Bucket: string;
  d1DatabaseId?: string;
}

export type CloudflareR2Config = CloudflareConfig;

export function getCloudflareConfig(): CloudflareConfig {
  return {
    accountId: '',
    apiToken: '',
    r2Bucket: 'tickmint-case-data',
    d1DatabaseId: '',
  };
}

export function extractCaseIdFromPath(
  pathname: string = typeof window !== 'undefined'
    ? window.location.pathname
    : '',
): string | null {
  if (!pathname) return null;
  const trimmed = pathname.replace(/^\/+|\/+$/g, '');
  const segments = trimmed.split('/');

  if (
    (segments[0] === 'cases' || segments[0] === 'case') &&
    segments.length === 2 &&
    segments[1]
  ) {
    try {
      const decoded = decodeURIComponent(segments[1]).trim();
      return isValidGuid(decoded) ? decoded : null;
    } catch {
      return null;
    }
  }
  return null;
}

function stripCasesDataPrefix(key: string): string {
  if (key.startsWith('cases-data/')) {
    return key.slice('cases-data/'.length);
  }
  return key;
}

function stripChartExtension(key: string): string {
  if (key.endsWith('.json.gz')) return key.slice(0, -8);
  if (key.endsWith('.json')) return key.slice(0, -5);
  if (key.endsWith('.gz')) return key.slice(0, -3);
  return key;
}

export async function fetchR2ChartData(
  r2Key: string,
  customConfig?: Partial<CloudflareConfig>,
  cacheScopeId?: string,
): Promise<ForexChartData> {
  const cleanKey = r2Key.trim().replace(/^\/+/, '');
  if (!cleanKey) {
    throw new Error('Case ID cannot be empty');
  }

  const baseConfig = getCloudflareConfig();
  const config = { ...baseConfig, ...customConfig };
  const cacheUrl = buildR2CacheUrl(config.r2Bucket, cleanKey, cacheScopeId);

  const memEntry = memoryChartCache.get(cacheUrl);
  if (memEntry) {
    if (memEntry.expiresAt > Date.now()) {
      return memEntry.data;
    }
    memoryChartCache.delete(cacheUrl);
  }

  try {
    if (typeof globalThis.caches?.open === 'function') {
      const cache = await globalThis.caches.open(R2_CACHE_NAME);
      const matched = await cache.match(cacheUrl);
      if (matched) {
        const cachedAt = Number(matched.headers.get('X-Cached-At') || '0');
        if (cachedAt > 0 && Date.now() - cachedAt < R2_CACHE_TTL_MS) {
          const arrayBuffer = await matched.arrayBuffer();
          const uint8 = new Uint8Array(arrayBuffer);
          const standardized = await parseChartPayload(
            uint8,
            matched.headers.get('content-type') || '',
            cleanKey,
          );
          memoryChartCache.set(cacheUrl, {
            data: standardized,
            expiresAt: cachedAt + R2_CACHE_TTL_MS,
          });
          return standardized;
        }
        await cache.delete(cacheUrl);
      }
    }
  } catch {}

  const candidateRequests: Array<{
    url: string;
    headers?: Record<string, string>;
  }> = [];

  const baseName = stripChartExtension(cleanKey);
  const hasExt =
    cleanKey.endsWith('.json.gz') ||
    cleanKey.endsWith('.gz') ||
    cleanKey.endsWith('.json');

  if (config.accountId && config.apiToken) {
    const authHeaders = {
      Authorization: `Bearer ${config.apiToken}`,
    };

    if (cleanKey.startsWith('cases-data/')) {
      const stripped = stripCasesDataPrefix(cleanKey);
      const strippedBase = stripChartExtension(stripped);
      candidateRequests.push({
        url: `/api/cloudflare/accounts/${config.accountId}/r2/buckets/${config.r2Bucket}/objects/cases-data/${strippedBase}.json.gz`,
        headers: authHeaders,
      });
      candidateRequests.push({
        url: `${CLOUDFLARE_API_BASE}/accounts/${config.accountId}/r2/buckets/${config.r2Bucket}/objects/cases-data/${strippedBase}.json.gz`,
        headers: authHeaders,
      });
      if (cleanKey !== `cases-data/${strippedBase}.json.gz`) {
        candidateRequests.push({
          url: `/api/cloudflare/accounts/${config.accountId}/r2/buckets/${config.r2Bucket}/objects/${cleanKey}`,
          headers: authHeaders,
        });
        candidateRequests.push({
          url: `${CLOUDFLARE_API_BASE}/accounts/${config.accountId}/r2/buckets/${config.r2Bucket}/objects/${cleanKey}`,
          headers: authHeaders,
        });
      }
    } else {
      candidateRequests.push({
        url: `/api/cloudflare/accounts/${config.accountId}/r2/buckets/${config.r2Bucket}/objects/cases-data/${baseName}.json.gz`,
        headers: authHeaders,
      });
      candidateRequests.push({
        url: `${CLOUDFLARE_API_BASE}/accounts/${config.accountId}/r2/buckets/${config.r2Bucket}/objects/cases-data/${baseName}.json.gz`,
        headers: authHeaders,
      });
      candidateRequests.push({
        url: `/api/cloudflare/accounts/${config.accountId}/r2/buckets/${config.r2Bucket}/objects/${baseName}.json.gz`,
        headers: authHeaders,
      });
      candidateRequests.push({
        url: `${CLOUDFLARE_API_BASE}/accounts/${config.accountId}/r2/buckets/${config.r2Bucket}/objects/${baseName}.json.gz`,
        headers: authHeaders,
      });
      if (hasExt) {
        candidateRequests.push({
          url: `/api/cloudflare/accounts/${config.accountId}/r2/buckets/${config.r2Bucket}/objects/${cleanKey}`,
          headers: authHeaders,
        });
        candidateRequests.push({
          url: `${CLOUDFLARE_API_BASE}/accounts/${config.accountId}/r2/buckets/${config.r2Bucket}/objects/${cleanKey}`,
          headers: authHeaders,
        });
      }
    }
  } else {
    if (cleanKey.startsWith('cases-data/')) {
      const stripped = stripCasesDataPrefix(cleanKey);
      const strippedBase = stripChartExtension(stripped);
      candidateRequests.push({
        url: `/api/cloudflare/r2/objects/cases-data/${strippedBase}.json.gz`,
      });
      if (cleanKey !== `cases-data/${strippedBase}.json.gz`) {
        candidateRequests.push({
          url: `/api/cloudflare/r2/objects/${cleanKey}`,
        });
      }
    } else {
      candidateRequests.push({
        url: `/api/cloudflare/r2/objects/cases-data/${baseName}.json.gz`,
      });
      candidateRequests.push({
        url: `/api/cloudflare/r2/objects/${baseName}.json.gz`,
      });
      if (hasExt) {
        candidateRequests.push({
          url: `/api/cloudflare/r2/objects/${cleanKey}`,
        });
      }
    }
  }

  if (cleanKey.startsWith('cases-data/')) {
    candidateRequests.push({ url: `/${cleanKey}` });
    const stripped = stripChartExtension(stripCasesDataPrefix(cleanKey));
    candidateRequests.push({ url: `/cases-data/${stripped}.json.gz` });
    candidateRequests.push({ url: `/cases-data/${stripped}.json` });
  } else {
    candidateRequests.push({ url: `/cases-data/${baseName}.json.gz` });
    candidateRequests.push({ url: `/${baseName}.json.gz` });
    candidateRequests.push({ url: `/cases-data/${baseName}.json` });
    if (hasExt) {
      candidateRequests.push({ url: `/${cleanKey}` });
    }
  }

  let lastError: Error | null = null;

  for (const req of candidateRequests) {
    try {
      const response = await fetch(req.url, {
        headers: req.headers,
      });
      if (!response.ok) {
        if (response.status === 404) {
          continue;
        }
        throw new CaseHttpError(
          `Failed to fetch case: HTTP ${response.status}`,
          response.status,
        );
      }

      const contentType = response.headers.get('content-type') || '';
      const arrayBuffer = await response.arrayBuffer();
      const uint8 = new Uint8Array(arrayBuffer);
      const standardized = await parseChartPayload(uint8, contentType, req.url);

      const now = Date.now();
      memoryChartCache.set(cacheUrl, {
        data: standardized,
        expiresAt: now + R2_CACHE_TTL_MS,
      });
      try {
        if (typeof globalThis.caches?.open === 'function') {
          const cache = await globalThis.caches.open(R2_CACHE_NAME);
          await cache.put(
            cacheUrl,
            new Response(arrayBuffer.slice(0), {
              status: 200,
              headers: {
                'Content-Type':
                  contentType ||
                  (req.url.endsWith('.gz')
                    ? 'application/gzip'
                    : 'application/json'),
                'X-Cached-At': String(now),
              },
            }),
          );
        }
      } catch {}

      return standardized;
    } catch (err) {
      lastError = err as Error;
    }
  }

  throw (
    lastError ||
    new CaseHttpError(`Case '${cleanKey}' not found on server.`, 404)
  );
}

export async function fetchRemoteCase(
  caseId: string,
  customConfig?: Partial<CloudflareConfig>,
): Promise<RemoteCaseResponse> {
  const cleanId = caseId.trim();
  if (!cleanId) {
    throw new Error('Case ID cannot be empty');
  }

  const data = await fetchR2ChartData(cleanId, customConfig, cleanId);

  const rawData = data as unknown as Record<string, unknown>;
  const title =
    (typeof data.title === 'string' && data.title.trim()) ||
    (typeof rawData.scenario === 'string' && String(rawData.scenario).trim()) ||
    undefined;
  const group =
    (typeof data.group === 'string' && data.group.trim()) ||
    (typeof data.category === 'string' && data.category.trim()) ||
    undefined;
  const cleanName = data.symbol || cleanId;

  return {
    id: cleanId,
    name: cleanName,
    title,
    group,
    data,
  };
}

export async function fetchCaseBundle(
  caseId: string,
  customConfig?: Partial<CloudflareConfig>,
): Promise<ChartCase[]> {
  const cleanId = caseId.trim();
  if (!cleanId) {
    throw new Error('Case ID cannot be empty');
  }

  try {
    const d1Case = await fetchCaseWithItemsFromD1(cleanId, customConfig);
    if (d1Case && d1Case.items && d1Case.items.length > 0) {
      const wholeCaseName = d1Case.title || d1Case.name || undefined;
      const results = await Promise.all(
        d1Case.items.map(async (item): Promise<ChartCase | null> => {
          try {
            const cacheScopeId = buildCaseItemCacheScopeId(
              item.id,
              item.case_id || d1Case.id || cleanId,
            );
            const chartData = await fetchR2ChartData(
              item.r2_key,
              customConfig,
              cacheScopeId,
            );
            const rawData = chartData as unknown as Record<string, unknown>;
            const chartTitle =
              (typeof chartData.title === 'string' && chartData.title.trim()) ||
              (typeof rawData.scenario === 'string' &&
                String(rawData.scenario).trim()) ||
              undefined;
            const itemTitle =
              item.title ||
              chartTitle ||
              d1Case.title ||
              item.name ||
              d1Case.name;
            const itemName =
              item.name || chartData.symbol || d1Case.name || item.id;
            const itemGroup =
              item.group_name !== undefined
                ? item.group_name || undefined
                : (typeof chartData.group === 'string' &&
                    chartData.group.trim()) ||
                  (typeof rawData.category === 'string' &&
                    String(rawData.category).trim()) ||
                  d1Case.group_name ||
                  undefined;

            return {
              id: item.id,
              name: itemName,
              title: itemTitle,
              caseName: wholeCaseName,
              group: itemGroup,
              filename: item.r2_key,
              data: chartData,
            };
          } catch (itemErr) {
            console.warn(
              `Could not load chart data for item ${item.id} (${item.r2_key}):`,
              itemErr,
            );
            return null;
          }
        }),
      );

      const loadedCases = results.filter((c): c is ChartCase => c !== null);

      if (loadedCases.length > 0) {
        return loadedCases;
      }
    }
  } catch (d1Err) {
    console.warn(
      `D1 lookup failed for case ${cleanId}, falling back to R2:`,
      d1Err,
    );
  }

  const single = await fetchRemoteCase(cleanId, customConfig);
  return [
    {
      id: single.id,
      name: single.name,
      title: single.title,
      caseName: single.title || single.name,
      group: single.group,
      filename: `${single.id}.json.gz`,
      data: single.data,
    },
  ];
}

export async function fetchCaseManifest(
  caseId: string,
  customConfig?: Partial<CloudflareConfig>,
): Promise<CaseManifestItem[]> {
  const cleanId = caseId.trim();
  if (!cleanId) {
    throw new Error('Case ID cannot be empty');
  }

  try {
    const d1Case = await fetchCaseWithItemsFromD1(cleanId, customConfig);
    if (d1Case && d1Case.items && d1Case.items.length > 0) {
      const wholeCaseName = d1Case.title || d1Case.name || undefined;
      return d1Case.items.map((item) => ({
        id: item.id,
        caseId: item.case_id || d1Case.id || cleanId,
        name: item.name || d1Case.name || item.id,
        title: item.title || undefined,
        caseName: wholeCaseName,
        group:
          item.group_name !== undefined
            ? item.group_name || undefined
            : d1Case.group_name || undefined,
        r2Key: item.r2_key,
        fallbackTitle: d1Case.title || item.name || d1Case.name || undefined,
        fallbackName: d1Case.name || item.id,
        fallbackGroup:
          item.group_name !== undefined
            ? undefined
            : d1Case.group_name || undefined,
      }));
    }
  } catch (d1Err) {
    console.warn(
      `D1 lookup failed for case ${cleanId}, falling back to R2:`,
      d1Err,
    );
  }

  return [
    {
      id: cleanId,
      name: cleanId,
      r2Key: cleanId,
    },
  ];
}

export async function fetchCaseItemData(
  item: CaseManifestItem,
  customConfig?: Partial<CloudflareConfig>,
): Promise<ChartCase> {
  const cacheScopeId = buildCaseItemCacheScopeId(item.id, item.caseId);
  const chartData = await fetchR2ChartData(
    item.r2Key,
    customConfig,
    cacheScopeId,
  );
  const rawData = chartData as unknown as Record<string, unknown>;
  const chartTitle =
    (typeof chartData.title === 'string' && chartData.title.trim()) ||
    (typeof rawData.scenario === 'string' && String(rawData.scenario).trim()) ||
    undefined;
  const chartGroup =
    (typeof chartData.group === 'string' && chartData.group.trim()) ||
    (typeof rawData.category === 'string' && String(rawData.category).trim()) ||
    undefined;

  const title = item.title || chartTitle || item.fallbackTitle || item.name;
  const name =
    item.name !== item.r2Key && item.name
      ? item.name
      : chartData.symbol || item.fallbackName || item.name || item.id;
  const caseName = item.caseName || title || name;
  const group = item.group ?? chartGroup ?? item.fallbackGroup;

  return {
    id: item.id,
    name,
    title,
    caseName,
    group,
    filename: item.r2Key,
    data: chartData,
  };
}
