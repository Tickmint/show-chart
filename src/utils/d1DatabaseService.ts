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
  if (customConfig === undefined) {
    const response = await fetch('/api/cloudflare/d1/query', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ sql, params }),
    });

    if (!response.ok) {
      throw new Error(`D1 API request failed with status: ${response.status}`);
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
  }

  const baseConfig = getCloudflareConfig();
  const config = { ...baseConfig, ...customConfig };

  if (!config.accountId || !config.d1DatabaseId) {
    throw new Error('Cloudflare Account ID or D1 Database ID is missing.');
  }

  const token = config.apiToken;
  if (!token) {
    throw new Error('Cloudflare API Token is missing.');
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
    let cases: D1Case[] = [];
    try {
      cases = await queryD1<D1Case>(
        'SELECT id, name FROM cases WHERE id = ? LIMIT 1',
        [cleanId],
        customConfig,
      );
    } catch {
      try {
        cases = await queryD1<D1Case>(
          'SELECT id, name, category AS group_name FROM cases WHERE id = ? LIMIT 1',
          [cleanId],
          customConfig,
        );
      } catch {
        cases = [];
      }
    }

    let resolvedCaseId = cleanId;
    let currentCase = cases[0] || null;

    if (!currentCase) {
      let itemLookup: Array<{
        id: string;
        case_id: string | null;
        group_id: string | null;
        group_case_id?: string | null;
      }> = [];

      try {
        itemLookup = await queryD1<{
          id: string;
          case_id: string | null;
          group_id: string | null;
          group_case_id?: string | null;
        }>(
          'SELECT ci.id, ci.case_id, ci.group_id, cg.case_id AS group_case_id FROM case_items ci LEFT JOIN case_groups cg ON ci.group_id = cg.id WHERE ci.id = ? LIMIT 1',
          [cleanId],
          customConfig,
        );
      } catch {
        try {
          itemLookup = await queryD1<{
            id: string;
            case_id: string | null;
            group_id: string | null;
          }>(
            'SELECT id, case_id, NULL as group_id FROM case_items WHERE id = ? LIMIT 1',
            [cleanId],
            customConfig,
          );
        } catch {
          try {
            itemLookup = await queryD1<{
              id: string;
              case_id: string | null;
              group_id: string | null;
            }>(
              'SELECT id, case_id, NULL as group_id FROM case_scenarios WHERE id = ? LIMIT 1',
              [cleanId],
              customConfig,
            );
          } catch {
            itemLookup = [];
          }
        }
      }

      if (itemLookup.length > 0 && itemLookup[0]) {
        const parentId =
          itemLookup[0].case_id || itemLookup[0].group_case_id || null;
        if (parentId) {
          resolvedCaseId = parentId;
          try {
            const parentCases = await queryD1<D1Case>(
              'SELECT id, name FROM cases WHERE id = ? LIMIT 1',
              [resolvedCaseId],
              customConfig,
            );
            if (parentCases.length > 0 && parentCases[0]) {
              currentCase = parentCases[0];
            }
          } catch {
            currentCase = null;
          }
        }
      }
    }

    if (!currentCase) {
      try {
        const nameMatches = await queryD1<D1Case>(
          'SELECT id, name FROM cases WHERE name = ? LIMIT 1',
          [cleanId],
          customConfig,
        );
        if (nameMatches.length > 0 && nameMatches[0]) {
          currentCase = nameMatches[0];
          resolvedCaseId = currentCase.id;
        }
      } catch {
        currentCase = null;
      }
    }

    if (!currentCase) {
      return null;
    }

    let items: D1CaseItem[] = [];
    try {
      items = await queryD1<D1CaseItem>(
        'SELECT ci.id, ci.case_id, ci.group_id, ci.title, ci.r2_key, cg.name AS group_name FROM case_items ci LEFT JOIN case_groups cg ON ci.group_id = cg.id WHERE ci.case_id = ? OR cg.case_id = ? OR ci.id = ? ORDER BY ci.id ASC',
        [resolvedCaseId, resolvedCaseId, resolvedCaseId],
        customConfig,
      );
    } catch {
      items = [];
    }

    if (items.length === 0) {
      try {
        items = await queryD1<D1CaseItem>(
          'SELECT id, case_id, NULL AS group_id, title, r2_key, NULL AS group_name FROM case_items WHERE case_id = ? ORDER BY id ASC',
          [resolvedCaseId],
          customConfig,
        );
      } catch {
        items = [];
      }
    }

    if (items.length === 0) {
      try {
        items = await queryD1<D1CaseItem>(
          'SELECT id, case_id, NULL AS group_id, r2_key, NULL AS group_name FROM case_scenarios WHERE case_id = ? ORDER BY id ASC',
          [resolvedCaseId],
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
      'SELECT id, name FROM cases ORDER BY name ASC',
      [],
      customConfig,
    );
  } catch (err) {
    console.warn('Could not fetch cases list from D1:', err);
    return [];
  }
}
