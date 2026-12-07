import type React from 'react';
import { useRef, useEffect, useMemo } from 'react';
import { type ForexChartData } from '../../types/chart.js';
import { getStandardizedInfoEntries } from '../../utils/chartInfoService.js';

export interface InfoPopoverProps {
  isOpen: boolean;
  onClose: () => void;
  chartData: ForexChartData;
  rightOffset?: number;
  onMouseEnter?: () => void;
  onMouseLeave?: () => void;
}

export const InfoPopover: React.FC<InfoPopoverProps> = ({
  isOpen,
  onClose,
  chartData,
  rightOffset,
  onMouseEnter,
  onMouseLeave,
}) => {
  const panelRef = useRef<HTMLDivElement>(null);

  const infoEntries = useMemo(
    () => getStandardizedInfoEntries(chartData),
    [chartData],
  );

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) {
        const toggleBtn = document.getElementById('btn-chart-info');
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

  if (!isOpen) return null;

  return (
    <div
      ref={panelRef}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      style={
        rightOffset !== undefined ? { right: `${rightOffset}px` } : undefined
      }
      className={`z-40 w-[420px] max-w-[calc(100vw-24px)] max-h-[75vh] overflow-y-auto bg-white dark:bg-[#0c121e] border border-slate-200 dark:border-slate-800 rounded-xl p-1.5 text-xs select-none shadow-none ${
        rightOffset !== undefined
          ? 'absolute top-12'
          : 'fixed top-12 right-3 lg:absolute lg:top-full lg:mt-1.5 lg:right-0'
      }`}
      data-testid="info-popover"
      data-responsive-popover="info"
    >
      <div className="rounded-lg border border-slate-200/80 dark:border-slate-800/80 bg-slate-50/50 dark:bg-slate-900/30 divide-y divide-slate-100 dark:divide-slate-800/60 overflow-hidden">
        {infoEntries.map((entry, idx) => (
          <div
            key={idx}
            className="flex items-center justify-between gap-4 px-3 py-2 text-xs"
          >
            <span className="text-slate-500 dark:text-slate-400 font-medium shrink-0 whitespace-nowrap">
              {entry.key}
            </span>
            <span className="text-slate-800 dark:text-slate-200 font-semibold text-right font-mono text-[11px] whitespace-nowrap">
              {entry.value}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
};

export default InfoPopover;
