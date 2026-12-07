export const CASE_PROGRESS_KEY_PREFIX = 'forex_chart_case_progress:';
export const CASE_PROGRESS_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const MAX_STORED_CASE_PROGRESS_KEYS = 50;

export interface CaseProgressRecord {
  itemId: string;
  updatedAt: number;
}

export interface PruneCaseProgressOptions {
  now?: number;
  ttlMs?: number;
  maxEntries?: number;
  preserveCaseId?: string | null;
}

function getStorage(): Storage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
    if (typeof globalThis !== 'undefined' && globalThis.localStorage) {
      return globalThis.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

export function getCaseProgressStorageKey(caseId: string): string {
  const cleanCaseId = caseId.trim();
  return `${CASE_PROGRESS_KEY_PREFIX}${encodeURIComponent(cleanCaseId)}`;
}

function parseRecord(raw: string | null): CaseProgressRecord | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return null;
    const record = parsed as Record<string, unknown>;
    if (
      typeof record.itemId !== 'string' ||
      record.itemId.trim().length === 0 ||
      typeof record.updatedAt !== 'number' ||
      !Number.isFinite(record.updatedAt) ||
      record.updatedAt <= 0
    ) {
      return null;
    }
    return {
      itemId: record.itemId.trim(),
      updatedAt: record.updatedAt,
    };
  } catch {
    return null;
  }
}

export function getSavedCaseItemId(
  caseId: string | null | undefined,
  options?: { now?: number; ttlMs?: number },
): string | null {
  const cleanCaseId = caseId?.trim();
  if (!cleanCaseId) return null;

  const storage = getStorage();
  if (!storage) return null;

  const key = getCaseProgressStorageKey(cleanCaseId);
  const now = options?.now ?? Date.now();
  const ttlMs = options?.ttlMs ?? CASE_PROGRESS_TTL_MS;

  try {
    const raw = storage.getItem(key);
    if (raw === null) return null;

    const record = parseRecord(raw);
    if (!record || now - record.updatedAt > ttlMs) {
      try {
        storage.removeItem(key);
      } catch {}
      return null;
    }

    return record.itemId;
  } catch {
    return null;
  }
}

export function resolveCaseItemIndex(
  cases: ReadonlyArray<{ id: string }>,
  savedItemId: string | null | undefined,
): number {
  if (cases.length === 0) return 0;
  const cleanItemId = savedItemId?.trim();
  if (!cleanItemId) return 0;

  const idx = cases.findIndex((c) => c.id === cleanItemId);
  return idx >= 0 ? idx : 0;
}

export function removeCaseItemProgress(
  caseId: string | null | undefined,
): void {
  const cleanCaseId = caseId?.trim();
  if (!cleanCaseId) return;

  const storage = getStorage();
  if (!storage) return;

  try {
    storage.removeItem(getCaseProgressStorageKey(cleanCaseId));
  } catch {}
}

export function pruneUnusedCaseProgressKeys(
  options?: PruneCaseProgressOptions,
): number {
  const storage = getStorage();
  if (!storage) return 0;

  const now = options?.now ?? Date.now();
  const ttlMs = options?.ttlMs ?? CASE_PROGRESS_TTL_MS;
  const maxEntries = Math.max(
    0,
    options?.maxEntries ?? MAX_STORED_CASE_PROGRESS_KEYS,
  );
  const preserveKey = options?.preserveCaseId?.trim()
    ? getCaseProgressStorageKey(options.preserveCaseId)
    : null;

  const matchingKeys: string[] = [];
  try {
    for (let i = 0; i < storage.length; i++) {
      const k = storage.key(i);
      if (k && k.startsWith(CASE_PROGRESS_KEY_PREFIX)) {
        matchingKeys.push(k);
      }
    }
  } catch {
    return 0;
  }

  let removedCount = 0;
  const validEntries: Array<{ key: string; updatedAt: number }> = [];

  for (const key of matchingKeys) {
    try {
      const record = parseRecord(storage.getItem(key));
      if (!record) {
        storage.removeItem(key);
        removedCount++;
        continue;
      }

      if (key !== preserveKey && now - record.updatedAt > ttlMs) {
        storage.removeItem(key);
        removedCount++;
        continue;
      }

      validEntries.push({ key, updatedAt: record.updatedAt });
    } catch {
      try {
        storage.removeItem(key);
        removedCount++;
      } catch {}
    }
  }

  if (validEntries.length > maxEntries) {
    validEntries.sort((a, b) => {
      if (a.key === preserveKey && b.key !== preserveKey) return -1;
      if (b.key === preserveKey && a.key !== preserveKey) return 1;
      return b.updatedAt - a.updatedAt;
    });

    for (let i = maxEntries; i < validEntries.length; i++) {
      const entry = validEntries[i];
      if (!entry || entry.key === preserveKey) continue;
      try {
        storage.removeItem(entry.key);
        removedCount++;
      } catch {}
    }
  }

  return removedCount;
}

export function saveCaseItemProgress(
  caseId: string | null | undefined,
  itemId: string | null | undefined,
  options?: Omit<PruneCaseProgressOptions, 'preserveCaseId'>,
): void {
  const cleanCaseId = caseId?.trim();
  const cleanItemId = itemId?.trim();
  if (!cleanCaseId || !cleanItemId) return;

  const storage = getStorage();
  if (!storage) return;

  const now = options?.now ?? Date.now();
  const key = getCaseProgressStorageKey(cleanCaseId);
  const payload = JSON.stringify({
    itemId: cleanItemId,
    updatedAt: now,
  });

  try {
    storage.setItem(key, payload);
  } catch {
    const baseMax = options?.maxEntries ?? MAX_STORED_CASE_PROGRESS_KEYS;
    pruneUnusedCaseProgressKeys({
      ...options,
      now,
      maxEntries: Math.max(1, Math.floor(baseMax / 2)),
      preserveCaseId: cleanCaseId,
    });
    try {
      storage.setItem(key, payload);
    } catch {
      return;
    }
  }

  pruneUnusedCaseProgressKeys({
    ...options,
    now,
    preserveCaseId: cleanCaseId,
  });
}
