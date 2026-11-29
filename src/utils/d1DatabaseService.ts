import {
  type D1Case,
  type D1CaseItem,
  type D1CaseWithItems,
  type D1ApiResponse,
} from '../types/database.js';
import {
  getCloudflareConfig,
  type CloudflareConfig,
} from './cloudCaseService.js';

const CLOUDFLARE_API_BASE = 'https://api.cloudflare.com/client/v4';

export async function queryD1<T>(
  sql: string,
  params: unknown[] = [],
  customConfig?: Partial<CloudflareConfig>,
): Promise<T[]> {
  const baseConfig = getCloudflareConfig();
  const config = { ...baseConfig, ...customConfig };

  if (!config.accountId || !config.d1DatabaseId) {
    throw new Error('Cloudflare Account ID or D1 Database ID is missing.');
  }

  const token = config.d1ApiToken || config.apiToken;
  if (!token) {
    throw new Error('Cloudflare D1 API Token is missing.');
  }

  const authHeaders = {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  };

  const candidateUrls = [
    `/api/cloudflare/accounts/${config.accountId}/d1/database/${config.d1DatabaseId}/query`,
    `${CLOUDFLARE_API_BASE}/accounts/${config.accountId}/d1/database/${config.d1DatabaseId}/query`,
  ];

  let lastError: Error | null = null;

  for (const url of candidateUrls) {
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ sql, params }),
      });

      if (!response.ok) {
        throw new Error(
          `D1 API request failed with status: ${response.status}`,
        );
      }

      const body = (await response.json()) as D1ApiResponse<T>;
      if (!body.success) {
        const errorMsg =
          body.errors?.map((e) => e.message).join(', ') ||
          'Unknown D1 query error';
        throw new Error(`D1 query execution error: ${errorMsg}`);
      }

      const firstResult = body.result?.[0];
      return firstResult?.results || [];
    } catch (err) {
      lastError = err instanceof Error ? err : new Error(String(err));
    }
  }

  throw (
    lastError || new Error('Failed to execute D1 query on all candidate URLs.')
  );
}

export async function fetchCaseWithItemsFromD1(
  caseId: string,
  customConfig?: Partial<CloudflareConfig>,
): Promise<D1CaseWithItems | null> {
  const cleanId = caseId.trim();
  if (!cleanId) return null;

  try {
    let cases: D1Case[];
    try {
      cases = await queryD1<D1Case>(
        'SELECT id, name, title, description, group_name, created_at, updated_at FROM cases WHERE id = ? LIMIT 1',
        [cleanId],
        customConfig,
      );
    } catch {
      cases = await queryD1<D1Case>(
        'SELECT id, name, title, description, category AS group_name, created_at, updated_at FROM cases WHERE id = ? LIMIT 1',
        [cleanId],
        customConfig,
      );
    }

    if (!cases || cases.length === 0 || !cases[0]) {
      return null;
    }

    const currentCase = cases[0];
    let items: D1CaseItem[] = [];
    try {
      items = await queryD1<D1CaseItem>(
        'SELECT id, case_id, name, title, description, group_name, order_index, r2_key, created_at, updated_at FROM case_items WHERE case_id = ? ORDER BY order_index ASC, id ASC',
        [cleanId],
        customConfig,
      );
    } catch {
      items = [];
    }

    if (items.length === 0) {
      try {
        items = await queryD1<D1CaseItem>(
          'SELECT id, case_id, name, title, description, NULL AS group_name, order_index, r2_key, created_at, updated_at FROM case_scenarios WHERE case_id = ? ORDER BY order_index ASC, id ASC',
          [cleanId],
          customConfig,
        );
      } catch {
        items = [];
      }
    }

    return {
      ...currentCase,
      items: items || [],
    };
  } catch (err) {
    console.warn(`Could not fetch case "${caseId}" from D1:`, err);
    return null;
  }
}

export async function fetchAllCasesFromD1(
  customConfig?: Partial<CloudflareConfig>,
): Promise<D1Case[]> {
  try {
    return await queryD1<D1Case>(
      'SELECT id, name, title, description, group_name, created_at, updated_at FROM cases ORDER BY group_name ASC, name ASC',
      [],
      customConfig,
    );
  } catch (err) {
    console.warn('Could not fetch cases list from D1:', err);
    return [];
  }
}
