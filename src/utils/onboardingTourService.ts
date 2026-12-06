import { driver, type DriveStep } from 'driver.js';

export const ONBOARDING_TOUR_STORAGE_KEY = 'forex_chart_onboarding_tour';

export type TourStepId =
  | 'chart'
  | 'case-selector'
  | 'timeframe-selector'
  | 'replay-bar'
  | 'info'
  | 'elements'
  | 'news';

const VALID_STEP_IDS = new Set<TourStepId>([
  'chart',
  'case-selector',
  'timeframe-selector',
  'replay-bar',
  'info',
  'elements',
  'news',
]);

export interface TourContext {
  hasCaseSelector: boolean;
  hasTimeframeSelector: boolean;
  hasReplayBar: boolean;
  hasInfo: boolean;
  hasElements: boolean;
  hasNews: boolean;
}

export interface OnboardingTourState {
  seenSteps: TourStepId[];
  dontRemindAgain: boolean;
}

export interface OnboardingStepDefinition {
  id: TourStepId;
  step: DriveStep;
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

export function getOnboardingTourState(): OnboardingTourState {
  const fallback: OnboardingTourState = {
    seenSteps: [],
    dontRemindAgain: false,
  };
  const storage = getStorage();
  if (!storage) return fallback;

  try {
    const raw = storage.getItem(ONBOARDING_TOUR_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return fallback;

    const record = parsed as Record<string, unknown>;
    const seenSteps = Array.isArray(record.seenSteps)
      ? Array.from(
          new Set(
            record.seenSteps.filter(
              (s): s is TourStepId =>
                typeof s === 'string' && VALID_STEP_IDS.has(s as TourStepId),
            ),
          ),
        )
      : [];
    const dontRemindAgain = record.dontRemindAgain === true;
    return { seenSteps, dontRemindAgain };
  } catch {
    return fallback;
  }
}

function saveOnboardingTourState(state: OnboardingTourState): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.setItem(ONBOARDING_TOUR_STORAGE_KEY, JSON.stringify(state));
  } catch {}
}

export function markOnboardingStepSeen(stepId: TourStepId): void {
  const current = getOnboardingTourState();
  if (current.seenSteps.includes(stepId)) return;
  saveOnboardingTourState({
    ...current,
    seenSteps: [...current.seenSteps, stepId],
  });
}

export function setOnboardingDontRemindAgain(dontRemindAgain: boolean): void {
  const current = getOnboardingTourState();
  saveOnboardingTourState({
    ...current,
    dontRemindAgain,
  });
}

export function buildOnboardingTourSteps(
  ctx: TourContext,
): OnboardingStepDefinition[] {
  const steps: OnboardingStepDefinition[] = [
    {
      id: 'chart',
      step: {
        element: '#tour-chart-area',
        popover: {
          title: 'Main Chart Area',
          description:
            'Scroll to zoom, drag to pan, and hover to inspect candlesticks and price levels. Right-click anywhere on the chart to reset the view.',
          align: 'center',
        },
      },
    },
  ];

  if (ctx.hasCaseSelector) {
    steps.push({
      id: 'case-selector',
      step: {
        element: '#tour-case-selector',
        popover: {
          title: 'Case Selector',
          description:
            'Switch between cases using the arrows, grouped dropdown menu, or Ctrl + Left/Right. Your last viewed case item is saved automatically.',
          side: 'bottom',
          align: 'start',
        },
      },
    });
  }

  if (ctx.hasTimeframeSelector) {
    steps.push({
      id: 'timeframe-selector',
      step: {
        element: '#tour-timeframe-selector',
        popover: {
          title: 'Timeframe Switcher',
          description:
            'Switch between available timeframes by clicking here or pressing number keys 1, 2, 3...',
          side: 'bottom',
          align: 'start',
        },
      },
    });
  }

  if (ctx.hasReplayBar) {
    steps.push({
      id: 'replay-bar',
      step: {
        element: '#tour-replay-bar',
        popover: {
          title: 'Playback Bar',
          description:
            'Step through chart replay with Play/Pause (Space), Previous/Next (Left/Right arrows), progress scrubber, and adjustable playback speed (0.5x to 10x).',
          side: 'top',
          align: 'center',
        },
      },
    });
  }

  if (ctx.hasInfo) {
    steps.push({
      id: 'info',
      step: {
        element: '#btn-chart-info',
        popover: {
          title: 'Chart Info',
          description:
            "Hover or click to view the chart's time range, timeframe, and metadata details.",
          side: 'bottom',
          align: 'end',
        },
      },
    });
  }

  if (ctx.hasElements) {
    steps.push({
      id: 'elements',
      step: {
        element: '#btn-show-hide-item',
        popover: {
          title: 'Elements Manager',
          description:
            'Toggle visibility of chart drawings (lines, zones, POIs, Fibonaccis, and labels) individually or by timeframe.',
          side: 'bottom',
          align: 'end',
        },
      },
    });
  }

  if (ctx.hasNews) {
    steps.push({
      id: 'news',
      step: {
        element: '#tour-news-strip',
        popover: {
          title: 'News Events',
          description:
            'Economic news markers appear along the bottom of candles. Hover over any news icon to inspect its impact level, title, and release time.',
          side: 'top',
          align: 'center',
        },
      },
    });
  }

  return steps;
}

