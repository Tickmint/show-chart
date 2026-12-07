import type React from 'react';
import { useRef, useEffect, useMemo, useState } from 'react';
import {
  Eye,
  EyeOff,
  X,
  Layers,
  ChevronDown,
  ChevronRight,
} from 'lucide-react';
import { type ChartElement } from '../../types/chart.js';
import {
  groupElementsByTimeframeAndType,
  type ElementTypeGroup,
} from '../../utils/elementGrouping.js';

export interface LineItemsPopoverProps {
  isOpen: boolean;
  onClose: () => void;
  elements: ChartElement[];
  elementVisibility: { [id: string]: boolean };
  onToggleElementVisibility: (id: string) => void;
  onToggleTimeframeVisibility?: (timeframe: string, visible: boolean) => void;
  onSetElementsVisibility?: (ids: string[], visible: boolean) => void;
  hoveredElementId: string | null;
  onHoverElement: (id: string | null) => void;
  rightOffset?: number;
  onMouseEnter?: () => void;
  onMouseLeave?: () => void;
}

export const LineItemsPopover: React.FC<LineItemsPopoverProps> = ({
  isOpen,
  onClose,
  elements,
  elementVisibility,
  onToggleElementVisibility,
  onToggleTimeframeVisibility,
  onSetElementsVisibility,
  hoveredElementId,
  onHoverElement,
  rightOffset,
  onMouseEnter,
  onMouseLeave,
}) => {
  const panelRef = useRef<HTMLDivElement>(null);
  const [collapsedTypes, setCollapsedTypes] = useState<Record<string, boolean>>(
    {},
  );
  const [collapsedTimeframes, setCollapsedTimeframes] = useState<
    Record<string, boolean>
  >({});

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) {
        const toggleBtn = document.getElementById('btn-show-hide-item');
        if (toggleBtn && toggleBtn.contains(e.target as Node)) return;
        onClose();
      }
    };

    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [isOpen, onClose]);

  const timeframeGroups = useMemo(
    () => groupElementsByTimeframeAndType(elements),
    [elements],
  );

  const sortedTimeframes = useMemo(
    () => timeframeGroups.map((g) => g.timeframe),
    [timeframeGroups],
  );

  const isElementVisible = (el: ChartElement) => {
    if (elementVisibility[el.id] !== undefined) {
      return elementVisibility[el.id];
    }
    return el.drawings.some((d) => d.visible !== false);
  };

  const handleToggleTimeframe = (tf: string, targetVisible: boolean) => {
    if (onToggleTimeframeVisibility) {
      onToggleTimeframeVisibility(tf, targetVisible);
    } else {
      const tfGroup = timeframeGroups.find((g) => g.timeframe === tf);
      const tfElements = tfGroup ? tfGroup.elements : [];
      for (const el of tfElements) {
        const isCurrentVisible = isElementVisible(el);
        if (isCurrentVisible !== targetVisible) {
          onToggleElementVisibility(el.id);
        }
      }
    }
  };

  const handleToggleTypeGroup = (
    typeElements: ChartElement[],
    targetVisible: boolean,
  ) => {
    if (onSetElementsVisibility) {
      onSetElementsVisibility(
        typeElements.map((el) => el.id),
        targetVisible,
      );
    } else {
      for (const el of typeElements) {
        if (isElementVisible(el) !== targetVisible) {
          onToggleElementVisibility(el.id);
        }
      }
    }
  };

  if (!isOpen) return null;

  const isSingleTimeframe = sortedTimeframes.length === 1;
  const singleTfGroup = isSingleTimeframe ? timeframeGroups[0] || null : null;
  const singleTf = singleTfGroup ? singleTfGroup.timeframe : null;
  const singleTfElements = singleTfGroup ? singleTfGroup.elements : [];
  const singleTfAnyVisible = singleTfElements.some(isElementVisible);

  const renderElementItem = (el: ChartElement) => {
    const isVisible = isElementVisible(el);
    const isHovered = hoveredElementId === el.id;
    const displayName = el.displayName || el.name;

    return (
      <div
        key={el.id}
        onMouseEnter={() => onHoverElement(el.id)}
        onMouseLeave={() => onHoverElement(null)}
        className={`flex items-center justify-between gap-2.5 p-2 rounded-lg border transition-colors ${
          isHovered
            ? 'bg-slate-100 dark:bg-slate-800 border-sky-500'
            : isVisible
              ? 'bg-white dark:bg-slate-900/90 border-slate-200 dark:border-slate-800/80 hover:border-slate-300 dark:hover:border-slate-700'
              : 'bg-slate-100/40 dark:bg-slate-950/40 border-slate-200 dark:border-slate-900 opacity-50'
        }`}
        data-testid={`element-item-${el.id}`}
      >
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <div
            className="w-2.5 h-2.5 rounded-full shrink-0 ring-1 ring-black/40"
            style={{
              background:
                el.colors && el.colors.length > 1
                  ? `linear-gradient(135deg, ${el.colors.join(', ')})`
                  : el.color,
            }}
            title={`Color: ${el.colors && el.colors.length > 1 ? el.colors.join(', ') : el.color}`}
          />
          <span
            className="text-slate-800 dark:text-slate-200 truncate leading-snug font-medium text-xs flex-1"
            title={displayName}
          >
            {displayName}
          </span>
        </div>

        <button
          onClick={() => onToggleElementVisibility(el.id)}
          className={`p-1.5 rounded shrink-0 cursor-pointer ${
            isVisible
              ? 'text-sky-500 dark:text-sky-400 hover:bg-slate-200 dark:hover:bg-slate-800'
              : 'text-slate-400 dark:text-slate-600 hover:text-slate-600 dark:hover:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-800'
          }`}
          title={isVisible ? 'Hide element' : 'Show element'}
          data-testid={`toggle-element-${el.id}`}
        >
          {isVisible ? (
            <Eye className="w-4 h-4" />
          ) : (
            <EyeOff className="w-4 h-4" />
          )}
        </button>
      </div>
    );
  };

  const renderTypeGroup = (tf: string, group: ElementTypeGroup) => {
    const anyVisible = group.elements.some(isElementVisible);
    const visibleCount = group.elements.filter(isElementVisible).length;
    const collapseKey = `${tf}::${group.type}`;
    const isCollapsed = Boolean(collapsedTypes[collapseKey]);

    return (
      <div
        key={collapseKey}
        className="space-y-1 p-1.5 rounded-lg bg-white/70 dark:bg-slate-900/60 border border-slate-200/70 dark:border-slate-800/70"
        data-testid={`type-group-${tf}-${group.type}`}
      >
        <div className="flex items-center justify-between px-1.5 py-0.5 rounded-md bg-slate-100/80 dark:bg-slate-800/60">
          <button
            type="button"
            onClick={() =>
              setCollapsedTypes((prev) => ({
                ...prev,
                [collapseKey]: !prev[collapseKey],
              }))
            }
            className="flex items-center gap-1 min-w-0 flex-1 text-left cursor-pointer text-slate-700 dark:text-slate-200 hover:text-slate-900 dark:hover:text-white"
          >
            {isCollapsed ? (
              <ChevronRight className="w-3.5 h-3.5 shrink-0 text-slate-400" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5 shrink-0 text-slate-400" />
            )}
            <span className="font-semibold text-[11px] truncate">
              {group.label}
            </span>
            <span className="px-1.5 py-0.2 rounded-full text-[9px] bg-white dark:bg-slate-700 text-slate-600 dark:text-slate-300 font-mono shrink-0">
              {visibleCount}/{group.elements.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => handleToggleTypeGroup(group.elements, !anyVisible)}
            className={`flex items-center gap-1 p-1 rounded cursor-pointer transition-colors shrink-0 ${
              anyVisible
                ? 'text-sky-600 dark:text-sky-400 hover:bg-slate-200/70 dark:hover:bg-slate-700'
                : 'text-slate-400 dark:text-slate-500 hover:text-slate-600 dark:hover:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-700'
            }`}
            title={
              anyVisible ? `Hide all ${group.label}` : `Show all ${group.label}`
            }
            data-testid={`toggle-type-${tf}-${group.type}`}
          >
            {anyVisible ? (
              <Eye className="w-3.5 h-3.5" />
            ) : (
              <EyeOff className="w-3.5 h-3.5" />
            )}
          </button>
        </div>

        {!isCollapsed && (
          <div className="space-y-1">
            {group.elements.map(renderElementItem)}
          </div>
        )}
      </div>
    );
  };

  return (
    <div
      ref={panelRef}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      style={
        rightOffset !== undefined ? { right: `${rightOffset}px` } : undefined
      }
      data-responsive-popover="elements"
      className={`z-40 w-[360px] max-w-[calc(100vw-24px)] max-h-[75vh] bg-white dark:bg-[#0c121e] border border-slate-200 dark:border-slate-800 rounded-xl flex flex-col overflow-hidden text-xs select-none shadow-none ${
        rightOffset !== undefined
          ? 'absolute top-12'
          : 'fixed top-12 right-3 lg:absolute lg:top-full lg:mt-1.5 lg:right-0'
      }`}
    >
      <div className="flex items-center justify-between px-3.5 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-900/70">
        <div className="flex items-center gap-2">
          <Layers className="w-4 h-4 text-sky-500 dark:text-sky-400" />
          <span className="font-semibold text-slate-800 dark:text-slate-200">
            {isSingleTimeframe ? 'Elements' : 'Elements by Timeframe'}
          </span>
          <span className="ml-1 px-1.5 py-0.2 rounded-full text-[10px] bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400 font-mono">
            {elements.length}
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          {isSingleTimeframe && singleTf && (
            <button
              onClick={() =>
                handleToggleTimeframe(singleTf, !singleTfAnyVisible)
              }
              className={`flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium cursor-pointer transition-colors ${
                singleTfAnyVisible
                  ? 'text-sky-600 dark:text-sky-400 hover:bg-slate-200/70 dark:hover:bg-slate-800'
                  : 'text-slate-400 dark:text-slate-500 hover:text-slate-600 dark:hover:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800'
              }`}
              title={
                singleTfAnyVisible ? 'Hide all elements' : 'Show all elements'
              }
              data-testid={`toggle-tf-${singleTf}`}
            >
              <span>{singleTfAnyVisible ? 'Hide all' : 'Show all'}</span>
              {singleTfAnyVisible ? (
                <Eye className="w-3.5 h-3.5" />
              ) : (
                <EyeOff className="w-3.5 h-3.5" />
              )}
            </button>
          )}
          <button
            onClick={onClose}
            className="p-1 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <div className="overflow-y-auto p-2 space-y-2.5 max-h-[60vh]">
        {isSingleTimeframe && singleTfGroup ? (
          <div className="space-y-2">
            {singleTfGroup.typeGroups.map((tg) =>
              renderTypeGroup(singleTfGroup.timeframe, tg),
            )}
          </div>
        ) : (
          timeframeGroups.map((tfGroup) => {
            const tf = tfGroup.timeframe;
            const tfElements = tfGroup.elements;
            const anyVisible = tfElements.some(isElementVisible);
            const visibleCount = tfElements.filter(isElementVisible).length;
            const isTfCollapsed = Boolean(collapsedTimeframes[tf]);
            const tfLabel =
              tf === 'Common' ? 'Common Drawings' : `Timeframe ${tf}`;

            return (
              <div
                key={tf}
                className="space-y-1.5 p-1.5 rounded-xl bg-slate-50/80 dark:bg-slate-900/50 border border-slate-200/80 dark:border-slate-800/80"
                data-testid={`timeframe-group-${tf}`}
              >
                <div className="flex items-center justify-between px-2 py-1 rounded-lg bg-slate-200/70 dark:bg-slate-800/80">
                  <button
                    type="button"
                    onClick={() =>
                      setCollapsedTimeframes((prev) => ({
                        ...prev,
                        [tf]: !prev[tf],
                      }))
                    }
                    className="flex items-center gap-1.5 min-w-0 flex-1 text-left cursor-pointer text-slate-700 dark:text-slate-200 hover:text-slate-900 dark:hover:text-white"
                    aria-expanded={!isTfCollapsed}
                    title={
                      isTfCollapsed
                        ? `Expand ${tfLabel}`
                        : `Collapse ${tfLabel}`
                    }
                    data-testid={`collapse-tf-${tf}`}
                  >
                    {isTfCollapsed ? (
                      <ChevronRight className="w-3.5 h-3.5 shrink-0 text-slate-500 dark:text-slate-400" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5 shrink-0 text-slate-500 dark:text-slate-400" />
                    )}
                    <span className="font-semibold text-[11px] tracking-wide truncate">
                      {tfLabel}
                    </span>
                    <span className="px-1.5 py-0.2 rounded-full text-[9px] bg-white/90 dark:bg-slate-700 text-slate-600 dark:text-slate-300 font-mono shrink-0">
                      {visibleCount}/{tfElements.length}
                    </span>
                  </button>
                  <button
                    onClick={() => handleToggleTimeframe(tf, !anyVisible)}
                    className={`flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium cursor-pointer transition-colors shrink-0 ${
                      anyVisible
                        ? 'text-sky-600 dark:text-sky-400 hover:bg-slate-300/60 dark:hover:bg-slate-700'
                        : 'text-slate-400 dark:text-slate-500 hover:text-slate-600 dark:hover:text-slate-300 hover:bg-slate-300/60 dark:hover:bg-slate-700'
                    }`}
                    title={
                      anyVisible
                        ? `Hide all ${tf} drawings`
                        : `Show all ${tf} drawings`
                    }
                    data-testid={`toggle-tf-${tf}`}
                  >
                    <span>{anyVisible ? 'Hide all' : 'Show all'}</span>
                    {anyVisible ? (
                      <Eye className="w-3.5 h-3.5" />
                    ) : (
                      <EyeOff className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>

                {!isTfCollapsed && (
                  <div className="space-y-1.5">
                    {tfGroup.typeGroups.map((tg) => renderTypeGroup(tf, tg))}
                  </div>
                )}
              </div>
            );
          })
        )}

        {elements.length === 0 && (
          <div className="text-center py-6 text-slate-400 dark:text-slate-500 text-xs">
            No elements found
          </div>
        )}
      </div>
    </div>
  );
};

export default LineItemsPopover;
