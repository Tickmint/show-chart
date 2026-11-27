import { decompressGzip, standardizeChartData } from './fileParser.js';
import { type ForexChartData } from '../types/chart.js';

export interface RemoteCaseResponse {
  id: string;
  name: string;
  title?: string;
  group?: string;
  data: ForexChartData;
}

export interface CloudflareR2Config {
  accountId: string;
  apiToken: string;
  r2Bucket: string;
}

export function getCloudflareConfig(): CloudflareR2Config {
  const env = typeof import.meta !== 'undefined' ? import.meta.env : undefined;
  const accountId = (
    env?.VITE_CLOUDFLARE_ACCOUNT_ID ||
    env?.CLOUDFLARE_ACCOUNT_ID ||
    ''
  ).trim();
  const apiToken = (
    env?.VITE_CLOUDFLARE_R2_API_TOKEN ||
    env?.CLOUDFLARE_R2_API_TOKEN ||
    env?.VITE_CLOUDFLARE_API_TOKEN ||
    env?.CLOUDFLARE_API_TOKEN ||
    ''
  ).trim();
  const r2Bucket = (
    env?.VITE_CLOUDFLARE_R2_BUCKET_NAME ||
    env?.CLOUDFLARE_R2_BUCKET_NAME ||
    env?.VITE_CLOUDFLARE_R2_BUCKET ||
    env?.CLOUDFLARE_R2_BUCKET ||
    'tickmint-case-data'
  ).trim();

  return { accountId, apiToken, r2Bucket };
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

export async function fetchRemoteCase(
  caseId: string,
  customConfig?: Partial<CloudflareR2Config>,
): Promise<RemoteCaseResponse> {
  const cleanId = caseId.trim();
  if (!cleanId) {
    throw new Error('Case ID cannot be empty');
  }

  const baseConfig = getCloudflareConfig();
  const config = { ...baseConfig, ...customConfig };

  const candidateRequests: Array<{
    url: string;
    headers?: Record<string, string>;
  }> = [];

  if (config.accountId && config.apiToken) {
    const authHeaders = {
      Authorization: `Bearer ${config.apiToken}`,
    };
    candidateRequests.push({
      url: `/api/cloudflare/accounts/${config.accountId}/r2/buckets/${config.r2Bucket}/objects/cases-data/${cleanId}.json.gz`,
      headers: authHeaders,
    });
    candidateRequests.push({
      url: `https://api.cloudflare.com/client/v4/accounts/${config.accountId}/r2/buckets/${config.r2Bucket}/objects/cases-data/${cleanId}.json.gz`,
      headers: authHeaders,
    });
    candidateRequests.push({
      url: `/api/cloudflare/accounts/${config.accountId}/r2/buckets/${config.r2Bucket}/objects/${cleanId}.json.gz`,
      headers: authHeaders,
    });
    candidateRequests.push({
      url: `https://api.cloudflare.com/client/v4/accounts/${config.accountId}/r2/buckets/${config.r2Bucket}/objects/${cleanId}.json.gz`,
      headers: authHeaders,
    });
  }

  candidateRequests.push({ url: `/cases-data/${cleanId}.json.gz` });
  candidateRequests.push({ url: `/${cleanId}.json.gz` });
  candidateRequests.push({ url: `/cases-data/${cleanId}.json` });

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
      const data = standardizeChartData(parsed);

      const rawData = data as unknown as Record<string, unknown>;
      const title =
        (typeof data.title === 'string' && data.title.trim()) ||
        (typeof rawData.scenario === 'string' &&
          String(rawData.scenario).trim()) ||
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
    } catch (err) {
      lastError = err as Error;
    }
  }

  throw lastError || new Error(`Case '${cleanId}' not found on server.`);
}
