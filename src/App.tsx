import type React from 'react';
import {
  useState,
  useMemo,
  useRef,
  useEffect,
  useCallback,
  lazy,
  Suspense,
} from 'react';
import {
  Eye,
  EyeOff,
  Sun,
  Moon,
  ChevronLeft,
  ChevronRight,
  FolderOpen,
  Folder,
  Check,
  Info,
} from 'lucide-react';
import {
  type ForexChartData,
  type Drawing,
  type TimeframeData,
  type ChartElement,
  isPiboDrawing,
} from './types/chart.js';
import { type ThemeMode } from './types/theme.js';
import {
  getInitialTheme,
  saveTheme,
  applyThemeToDocument,
  THEME_STORAGE_KEY,
} from './utils/themeService.js';
import {
  canInheritTimeframe,
  getLargestTimeframe,
  parseTimeframeDuration,
} from './utils/timeframeService.js';
import {
  hasReplaySteps,
  getReplayStepCount,
  getStepMetadata,
  resolveChartDataAtStep,
} from './utils/replayService.js';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { type ForexChartRef } from './components/Chart/ForexChart.js';
import {
  extractCaseIdFromPath,
  getNextPrefetchIndex,
  type CaseManifestItem,
} from './utils/cloudCaseService.js';
import {
  caseManifestQueryOptions,
  caseItemQueryOptions,
} from './utils/caseQueryOptions.js';
import {
  getCaseDocumentTitle,
  DEFAULT_DOCUMENT_TITLE,
  shouldShowCaseSelector,
} from './utils/titleService.js';

const EMPTY_CASES: CaseManifestItem[] = [];
const EMPTY_CHART_DATA: ForexChartData = { symbol: '', timeframes: {} };
const EMPTY_VISIBILITY: { [id: string]: boolean } = {};

const ForexChart = lazy(() => import('./components/Chart/ForexChart.js'));
const LineItemsPopover = lazy(
  () => import('./components/Controls/LineItemsPopover.js'),
);
const InfoPopover = lazy(() => import('./components/Controls/InfoPopover.js'));

