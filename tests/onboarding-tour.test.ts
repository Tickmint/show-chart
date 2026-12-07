import { describe, it, expect, beforeEach, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ONBOARDING_TOUR_STORAGE_KEY,
  getOnboardingTourState,
  markOnboardingStepSeen,
  setOnboardingDontRemindAgain,
  buildOnboardingTourSteps,
  getUnseenOnboardingSteps,
  buildHelpButtonPointerStep,
  type TourContext,
} from '../src/utils/onboardingTourService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const root = path.resolve(__dirname, '..');

function createMockStorage() {
  const store = new Map<string, string>();
  const storage: Storage = {
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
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

const FULL_CONTEXT: TourContext = {
  hasCaseSelector: true,
  hasTimeframeSelector: true,
  hasReplayBar: true,
  hasInfo: true,
  hasElements: true,
  hasNews: true,
};

describe('Driver.js Onboarding Tour (English, Progressive Discovery & Dont Remind)', () => {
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

  it('tracks seen steps per feature and auto-shows only newly available unseen elements', () => {
    expect(getOnboardingTourState()).toEqual({
      seenSteps: [],
      dontRemindAgain: false,
    });

    const initialCtx: TourContext = {
      hasCaseSelector: false,
      hasTimeframeSelector: false,
      hasReplayBar: false,
      hasInfo: true,
      hasElements: true,
      hasNews: false,
    };

    const initialUnseen = getUnseenOnboardingSteps(initialCtx);
    expect(initialUnseen.map((s) => s.id)).toEqual([
      'chart',
      'info',
      'elements',
    ]);

    markOnboardingStepSeen('chart');
    markOnboardingStepSeen('info');
    markOnboardingStepSeen('elements');

    expect(getUnseenOnboardingSteps(initialCtx)).toEqual([]);

    const richerCtx: TourContext = {
      hasCaseSelector: true,
      hasTimeframeSelector: false,
      hasReplayBar: true,
      hasInfo: true,
      hasElements: true,
      hasNews: true,
    };

    const newlyUnseen = getUnseenOnboardingSteps(richerCtx);
    expect(newlyUnseen.map((s) => s.id)).toEqual([
      'case-selector',
      'replay-bar',
      'news',
    ]);
  });

  it('builds all 7 tour steps when all features are active', () => {
    const defs = buildOnboardingTourSteps(FULL_CONTEXT);
    expect(defs.map((d) => d.id)).toEqual([
      'chart',
      'case-selector',
      'timeframe-selector',
      'replay-bar',
      'info',
      'elements',
      'news',
    ]);

    const selectors = defs.map((d) => d.step.element);
    expect(selectors).toContain('#tour-chart-area');
    expect(selectors).toContain('#tour-case-selector');
    expect(selectors).toContain('#tour-timeframe-selector');
    expect(selectors).toContain('#tour-replay-bar');
    expect(selectors).toContain('#btn-chart-info');
    expect(selectors).toContain('#btn-show-hide-item');
    expect(selectors).toContain('#tour-news-strip');

    const newsStep = defs.find((d) => d.id === 'news');
    expect(newsStep?.step.element).toBe('#tour-news-strip');
    expect(newsStep?.step.popover?.side).toBe('top');
    expect(newsStep?.step.popover?.align).toBe('center');
  });

  it('suppresses automatic tour when dontRemindAgain is enabled while preserving manual replay and ? pointer', () => {
    setOnboardingDontRemindAgain(true);
    expect(getOnboardingTourState().dontRemindAgain).toBe(true);
    expect(getUnseenOnboardingSteps(FULL_CONTEXT)).toEqual([]);
    expect(buildOnboardingTourSteps(FULL_CONTEXT)).toHaveLength(7);

    const pointerStep = buildHelpButtonPointerStep();
    expect(pointerStep.element).toBe('#btn-start-tour');
    expect(String(pointerStep.popover?.description ?? '')).toContain('?');

    const allTexts = [
      ...buildOnboardingTourSteps(FULL_CONTEXT).flatMap((d) => [
        d.step.popover?.title ?? '',
        d.step.popover?.description ?? '',
      ]),
      pointerStep.popover?.title ?? '',
      pointerStep.popover?.description ?? '',
    ];

    for (const text of allTexts) {
      expect(text.length).toBeGreaterThan(0);
      expect(text).not.toMatch(/[^\x20-\x7E]/);
    }
  });

  it('handles corrupted JSON or throwing localStorage gracefully', () => {
    store.set(ONBOARDING_TOUR_STORAGE_KEY, '{corrupted-json');
    expect(getOnboardingTourState()).toEqual({
      seenSteps: [],
      dontRemindAgain: false,
    });

    const throwingStorage: Storage = {
      ...mockStorage,
      getItem: () => {
        throw new Error('SecurityError');
      },
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
    };
    vi.stubGlobal('localStorage', throwingStorage);
    vi.stubGlobal('window', { localStorage: throwingStorage });

    expect(getOnboardingTourState()).toEqual({
      seenSteps: [],
      dontRemindAgain: false,
    });
    expect(() => markOnboardingStepSeen('chart')).not.toThrow();
    expect(() => setOnboardingDontRemindAgain(true)).not.toThrow();
  });

  it('wires all tour target IDs, CSS import, and handlers in App.tsx, ReplayBar.tsx, and main.tsx', () => {
    const appSource = fs.readFileSync(
      path.join(root, 'src', 'App.tsx'),
      'utf8',
    );
    expect(appSource).toContain('tour-chart-area');
    expect(appSource).toContain('tour-case-selector');
    expect(appSource).toContain('tour-timeframe-selector');
    expect(appSource).toContain('btn-start-tour');
    expect(appSource).toContain('startOnboardingTour');
    expect(appSource).toContain('getUnseenOnboardingSteps');

    const replayBarSource = fs.readFileSync(
      path.join(root, 'src', 'components', 'Controls', 'ReplayBar.tsx'),
      'utf8',
    );
    expect(replayBarSource).toContain('tour-replay-bar');

    const mainSource = fs.readFileSync(
      path.join(root, 'src', 'main.tsx'),
      'utf8',
    );
    expect(mainSource).toContain('driver.js/dist/driver.css');

    const forexChartSource = fs.readFileSync(
      path.join(root, 'src', 'components', 'Chart', 'ForexChart.tsx'),
      'utf8',
    );
    expect(forexChartSource).toContain('tour-news-strip');
    expect(forexChartSource).toContain('pointer-events-none');
    expect(forexChartSource).toContain('priceScaleWidth');
    expect(forexChartSource).toContain('timeScaleHeight');

    const tourServiceSource = fs.readFileSync(
      path.join(root, 'src', 'utils', 'onboardingTourService.ts'),
      'utf8',
    );
    expect(tourServiceSource).toContain("selector === '#tour-news-strip'");
    expect(tourServiceSource).toContain('#tour-chart-area');
  });

  it('defers the ? button pointer until the tour finishes instead of interrupting on checkbox toggle', () => {
    const tourServiceSource = fs.readFileSync(
      path.join(root, 'src', 'utils', 'onboardingTourService.ts'),
      'utf8',
    );
    const changeStart = tourServiceSource.indexOf(
      "checkbox.addEventListener('change'",
    );
    const onDestroyedStart = tourServiceSource.indexOf('onDestroyed:');
    expect(changeStart).toBeGreaterThan(-1);
    expect(onDestroyedStart).toBeGreaterThan(changeStart);

    const changeBlock = tourServiceSource.slice(changeStart, onDestroyedStart);
    expect(changeBlock).toContain('shouldShowHelpPointer = checkbox.checked');
    expect(changeBlock).not.toContain('showHelpButtonPointerTour');
    expect(changeBlock).not.toContain('activeDriver?.destroy');

    const destroyedBlock = tourServiceSource.slice(onDestroyedStart);
    expect(destroyedBlock).toContain('!isCleaningUp && shouldShowHelpPointer');
    expect(destroyedBlock).toContain('showHelpButtonPointerTour()');
  });
});