export function getUnseenOnboardingSteps(
  ctx: TourContext,
): OnboardingStepDefinition[] {
  const state = getOnboardingTourState();
  if (state.dontRemindAgain) {
    return [];
  }
  return buildOnboardingTourSteps(ctx).filter(
    (item) => !state.seenSteps.includes(item.id),
  );
}

export function buildHelpButtonPointerStep(): DriveStep {
  return {
    element: '#btn-start-tour',
    popover: {
      title: 'Reopen Guide Anytime',
      description:
        "You won't be reminded automatically again. Click this ? button anytime to replay the guided tour.",
      side: 'bottom',
      align: 'end',
    },
  };
}

export function showHelpButtonPointerTour(): (() => void) | null {
  if (typeof document === 'undefined') return null;
  if (!document.querySelector('#btn-start-tour')) return null;

  const pointerDriver = driver({
    showProgress: false,
    animate: true,
    allowClose: true,
    doneBtnText: 'Got it',
    showButtons: ['next', 'close'],
    popoverClass: 'tickmint-driver-popover',
    steps: [buildHelpButtonPointerStep()],
  });
  pointerDriver.drive();

  return () => {
    pointerDriver.destroy();
  };
}

export function startOnboardingTour(
  ctx: TourContext,
  options?: { mode?: 'auto' | 'manual'; onComplete?: () => void },
): (() => void) | null {
  if (typeof document === 'undefined') return null;

  const mode = options?.mode ?? 'auto';
  const rawDefs =
    mode === 'manual'
      ? buildOnboardingTourSteps(ctx)
      : getUnseenOnboardingSteps(ctx);

  const resolvedDefs: OnboardingStepDefinition[] = [];
  for (const def of rawDefs) {
    const selector = def.step.element;
    if (typeof selector === 'string') {
      if (document.querySelector(selector)) {
        resolvedDefs.push(def);
      } else if (
        selector === '#tour-replay-bar' &&
        document.querySelector('#btn-replay-toggle')
      ) {
        resolvedDefs.push({
          ...def,
          step: { ...def.step, element: '#btn-replay-toggle' },
        });
      } else if (
        selector === '#tour-news-strip' &&
        document.querySelector('#tour-chart-area')
      ) {
        resolvedDefs.push({
          ...def,
          step: { ...def.step, element: '#tour-chart-area' },
        });
      }
    } else {
      resolvedDefs.push(def);
    }
  }

  if (resolvedDefs.length === 0) return null;

  let activeDriver: ReturnType<typeof driver> | null = null;
  let pointerCleanup: (() => void) | null = null;
  let shouldShowHelpPointer = false;
  let isCleaningUp = false;

  activeDriver = driver({
    showProgress: true,
    animate: true,
    allowClose: true,
    nextBtnText: 'Next',
    prevBtnText: 'Previous',
    doneBtnText: 'Done',
    progressText: '{{current}} of {{total}}',
    popoverClass: 'tickmint-driver-popover',
    steps: resolvedDefs.map((d) => d.step),
    onHighlighted: (_el, _step, opts) => {
      const idx = opts.state.activeIndex;
      if (typeof idx === 'number' && resolvedDefs[idx]) {
        markOnboardingStepSeen(resolvedDefs[idx]!.id);
      }
    },
    onPopoverRender: (popover) => {
      if (
        popover.wrapper.querySelector('.tickmint-driver-dont-remind') !== null
      ) {
        return;
      }

      const label = document.createElement('label');
      label.className = 'tickmint-driver-dont-remind';

      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.checked = getOnboardingTourState().dontRemindAgain;

      const text = document.createElement('span');
      text.textContent = "Don't remind me again";

      label.appendChild(checkbox);
      label.appendChild(text);

      checkbox.addEventListener('change', () => {
        setOnboardingDontRemindAgain(checkbox.checked);
        shouldShowHelpPointer = checkbox.checked;
      });

      popover.wrapper.insertBefore(label, popover.footer);
    },
    onDestroyed: () => {
      if (!isCleaningUp && shouldShowHelpPointer) {
        shouldShowHelpPointer = false;
        pointerCleanup = showHelpButtonPointerTour();
      }
      options?.onComplete?.();
    },
  });

  activeDriver.drive();

  return () => {
    isCleaningUp = true;
    activeDriver?.destroy();
    pointerCleanup?.();
  };
}
