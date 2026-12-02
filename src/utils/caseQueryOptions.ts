import { QueryClient, queryOptions } from '@tanstack/react-query';
import {
  fetchCaseManifest,
  fetchCaseItemData,
  type CaseManifestItem,
  type CloudflareConfig,
} from './cloudCaseService.js';

export const CASE_QUERY_STALE_TIME_MS = 86400 * 1000;

export function createAppQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: CASE_QUERY_STALE_TIME_MS,
        gcTime: CASE_QUERY_STALE_TIME_MS,
        retry: 1,
        refetchOnWindowFocus: false,
        refetchOnReconnect: false,
      },
    },
  });
}

export function caseManifestQueryOptions(
  caseId: string | null,
  customConfig?: Partial<CloudflareConfig>,
) {
  return queryOptions({
    queryKey: ['case-manifest', caseId ?? ''] as const,
    queryFn: () => {
      if (!caseId) {
        throw new Error('Case ID cannot be empty');
      }
      return fetchCaseManifest(caseId, customConfig);
    },
    enabled: Boolean(caseId),
  });
}

export function caseItemQueryOptions(
  item: CaseManifestItem | null,
  customConfig?: Partial<CloudflareConfig>,
) {
  return queryOptions({
    queryKey: [
      'case-item',
      item?.caseId ?? '',
      item?.id ?? '',
      item?.r2Key ?? '',
    ] as const,
    queryFn: () => {
      if (!item) {
        throw new Error('Case item cannot be empty');
      }
      return fetchCaseItemData(item, customConfig);
    },
    enabled: Boolean(item),
  });
}
