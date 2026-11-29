import {
  decompressGzip,
  standardizeChartData,
  type ChartCase,
} from './fileParser.js';
import { type ForexChartData } from '../types/chart.js';
import { fetchCaseWithItemsFromD1 } from './d1DatabaseService.js';

const CLOUDFLARE_API_BASE = 'https://api.cloudflare.com/client/v4';

export interface RemoteCaseResponse {
  id: string;
  name: string;
  title?: string;
  group?: string;
  data: ForexChartData;
}

export interface CloudflareConfig {
  accountId: string;
  apiToken: string;
  r2Bucket: string;
  d1DatabaseId?: string;
}

export type CloudflareR2Config = CloudflareConfig;

export function getCloudflareConfig(): CloudflareConfig {
  const env = typeof import.meta !== 'undefined' ? import.meta.env : undefined;
  const accountId = (
    env?.VITE_CLOUDFLARE_ACCOUNT_ID ||
    env?.CLOUDFLARE_ACCOUNT_ID ||
    ''
  ).trim();
  const apiToken = (
    env?.VITE_CLOUDFLARE_API_TOKEN ||
    env?.CLOUDFLARE_API_TOKEN ||
    env?.VITE_CLOUDFLARE_R2_API_TOKEN ||
    env?.CLOUDFLARE_R2_API_TOKEN ||
    ''
  ).trim();
  const r2Bucket = (
    env?.VITE_CLOUDFLARE_R2_BUCKET_NAME ||
    env?.CLOUDFLARE_R2_BUCKET_NAME ||
    env?.VITE_CLOUDFLARE_R2_BUCKET ||
    env?.CLOUDFLARE_R2_BUCKET ||
    'tickmint-case-data'
  ).trim();
  const d1DatabaseId = (
    env?.VITE_CLOUDFLARE_D1_DATABASE_ID ||
    env?.CLOUDFLARE_D1_DATABASE_ID ||
    ''
  ).trim();

  return { accountId, apiToken, r2Bucket, d1DatabaseId };
}

export function extractCaseIdFromPath(
  pathname: string = typeof window !== 'undefined'
    ? window.location.pathname
    : '',
): string | null {
  if (!pathname) return null;
  const trimmed = pathname.replace(/^\/+|\/+$/g, '');
  const segments = trimmed.split('/');

  if (segments[0] === 'cases' || segments[0] === 'case') {
    if (segments.length >= 2 && segments[1]) {
      return decodeURIComponent(segments.slice(1).join('/'));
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
): Promise<ForexChartData> {
  const cleanKey = r2Key.trim().replace(/^\/+/, '');
  if (!cleanKey) {
    throw new Error('Case ID cannot be empty');
  }

  const baseConfig = getCloudflareConfig();
  const config = { ...baseConfig, ...customConfig };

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
        throw new Error(`Failed to fetch case: HTTP ${response.status}`);
      }

      const contentType = response.headers.get('content-type') || '';
      const arrayBuffer = await response.arrayBuffer();
      const uint8 = new Uint8Array(arrayBuffer);

      let jsonString = '';
      if (
        (uint8[0] === 0x1f && uint8[1] === 0x8b) ||
        contentType.includes('gzip') ||
        req.url.endsWith('.gz')
      ) {
        jsonString = await decompressGzip(uint8);
      } else {
        jsonString = new TextDecoder().decode(uint8);
      }

      const parsed = JSON.parse(jsonString);
      return standardizeChartData(parsed);
    } catch (err) {
      lastError = err as Error;
    }
  }

  throw lastError || new Error(`Case '${cleanKey}' not found on server.`);
}

export async function fetchRemoteCase(
  caseId: string,
  customConfig?: Partial<CloudflareConfig>,
): Promise<RemoteCaseResponse> {
  const cleanId = caseId.trim();
  if (!cleanId) {
    throw new Error('Case ID cannot be empty');
  }

  const data = await fetchR2ChartData(cleanId, customConfig);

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
      const results = await Promise.all(
        d1Case.items.map(async (item): Promise<ChartCase | null> => {
          try {
            const chartData = await fetchR2ChartData(item.r2_key, customConfig);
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
      group: single.group,
      filename: `${single.id}.json.gz`,
      data: single.data,
    },
  ];
}