export const App: React.FC = () => {
  const queryClient = useQueryClient();
  const chartRef = useRef<ForexChartRef>(null);
  const [currentCaseIndex, setCurrentCaseIndex] = useState<number>(0);
  const [selectedTimeframeState, setSelectedTimeframeState] = useState<{
    caseKey: string;
    tf: string;
  } | null>(null);

  const [visibilityState, setVisibilityState] = useState<{
    caseKey: string;
    map: { [id: string]: boolean };
  }>({ caseKey: '', map: {} });
  const [stepState, setStepState] = useState<{
    caseKey: string;
    index: number;
  }>({ caseKey: '', index: 0 });

  const [isPopoverOpen, setIsPopoverOpen] = useState<boolean>(false);
  const [isInfoOpen, setIsInfoOpen] = useState<boolean>(false);
  const [isNewsVisible] = useState<boolean>(true);
  const [hoveredDrawingId, setHoveredDrawingId] = useState<string | null>(null);
  const [hoveredElementId, setHoveredElementId] = useState<string | null>(null);
  const [theme, setTheme] = useState<ThemeMode>(getInitialTheme);
  const [priceScaleWidth, setPriceScaleWidth] = useState<number>(68);

  const [currentCaseId, setCurrentCaseId] = useState<string | null>(() => {
    return typeof window !== 'undefined'
      ? extractCaseIdFromPath(window.location.pathname)
      : null;
  });

  const manifestQuery = useQuery(caseManifestQueryOptions(currentCaseId));
  const cases = manifestQuery.data ?? EMPTY_CASES;
  const activeManifestItem = cases[currentCaseIndex] ?? null;
  const activeCaseQuery = useQuery(caseItemQueryOptions(activeManifestItem));
  const activeCase = activeCaseQuery.data ?? activeManifestItem;
  const activeCaseKey = `${currentCaseId ?? ''}::${activeManifestItem?.id ?? ''}::${activeManifestItem?.r2Key ?? ''}`;

  const chartData = useMemo(
    () => activeCaseQuery.data?.data ?? EMPTY_CHART_DATA,
    [activeCaseQuery.data],
  );

  const totalSteps = getReplayStepCount(chartData);
  const hasSteps = hasReplaySteps(chartData);
  const currentStepIndex =
    stepState.caseKey === activeCaseKey
      ? Math.min(Math.max(0, stepState.index), totalSteps)
      : 0;

  const effectiveChartData = useMemo(
    () => resolveChartDataAtStep(chartData, currentStepIndex),
    [chartData, currentStepIndex],
  );

  const currentStepMeta = useMemo(
    () => getStepMetadata(chartData, currentStepIndex),
    [chartData, currentStepIndex],
  );

  const handleStepChange = useCallback(
    (nextIndex: number) => {
      if (!hasSteps) return;
      setStepState({
        caseKey: activeCaseKey,
        index: Math.min(Math.max(0, nextIndex), totalSteps),
      });
    },
    [activeCaseKey, hasSteps, totalSteps],
  );

  const currentTimeframe = useMemo(() => {
    const tfs = Object.keys(chartData.timeframes || {});
    if (tfs.length === 0) return '';
    if (
      selectedTimeframeState &&
      selectedTimeframeState.caseKey === activeCaseKey &&
      chartData.timeframes[selectedTimeframeState.tf]
    ) {
      return selectedTimeframeState.tf;
    }
    return getLargestTimeframe(tfs, chartData.timeframeUnits);
  }, [
    chartData.timeframes,
    chartData.timeframeUnits,
    selectedTimeframeState,
    activeCaseKey,
  ]);

  const setCurrentTimeframe = useCallback(
    (tf: string) => {
      setSelectedTimeframeState({ caseKey: activeCaseKey, tf });
    },
    [activeCaseKey],
  );

  const elementVisibility = useMemo(
    () =>
      visibilityState.caseKey === activeCaseKey
        ? visibilityState.map
        : EMPTY_VISIBILITY,
    [visibilityState, activeCaseKey],
  );

  const isLoadingCase =
    Boolean(currentCaseId) &&
    (manifestQuery.isPending ||
      (Boolean(activeManifestItem) && activeCaseQuery.isPending));
  const rawCaseError = manifestQuery.error ?? activeCaseQuery.error;
  const caseError = rawCaseError
    ? rawCaseError instanceof Error
      ? rawCaseError.message
      : 'Failed to load case data.'
    : null;

  useEffect(() => {
    const handleLocationChange = () => {
      const id = extractCaseIdFromPath(window.location.pathname);
      setCurrentCaseId(id);
      setCurrentCaseIndex(0);
    };

    window.addEventListener('popstate', handleLocationChange);
    return () => window.removeEventListener('popstate', handleLocationChange);
  }, []);

  const [isCaseDropdownOpen, setIsCaseDropdownOpen] = useState<boolean>(false);
  const [hoveredGroup, setHoveredGroup] = useState<string | null>(null);
  const [hoveredGroupTop, setHoveredGroupTop] = useState<number>(0);
  const caseMenuScrollRef = useRef<HTMLDivElement>(null);
  const caseDropdownTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const caseDropdownContainerRef = useRef<HTMLDivElement>(null);
  const infoTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const elementsTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  const handleInfoMouseEnter = useCallback(() => {
    if (infoTimeoutRef.current) {
      clearTimeout(infoTimeoutRef.current);
      infoTimeoutRef.current = null;
    }
    if (elementsTimeoutRef.current) {
      clearTimeout(elementsTimeoutRef.current);
      elementsTimeoutRef.current = null;
    }
    setIsPopoverOpen(false);
    setIsInfoOpen(true);
  }, []);

  const handleInfoMouseLeave = useCallback(() => {
    infoTimeoutRef.current = setTimeout(() => {
      setIsInfoOpen(false);
    }, 200);
  }, []);

  const handleElementsMouseEnter = useCallback(() => {
    if (elementsTimeoutRef.current) {
      clearTimeout(elementsTimeoutRef.current);
      elementsTimeoutRef.current = null;
    }
    if (infoTimeoutRef.current) {
      clearTimeout(infoTimeoutRef.current);
      infoTimeoutRef.current = null;
    }
    setIsInfoOpen(false);
    setIsPopoverOpen(true);
  }, []);

  const handleElementsMouseLeave = useCallback(() => {
    elementsTimeoutRef.current = setTimeout(() => {
      setIsPopoverOpen(false);
    }, 200);
  }, []);

  useEffect(() => {
    return () => {
      if (infoTimeoutRef.current) clearTimeout(infoTimeoutRef.current);
      if (elementsTimeoutRef.current) clearTimeout(elementsTimeoutRef.current);
    };
  }, []);

  const handleCaseMouseEnter = useCallback(() => {
    if (caseDropdownTimeoutRef.current) {
      clearTimeout(caseDropdownTimeoutRef.current);
      caseDropdownTimeoutRef.current = null;
    }
    setIsCaseDropdownOpen(true);
  }, []);

  const handleCaseMouseLeave = useCallback(() => {
    caseDropdownTimeoutRef.current = setTimeout(() => {
      setIsCaseDropdownOpen(false);
      setHoveredGroup(null);
    }, 250);
  }, []);

  useEffect(() => {
    if (!isCaseDropdownOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (
        caseDropdownContainerRef.current &&
        !caseDropdownContainerRef.current.contains(e.target as Node)
      ) {
        setIsCaseDropdownOpen(false);
        setHoveredGroup(null);
      }
    };
    window.addEventListener('mousedown', handleClickOutside);
    return () => {
      window.removeEventListener('mousedown', handleClickOutside);
    };
  }, [isCaseDropdownOpen]);

  const groupedCases = useMemo(() => {
    const groupsMap = new Map<
      string,
      Array<{ caseItem: CaseManifestItem; originalIndex: number }>
    >();
    const ungrouped: Array<{
      caseItem: CaseManifestItem;
      originalIndex: number;
    }> = [];

    cases.forEach((caseItem, idx) => {
      if (caseItem.group && caseItem.group.trim()) {
        const gName = caseItem.group.trim();
        if (!groupsMap.has(gName)) {
          groupsMap.set(gName, []);
        }
        groupsMap.get(gName)!.push({ caseItem, originalIndex: idx });
      } else {
        ungrouped.push({ caseItem, originalIndex: idx });
      }
    });

    return {
      groups: Array.from(groupsMap.entries()).map(([name, items]) => ({
        name,
        items,
      })),
      ungrouped,
    };
  }, [cases]);

  const activeHoveredGroup = useMemo(() => {
    if (!hoveredGroup) return null;
    return groupedCases.groups.find((g) => g.name === hoveredGroup) || null;
  }, [groupedCases.groups, hoveredGroup]);

  const handleToggleTheme = () => {
    const nextTheme: ThemeMode = theme === 'dark' ? 'light' : 'dark';
    setTheme(nextTheme);
    saveTheme(nextTheme);
    applyThemeToDocument(nextTheme);
  };

  useEffect(() => {
    applyThemeToDocument(theme);

    const mediaQuery = window.matchMedia?.('(prefers-color-scheme: dark)');
    if (!mediaQuery) return;

    const handleChange = (e: MediaQueryListEvent) => {
      try {
        const stored = localStorage.getItem(THEME_STORAGE_KEY);
        if (!stored) {
          const sysTheme: ThemeMode = e.matches ? 'dark' : 'light';
          setTheme(sysTheme);
          applyThemeToDocument(sysTheme);
        }
      } catch {}
    };

    mediaQuery.addEventListener('change', handleChange);
    return () => mediaQuery.removeEventListener('change', handleChange);
  }, [theme]);

  const availableTimeframes = useMemo(() => {
    const tfs = Object.keys(effectiveChartData.timeframes || {});
    return tfs.sort(
      (a, b) =>
        parseTimeframeDuration(b, effectiveChartData.timeframeUnits) -
        parseTimeframeDuration(a, effectiveChartData.timeframeUnits),
    );
  }, [effectiveChartData.timeframes, effectiveChartData.timeframeUnits]);

  const currentTfData = useMemo(() => {
    return (
      effectiveChartData.timeframes?.[currentTimeframe] || {
        candles: [],
        drawings: [],
      }
    );
  }, [effectiveChartData, currentTimeframe]);

  const hasCandles = currentTfData.candles.length > 0;

  useEffect(() => {
    if (isLoadingCase) {
      document.title = 'Loading case... - Forex Candlestick Chart';
      return;
    }

    if (!hasCandles && (caseError || (!currentCaseId && cases.length === 0))) {
      if (caseError) {
        document.title = 'Page Not Found - Forex Candlestick Chart';
      } else {
        document.title = DEFAULT_DOCUMENT_TITLE;
      }
      return;
    }

    document.title = getCaseDocumentTitle(activeCase, chartData);
  }, [
    activeCase,
    chartData,
    isLoadingCase,
    caseError,
    currentCaseId,
    hasCandles,
    cases.length,
  ]);

  const allDrawings = useMemo(() => {
    const list: Drawing[] = [];

    if (
      effectiveChartData.commonDrawings &&
      Array.isArray(effectiveChartData.commonDrawings)
    ) {
      list.push(...effectiveChartData.commonDrawings);
    }

    if (effectiveChartData.timeframes) {
      for (const [tf, data] of Object.entries(
        effectiveChartData.timeframes,
      ) as [string, TimeframeData][]) {
        if (data.drawings && Array.isArray(data.drawings)) {
          for (const d of data.drawings) {
            list.push({ ...d, sourceTimeframe: d.sourceTimeframe || tf });
          }
        }
      }
    }

    return list;
  }, [effectiveChartData]);

  const currentActiveDrawings = useMemo(() => {
    return allDrawings.filter((d) => {
      if (isPiboDrawing(d)) {
        if (d.sourceTimeframe && d.sourceTimeframe !== currentTimeframe) {
          return false;
        }
        return true;
      }
      const srcTf = d.sourceTimeframe;
      if (srcTf) {
        return canInheritTimeframe(
          srcTf,
          currentTimeframe,
          effectiveChartData.timeframeUnits,
        );
      }
      return true;
    });
  }, [allDrawings, currentTimeframe, effectiveChartData.timeframeUnits]);

  const activeElements = useMemo(() => {
    const map = new Map<string, ChartElement>();

    for (const d of currentActiveDrawings) {
      const elId = d.element || d.group || 'Elements';
      const elName = d.element || d.group || d.displayName || elId;
      const srcTf = d.sourceTimeframe || 'Common';

      const existing = map.get(elId);
      if (existing) {
        existing.drawings.push(d);
        if (!existing.colors.includes(d.color)) {
          existing.colors.push(d.color);
        }
      } else {
        map.set(elId, {
          id: elId,
          name: elName,
          displayName: elName,
          color: d.color,
          sourceTimeframe: srcTf,
          drawings: [d],
          colors: [d.color],
        });
      }
    }

    if (currentTfData.candles) {
      const nameOccurrences = new Map<string, number>();

      for (const c of currentTfData.candles) {
        const labelList = c.labels || (c.label ? [c.label] : []);
        for (let lIdx = 0; lIdx < labelList.length; lIdx++) {
          const label = labelList[lIdx]!;
          const elId =
            label.element ||
            label.id ||
            `callout-${c.time}-${lIdx}-${label.text || 'Callout'}`;

          const baseName = label.text || label.title || label.id || 'Callout';
          const srcTf = currentTimeframe || 'Common';
          const labelColor = label.color || label.borderColor || '#0284c7';
          const isInitialVisible = label.visible !== false;

          const labelDrawing = {
            id: elId,
            type: 'line',
            direction: 'up',
            color: labelColor,
            visible: isInitialVisible,
            element: elId,
            sourceTimeframe: srcTf,
          } as unknown as Drawing;

          const existing = map.get(elId);
          if (existing) {
            existing.drawings.push(labelDrawing);
            if (!existing.colors.includes(labelColor)) {
              existing.colors.push(labelColor);
            }
          } else {
            const count = (nameOccurrences.get(baseName) || 0) + 1;
            nameOccurrences.set(baseName, count);
            const elName = count > 1 ? `${baseName} (#${count})` : baseName;

            map.set(elId, {
              id: elId,
              name: elName,
              displayName: elName,
              color: labelColor,
              sourceTimeframe: srcTf,
              drawings: [labelDrawing],
              colors: [labelColor],
            });
          }
        }
      }
    }

    return Array.from(map.values());
  }, [currentActiveDrawings, currentTfData.candles, currentTimeframe]);

  const visibleElementsCount = useMemo(() => {
    return activeElements.filter((el) => {
      if (elementVisibility[el.id] !== undefined) {
        return elementVisibility[el.id];
      }
      return el.drawings.some((d) => d.visible !== false);
    }).length;
  }, [activeElements, elementVisibility]);

  const handleToggleElementVisibility = (id: string) => {
    const el = activeElements.find((e) => e.id === id);
    const isCurrentlyVisible =
      elementVisibility[id] !== undefined
        ? elementVisibility[id]
        : (el?.drawings.some((d) => d.visible !== false) ?? true);

    setVisibilityState((prev) => {
      const baseMap = prev.caseKey === activeCaseKey ? prev.map : {};
      return {
        caseKey: activeCaseKey,
        map: {
          ...baseMap,
          [id]: !isCurrentlyVisible,
        },
      };
    });
  };

  const handleToggleTimeframeVisibility = (
    timeframe: string,
    targetVisible: boolean,
  ) => {
    const targetIds = activeElements
      .filter((el) => (el.sourceTimeframe || 'Common') === timeframe)
      .map((el) => el.id);

    setVisibilityState((prev) => {
      const baseMap = prev.caseKey === activeCaseKey ? prev.map : {};
      const next = { ...baseMap };
      for (const id of targetIds) {
        next[id] = targetVisible;
      }
      return {
        caseKey: activeCaseKey,
        map: next,
      };
    });
  };

  useEffect(() => {
    if (!activeCaseQuery.isSuccess) return;
    const nextIdx = getNextPrefetchIndex(currentCaseIndex, cases.length);
    if (nextIdx === null) return;
    const nextItem = cases[nextIdx];
    if (nextItem) {
      void queryClient.prefetchQuery(caseItemQueryOptions(nextItem));
    }
  }, [activeCaseQuery.isSuccess, currentCaseIndex, cases, queryClient]);

  const handleSwitchCase = useCallback(
    (newIndex: number) => {
      if (cases.length === 0) return;
      const safeIdx = (newIndex + cases.length) % cases.length;
      setCurrentCaseIndex(safeIdx);
    },
    [cases.length],
  );

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (['INPUT', 'TEXTAREA'].includes((e.target as HTMLElement)?.tagName)) {
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key === 'ArrowLeft') {
        e.preventDefault();
        if (cases.length > 1) {
          handleSwitchCase(currentCaseIndex - 1);
        }
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key === 'ArrowRight') {
        e.preventDefault();
        if (cases.length > 1) {
          handleSwitchCase(currentCaseIndex + 1);
        }
        return;
      }

      if (hasSteps && !e.ctrlKey && !e.metaKey && !e.altKey) {
        if (e.key === 'ArrowLeft') {
          e.preventDefault();
          handleStepChange(currentStepIndex - 1);
          return;
        }
        if (e.key === 'ArrowRight') {
          e.preventDefault();
          handleStepChange(currentStepIndex + 1);
          return;
        }
        if (e.key === 'Home') {
          e.preventDefault();
          handleStepChange(0);
          return;
        }
        if (e.key === 'End') {
          e.preventDefault();
          handleStepChange(totalSteps);
          return;
        }
      }

      const num = parseInt(e.key, 10);
      if (!isNaN(num) && num >= 1 && num <= availableTimeframes.length) {
        const tf = availableTimeframes[num - 1];
        if (tf) setCurrentTimeframe(tf);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    availableTimeframes,
    cases.length,
    currentCaseIndex,
    currentStepIndex,
    handleStepChange,
    handleSwitchCase,
    hasSteps,
    setCurrentTimeframe,
    totalSteps,
  ]);

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-slate-50 dark:bg-[#090d16] text-slate-800 dark:text-slate-100 select-none">
      <div className="absolute top-3 left-3 z-30 flex items-center gap-2">
        {shouldShowCaseSelector(cases.length) && (
          <div
            ref={caseDropdownContainerRef}
            className="relative inline-block"
            onMouseEnter={handleCaseMouseEnter}
            onMouseLeave={handleCaseMouseLeave}
          >
            <div className="inline-flex items-center h-8 bg-white/95 dark:bg-slate-900/95 p-1 rounded-lg border border-slate-200 dark:border-slate-700/80 backdrop-blur-md shadow-sm">
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  handleSwitchCase(currentCaseIndex - 1);
                }}
                className="inline-flex items-center justify-center w-6 h-6 rounded text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer transition-colors"
                title="Previous case (Ctrl + ←)"
                aria-label="Previous case"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <div
                className="h-6 px-2 inline-flex items-center justify-center gap-1.5 text-xs rounded hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer select-none transition-colors"
                onClick={() => setIsCaseDropdownOpen((prev) => !prev)}
                title="Hover or click to select case"
              >
                <FolderOpen className="w-3.5 h-3.5 text-sky-500 shrink-0" />
                <span className="inline-flex items-center justify-center h-[18px] px-1.5 rounded-full text-[10px] font-medium leading-none bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border border-slate-200/60 dark:border-slate-700/60 shrink-0">
                  Case {currentCaseIndex + 1}/{cases.length}
                </span>
                <span
                  className="font-semibold text-slate-800 dark:text-slate-100 leading-normal truncate max-w-[200px] sm:max-w-[280px] py-0.5"
                  title={activeCase?.title || activeCase?.name || 'Case'}
                >
                  {activeCase?.title || activeCase?.name || 'Case'}
                </span>
              </div>
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  handleSwitchCase(currentCaseIndex + 1);
                }}
                className="inline-flex items-center justify-center w-6 h-6 rounded text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer transition-colors"
                title="Next case (Ctrl + →)"
                aria-label="Next case"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            {isCaseDropdownOpen && (
              <div
                className="absolute left-0 top-full mt-1.5 z-50 w-full bg-white/95 dark:bg-slate-900/95 border border-slate-200 dark:border-slate-700/80 rounded-xl p-1.5 backdrop-blur-md text-xs before:absolute before:-top-2 before:left-0 before:w-full before:h-2 before:content-['']"
                onMouseEnter={handleCaseMouseEnter}
                onMouseLeave={handleCaseMouseLeave}
              >
                <div
                  ref={caseMenuScrollRef}
                  className="max-h-[min(60vh,380px)] overflow-y-auto"
                  onScroll={() => setHoveredGroup(null)}
                >
                  {groupedCases.groups.length > 0 && (
                    <div>
                      {groupedCases.ungrouped.length > 0 && (
                        <div className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                          Groups
                        </div>
                      )}
                      <div className="space-y-0.5">
                        {groupedCases.groups.map((group) => {
                          const isGroupHovered = hoveredGroup === group.name;

                          return (
                            <div
                              key={group.name}
                              className="relative"
                              onMouseEnter={(e) => {
                                setHoveredGroup(group.name);
                                const scrollTop =
                                  caseMenuScrollRef.current?.scrollTop ?? 0;
                                setHoveredGroupTop(
                                  Math.max(
                                    0,
                                    e.currentTarget.offsetTop - scrollTop,
                                  ),
                                );
                              }}
                            >
                              <div
                                className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg transition-colors cursor-pointer select-none ${
                                  isGroupHovered
                                    ? 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                                    : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                                }`}
                              >
                                <div className="flex items-center gap-2 min-w-0 flex-1">
                                  <Folder className="w-3.5 h-3.5 text-sky-500 shrink-0" />
                                  <span className="font-medium truncate">
                                    {group.name}
                                  </span>
                                </div>
                                <div className="flex items-center gap-1 shrink-0">
                                  <span className="inline-flex items-center justify-center px-1.5 py-0.5 rounded-full text-[10px] font-medium bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border border-slate-200/60 dark:border-slate-700/60">
                                    {group.items.length}
                                  </span>
                                  <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {groupedCases.groups.length > 0 &&
                    groupedCases.ungrouped.length > 0 && (
                      <div className="my-1.5 border-t border-slate-100 dark:border-slate-800" />
                    )}

                  {groupedCases.ungrouped.length > 0 && (
                    <div>
                      <div className="space-y-0.5">
                        {groupedCases.ungrouped.map(
                          ({ caseItem, originalIndex }) => {
                            const isActive = originalIndex === currentCaseIndex;
                            return (
                              <button
                                key={caseItem.id}
                                onMouseEnter={() => setHoveredGroup(null)}
                                onClick={() => {
                                  handleSwitchCase(originalIndex);
                                  setIsCaseDropdownOpen(false);
                                  setHoveredGroup(null);
                                }}
                                className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-left transition-colors cursor-pointer text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                                title={caseItem.title || caseItem.name}
                              >
                                <div className="min-w-0 flex-1">
                                  <span className="font-medium truncate">
                                    {caseItem.title || caseItem.name}
                                  </span>
                                </div>
                                {isActive && (
                                  <Check className="w-4 h-4 text-sky-500 shrink-0" />
                                )}
                              </button>
                            );
                          },
                        )}
                      </div>
                    </div>
                  )}
                </div>

                {activeHoveredGroup && (
                  <div
                    className="absolute left-full ml-1.5 z-50 min-w-[260px] max-w-[340px] bg-white/95 dark:bg-slate-900/95 border border-slate-200 dark:border-slate-700/80 rounded-xl p-1.5 backdrop-blur-md text-xs before:absolute before:-left-2 before:top-0 before:w-2.5 before:h-full before:content-['']"
                    style={{ top: `${hoveredGroupTop}px` }}
                    onMouseEnter={() =>
                      setHoveredGroup(activeHoveredGroup.name)
                    }
                  >
                    <div className="max-h-[min(60vh,380px)] overflow-y-auto space-y-0.5">
                      {activeHoveredGroup.items.map(
                        ({ caseItem, originalIndex }) => {
                          const isActive = originalIndex === currentCaseIndex;
                          return (
                            <button
                              key={caseItem.id}
                              onClick={() => {
                                handleSwitchCase(originalIndex);
                                setIsCaseDropdownOpen(false);
                                setHoveredGroup(null);
                              }}
                              className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-left transition-colors cursor-pointer text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                              title={caseItem.title || caseItem.name}
                            >
                              <div className="min-w-0 flex-1">
                                <span className="font-medium truncate">
                                  {caseItem.title || caseItem.name}
                                </span>
                              </div>
                              {isActive && (
                                <Check className="w-4 h-4 text-sky-500 shrink-0" />
                              )}
                            </button>
                          );
                        },
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {availableTimeframes.length > 0 && (
          <div className="inline-flex items-center h-8 bg-white/90 dark:bg-slate-900/90 p-1 rounded-lg border border-slate-200 dark:border-slate-700/80 backdrop-blur-md shadow-sm">
            {availableTimeframes.map((tf) => (
              <button
                key={tf}
                onClick={() => setCurrentTimeframe(tf)}
                className={`h-6 px-2.5 inline-flex items-center justify-center text-xs font-semibold leading-none rounded-md cursor-pointer transition-colors ${
                  currentTimeframe === tf
                    ? 'bg-sky-500 text-white'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {tf}
              </button>
            ))}
          </div>
        )}

        {hasSteps && (
          <div className="inline-flex items-center h-8 bg-white/90 dark:bg-slate-900/90 p-1 rounded-lg border border-slate-200 dark:border-slate-700/80 backdrop-blur-md shadow-sm gap-1">
            <button
              onClick={() => handleStepChange(currentStepIndex - 1)}
              disabled={currentStepIndex <= 0}
              className="inline-flex items-center justify-center w-6 h-6 rounded text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 disabled:pointer-events-none cursor-pointer transition-colors"
              title="Previous step (←)"
              aria-label="Previous step"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="px-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 tabular-nums select-none">
              Step {currentStepIndex + 1}/{totalSteps + 1}
            </span>
            <button
              onClick={() => handleStepChange(currentStepIndex + 1)}
              disabled={currentStepIndex >= totalSteps}
              className="inline-flex items-center justify-center w-6 h-6 rounded text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 disabled:pointer-events-none cursor-pointer transition-colors"
              title="Next step (→)"
              aria-label="Next step"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        )}

        {hasSteps && currentStepMeta && (
          <div
            className="hidden sm:inline-flex items-center h-8 max-w-[320px] px-2.5 rounded-lg bg-white/90 dark:bg-slate-900/90 border border-slate-200 dark:border-slate-700/80 backdrop-blur-md shadow-sm text-xs text-slate-700 dark:text-slate-200 truncate"
            title={
              currentStepMeta.description || currentStepMeta.title || undefined
            }
          >
            <span className="font-semibold truncate">
              {currentStepMeta.title || currentStepMeta.description}
            </span>
          </div>
        )}
      </div>

      <div
        className="absolute top-3 z-30 flex items-center gap-2"
        style={{ right: `${Math.max(76, priceScaleWidth) + 12}px` }}
      >
        {hasCandles && (
          <button
            id="btn-chart-info"
            onClick={() => setIsInfoOpen((prev) => !prev)}
            onMouseEnter={handleInfoMouseEnter}
            onMouseLeave={handleInfoMouseLeave}
            className={`inline-flex items-center justify-center h-8 gap-2 px-3 rounded-lg font-medium border text-xs leading-none backdrop-blur-md cursor-pointer transition-colors ${
              isInfoOpen
                ? 'bg-sky-500/25 text-sky-600 dark:text-sky-300 border-sky-500/60'
                : 'bg-white/90 dark:bg-slate-900/90 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700/80 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
            title="Show Chart Information & Time Range"
          >
            <Info className="w-3.5 h-3.5 text-sky-500 dark:text-sky-400 shrink-0" />
            <span className="leading-none">Info</span>
          </button>
        )}

        {hasCandles && (
          <button
            id="btn-show-hide-item"
            onClick={() => setIsPopoverOpen((prev) => !prev)}
            onMouseEnter={handleElementsMouseEnter}
            onMouseLeave={handleElementsMouseLeave}
            className={`inline-flex items-center justify-center h-8 gap-2 px-3 rounded-lg font-medium border text-xs leading-none backdrop-blur-md cursor-pointer transition-colors ${
              isPopoverOpen
                ? 'bg-sky-500/25 text-sky-600 dark:text-sky-300 border-sky-500/60'
                : 'bg-white/90 dark:bg-slate-900/90 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700/80 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
            title="Show / Hide active elements in this timeframe"
          >
            {visibleElementsCount > 0 ? (
              <Eye className="w-3.5 h-3.5 text-sky-500 dark:text-sky-400 shrink-0" />
            ) : (
              <EyeOff className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            )}
            <span className="leading-none">Elements</span>
            <span
              className={`inline-flex items-center justify-center h-5 min-w-5 px-2 rounded-full text-[11px] font-medium leading-none ${
                isPopoverOpen
                  ? 'bg-sky-500/20 text-sky-700 dark:text-sky-200'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200/80 dark:border-slate-700/80'
              }`}
            >
              {visibleElementsCount}/{activeElements.length}
            </span>
          </button>
        )}

        <button
          id="btn-toggle-theme"
          onClick={handleToggleTheme}
          className="inline-flex items-center justify-center w-8 h-8 rounded-lg font-medium border text-xs backdrop-blur-md cursor-pointer transition-colors bg-white/90 dark:bg-slate-900/90 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700/80 hover:bg-slate-100 dark:hover:bg-slate-800"
          title={
            theme === 'dark' ? 'Switch to white mode' : 'Switch to dark mode'
          }
          aria-label="Toggle theme"
        >
          {theme === 'dark' ? (
            <Sun className="w-4 h-4 text-amber-400" />
          ) : (
            <Moon className="w-4 h-4 text-slate-700" />
          )}
        </button>

        {isInfoOpen && hasCandles && (
          <Suspense fallback={null}>
            <InfoPopover
              isOpen={isInfoOpen}
              onClose={() => setIsInfoOpen(false)}
              chartData={chartData}
              onMouseEnter={handleInfoMouseEnter}
              onMouseLeave={handleInfoMouseLeave}
            />
          </Suspense>
        )}

        {isPopoverOpen && hasCandles && (
          <Suspense fallback={null}>
            <LineItemsPopover
              isOpen={isPopoverOpen}
              onClose={() => setIsPopoverOpen(false)}
              elements={activeElements}
              elementVisibility={elementVisibility}
              onToggleElementVisibility={handleToggleElementVisibility}
              onToggleTimeframeVisibility={handleToggleTimeframeVisibility}
              hoveredElementId={hoveredElementId}
              onHoverElement={setHoveredElementId}
              onMouseEnter={handleElementsMouseEnter}
              onMouseLeave={handleElementsMouseLeave}
            />
          </Suspense>
        )}
      </div>

      <main className="w-full h-full relative">
        <Suspense
          fallback={
            <div className="w-full h-full flex flex-col items-center justify-center bg-slate-50 dark:bg-[#090d16] text-slate-500 dark:text-slate-400 gap-3">
              <div className="w-8 h-8 border-2 border-sky-500 border-t-transparent rounded-full" />
              <span className="text-sm font-medium text-slate-500 dark:text-slate-400">
                Loading chart...
              </span>
            </div>
          }
        >
          <ForexChart
            ref={chartRef}
            candles={currentTfData.candles}
            drawings={currentActiveDrawings}
            currentTimeframe={currentTimeframe}
            timeframeUnits={effectiveChartData.timeframeUnits}
            isDrawingsVisible={true}
            scopeFilter={{ common: true, timeframe: true }}
            elementVisibility={elementVisibility}
            hoveredDrawingId={hoveredDrawingId}
            hoveredElementId={hoveredElementId}
            onHoverDrawing={setHoveredDrawingId}
            theme={theme}
            onPriceScaleWidthChange={setPriceScaleWidth}
            isNewsVisible={isNewsVisible}
            viewportResetKey={`${activeCaseKey}::${currentTimeframe}`}
          />
        </Suspense>
      </main>

      {isLoadingCase && (
        <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-slate-50 dark:bg-[#090d16] text-slate-700 dark:text-slate-200 gap-3">
          <div className="w-9 h-9 border-2 border-sky-500 border-t-transparent rounded-full animate-spin" />
        </div>
      )}

      {!hasCandles && !isLoadingCase && (caseError || !currentCaseId) && (
        <div className="fixed inset-0 z-40 flex items-center justify-center p-4 bg-slate-50 dark:bg-[#090d16] text-slate-800 dark:text-slate-200">
          <div className="w-full max-w-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-8 shadow-xl text-center flex flex-col items-center">
            <div className="text-5xl font-black text-slate-400 dark:text-slate-500 mb-2 font-mono">
              404
            </div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100 mb-1">
              Page Not Found
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              The requested resource could not be found.
            </p>
          </div>
        </div>
      )}
    </div>
  );
};

export default App;
