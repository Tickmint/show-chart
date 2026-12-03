import { describe, it, expect, beforeEach, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CASE_PROGRESS_KEY_PREFIX,
  CASE_PROGRESS_TTL_MS,
  MAX_STORED_CASE_PROGRESS_KEYS,
  getCaseProgressStorageKey,
  getSavedCaseItemId,
  saveCaseItemProgress,
  removeCaseItemProgress,
  resolveCaseItemIndex,
  pruneUnusedCaseProgressKeys,
} from '../src/utils/caseProgressService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const root = path.resolve(__dirname, '..');

function createMockStorage() {
  const store = new Map<string, string>();
  const storage: Storage = {
    get length() {
      return store.size;
    },
    clear: () => {
      store.clear();
    },
    getItem: (key: string) => store.get(key) ?? null,
    key: (index: number) => Array.from(store.keys())[index] ?? null,
    removeItem: (key: string) => {
      store.delete(key);
    },
    setItem: (key: string, value: string) => {
      store.set(key, String(value));
    },
  };
  return { store, storage };
}

describe('Case Progress Persistence & Unused Key Cleanup', () => {
  let store: Map<string, string>;
  let mockStorage: Storage;

  beforeEach(() => {
    const created = createMockStorage();
    store = created.store;
    mockStorage = created.storage;

    vi.stubGlobal('localStorage', mockStorage);
    vi.stubGlobal('window', {
      localStorage: mockStorage,
    });
  });

  describe('Per-caseId persistence and restoration', () => {
    it('saves and restores progress independently for each caseId', () => {
      const now = 1_700_000_000_000;
      saveCaseItemProgress('case-a', 'item-3', { now });
      saveCaseItemProgress('case-b', 'item-2', { now: now + 100 });

      expect(getSavedCaseItemId('case-a', { now })).toBe('item-3');
      expect(getSavedCaseItemId('case-b', { now })).toBe('item-2');

      const rawA = store.get(getCaseProgressStorageKey('case-a'));
      expect(rawA).toBeDefined();
      expect(JSON.parse(rawA!)).toEqual({
        itemId: 'item-3',
        updatedAt: now,
      });
    });

    it('resolves exact index by itemId even when items are reordered', () => {
      const cases = [
        { id: 'item-1' },
        { id: 'item-2' },
        { id: 'item-3' },
        { id: 'item-4' },
      ];
      expect(resolveCaseItemIndex(cases, 'item-3')).toBe(2);

      const reordered = [{ id: 'item-4' }, { id: 'item-3' }, { id: 'item-1' }];
      expect(resolveCaseItemIndex(reordered, 'item-3')).toBe(1);
    });

    it('trims whitespace and ignores empty caseId or itemId', () => {
      const now = 1_700_000_000_000;
      saveCaseItemProgress('   ', 'item-1', { now });
      saveCaseItemProgress('case-a', '   ', { now });
      expect(store.size).toBe(0);

      saveCaseItemProgress('  case-a  ', '  item-2  ', { now });
      expect(getSavedCaseItemId(' case-a ', { now })).toBe('item-2');
    });
  });

  describe('Fallback to Case 1 when saved item is deleted', () => {
    it('falls back to index 0 (Case 1) when saved itemId is missing from cases', () => {
      const cases = [{ id: 'item-1' }, { id: 'item-2' }, { id: 'item-4' }];
      expect(resolveCaseItemIndex(cases, 'item-deleted')).toBe(0);
      expect(resolveCaseItemIndex(cases, null)).toBe(0);
      expect(resolveCaseItemIndex([], 'item-1')).toBe(0);
    });

    it('overwrites deleted itemId in localStorage when saving fallback Case 1', () => {
      const now = 1_700_000_000_000;
      saveCaseItemProgress('case-a', 'item-deleted', { now });

      const updatedCases = [{ id: 'item-1' }, { id: 'item-2' }];
      const resolvedIndex = resolveCaseItemIndex(
        updatedCases,
        getSavedCaseItemId('case-a', { now }),
      );
      expect(resolvedIndex).toBe(0);

      const fallbackItem = updatedCases[resolvedIndex]!;
      saveCaseItemProgress('case-a', fallbackItem.id, { now: now + 1000 });
      expect(getSavedCaseItemId('case-a', { now: now + 1000 })).toBe('item-1');
    });
  });

  describe('Automatic cleanup of unused keys', () => {
    it('removes expired keys older than TTL during pruning and reading', () => {
      const baseNow = 1_700_000_000_000;
      const expiredTime = baseNow - CASE_PROGRESS_TTL_MS - 1;

      store.set(
        getCaseProgressStorageKey('old-case'),
        JSON.stringify({ itemId: 'item-2', updatedAt: expiredTime }),
      );
      store.set(
        getCaseProgressStorageKey('fresh-case'),
        JSON.stringify({ itemId: 'item-3', updatedAt: baseNow - 1000 }),
      );

      expect(getSavedCaseItemId('old-case', { now: baseNow })).toBeNull();
      expect(store.has(getCaseProgressStorageKey('old-case'))).toBe(false);
      expect(getSavedCaseItemId('fresh-case', { now: baseNow })).toBe('item-3');

      store.set(
        getCaseProgressStorageKey('another-old'),
        JSON.stringify({ itemId: 'item-5', updatedAt: expiredTime }),
      );
      const removed = pruneUnusedCaseProgressKeys({ now: baseNow });
      expect(removed).toBe(1);
      expect(store.has(getCaseProgressStorageKey('another-old'))).toBe(false);
      expect(store.has(getCaseProgressStorageKey('fresh-case'))).toBe(true);
    });

    it('enforces LRU maxEntries cap while always preserving preserveCaseId', () => {
      const baseNow = 1_700_000_000_000;
      expect(MAX_STORED_CASE_PROGRESS_KEYS).toBe(50);

      for (let i = 1; i <= 5; i++) {
        store.set(
          getCaseProgressStorageKey(`case-${i}`),
          JSON.stringify({ itemId: `item-${i}`, updatedAt: baseNow + i * 100 }),
        );
      }

      const removed = pruneUnusedCaseProgressKeys({
        now: baseNow + 1000,
        maxEntries: 3,
        preserveCaseId: 'case-1',
      });

      expect(removed).toBe(2);
      expect(store.has(getCaseProgressStorageKey('case-1'))).toBe(true);
      expect(store.has(getCaseProgressStorageKey('case-5'))).toBe(true);
      expect(store.has(getCaseProgressStorageKey('case-4'))).toBe(true);
      expect(store.has(getCaseProgressStorageKey('case-2'))).toBe(false);
      expect(store.has(getCaseProgressStorageKey('case-3'))).toBe(false);
    });

    it('deletes corrupted or malformed entries under the progress prefix', () => {
      const now = 1_700_000_000_000;
      store.set(`${CASE_PROGRESS_KEY_PREFIX}bad-json`, '{not-json');
      store.set(
        `${CASE_PROGRESS_KEY_PREFIX}missing-item`,
        JSON.stringify({ updatedAt: now }),
      );
      store.set(
        `${CASE_PROGRESS_KEY_PREFIX}bad-time`,
        JSON.stringify({ itemId: 'item-1', updatedAt: -5 }),
      );

      const removed = pruneUnusedCaseProgressKeys({ now });
      expect(removed).toBe(3);
      expect(store.size).toBe(0);
    });

    it('removes key for deleted or missing caseId via removeCaseItemProgress', () => {
      const now = 1_700_000_000_000;
      saveCaseItemProgress('missing-case', 'item-2', { now });
      expect(store.has(getCaseProgressStorageKey('missing-case'))).toBe(true);

      removeCaseItemProgress('missing-case');
      expect(store.has(getCaseProgressStorageKey('missing-case'))).toBe(false);
    });

    it('never deletes unrelated localStorage keys like forex_chart_theme', () => {
      const now = 1_700_000_000_000;
      store.set('forex_chart_theme', 'dark');
      store.set('custom_user_setting', 'keep-me');
      store.set(
        getCaseProgressStorageKey('expired-case'),
        JSON.stringify({
          itemId: 'item-1',
          updatedAt: now - CASE_PROGRESS_TTL_MS - 5000,
        }),
      );

      pruneUnusedCaseProgressKeys({ now, maxEntries: 0 });

      expect(store.get('forex_chart_theme')).toBe('dark');
      expect(store.get('custom_user_setting')).toBe('keep-me');
      expect(store.has(getCaseProgressStorageKey('expired-case'))).toBe(false);
    });

    it('handles QuotaExceededError on setItem by pruning and retrying without crashing', () => {
      const now = 1_700_000_000_000;
      for (let i = 1; i <= 4; i++) {
        store.set(
          getCaseProgressStorageKey(`old-${i}`),
          JSON.stringify({ itemId: `item-${i}`, updatedAt: now + i }),
        );
      }

      let failedOnce = false;
      const quotaStorage: Storage = {
        ...mockStorage,
        get length() {
          return store.size;
        },
        key: (index: number) => Array.from(store.keys())[index] ?? null,
        setItem: (key: string, value: string) => {
          if (!failedOnce) {
            failedOnce = true;
            throw new Error('QuotaExceededError');
          }
          store.set(key, String(value));
        },
      };

      vi.stubGlobal('localStorage', quotaStorage);
      vi.stubGlobal('window', { localStorage: quotaStorage });

      expect(() =>
        saveCaseItemProgress('new-case', 'item-9', {
          now: now + 1000,
          maxEntries: 4,
        }),
      ).not.toThrow();
      expect(getSavedCaseItemId('new-case', { now: now + 1000 })).toBe(
        'item-9',
      );
    });

    it('does not crash when localStorage.getItem throws', () => {
      const throwingStorage: Storage = {
        ...mockStorage,
        getItem: () => {
          throw new Error('SecurityError');
        },
      };
      vi.stubGlobal('localStorage', throwingStorage);
      vi.stubGlobal('window', { localStorage: throwingStorage });

      expect(getSavedCaseItemId('case-a')).toBeNull();
      expect(() => pruneUnusedCaseProgressKeys()).not.toThrow();
    });
  });

  describe('App integration', () => {
    it('integrates caseProgressService helpers in src/App.tsx', () => {
      const appSource = fs.readFileSync(
        path.join(root, 'src', 'App.tsx'),
        'utf8',
      );
      expect(appSource).toContain('caseProgressService');
      expect(appSource).toContain('getSavedCaseItemId');
      expect(appSource).toContain('saveCaseItemProgress');
      expect(appSource).toContain('removeCaseItemProgress');
      expect(appSource).toContain('resolveCaseItemIndex');
      expect(appSource).toContain('pruneUnusedCaseProgressKeys');
    });
  });
});
