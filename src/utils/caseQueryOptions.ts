import { QueryClient, queryOptions } from '@tanstack/react-query';
import {
  fetchCaseManifest,
  fetchCaseItemData,
  isValidGuid,
  CaseHttpError,
  type CaseManifestItem,
  type CloudflareConfig,
} from './cloudCaseService.js';

export const CASE_QUERY_STALE_TIME_MS = 86400 * 1000;

export function isNotFoundError(error: unknown): boolean {
  if (error instanceof CaseHttpError && error.status === 404) {
    return true;
  }
  if (
    typeof error === 'object' &&
    error !== null &&
    (error as { status?: unknown }).status === 404
  ) {
    return true;
  }
  if (error instanceof Error) {
    return /\b404\b|not found/i.test(error.message);
  }
  return false;
}

export function shouldRetryCaseQuery(
  failureCount: number,
  error: unknown,
): boolean {
  if (isNotFoundError(error)) {
    return false;
  }
  if (error instanceof CaseHttpError && error.status === 429) {
    return false;
  }
  if (error instanceof Error && /\b429\b/.test(error.message)) {
    return false;
  }
  return failureCount < 1;
}

export function createAppQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: CASE_QUERY_STALE_TIME_MS,
        gcTime: CASE_QUERY_STALE_TIME_MS,
        retry: shouldRetryCaseQuery,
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
  const validGuid = isValidGuid(caseId);
  return queryOptions({
    queryKey: ['case-manifest', caseId ?? ''] as const,
    queryFn: () => {
      if (!caseId || !validGuid) {
        return Promise.reject(new CaseHttpError('Case not found', 404));
      }
      return fetchCaseManifest(caseId, customConfig);
    },
    enabled: validGuid,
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
