import type React from 'react';
import { useState, useRef, useEffect } from 'react';
import {
  SkipBack,
  ChevronLeft,
  Play,
  Pause,
  ChevronRight,
  SkipForward,
  ChevronUp,
  GripVertical,
  X,
} from 'lucide-react';
import {
  REPLAY_SPEED_OPTIONS,
  formatReplaySpeed,
  clampReplayBarPosition,
  type ReplayBarPosition,
  type ReplaySpeed,
  type ReplayStepMetadata,
} from '../../utils/replayService.js';

export interface ReplayBarProps {
  currentStepIndex: number;
  totalSteps: number;
  isPlaying: boolean;
  speed: ReplaySpeed;
  stepMeta: ReplayStepMetadata | null;
  position: ReplayBarPosition | null;
  onStepChange: (nextIndex: number) => void;
  prevStepIndex?: number;
  nextStepIndex?: number;
  onTogglePlay: () => void;
  onSpeedChange: (speed: ReplaySpeed) => void;
  onPositionChange: (pos: ReplayBarPosition) => void;
  onClose: () => void;
}

export const ReplayBar: React.FC<ReplayBarProps> = ({
  currentStepIndex,
  totalSteps,
  isPlaying,
  speed,
  stepMeta,
  position,
  onStepChange,
  prevStepIndex,
  nextStepIndex,
  onTogglePlay,
  onSpeedChange,
  onPositionChange,
  onClose,
}) => {
  const [isSpeedMenuOpen, setIsSpeedMenuOpen] = useState<boolean>(false);
  const [dragPosition, setDragPosition] = useState<ReplayBarPosition | null>(
    null,
  );
  const speedMenuRef = useRef<HTMLDivElement>(null);
  const barContainerRef = useRef<HTMLDivElement>(null);
  const [viewportSize, setViewportSize] = useState<{
    width: number;
    height: number;
  }>(() => ({
    width: typeof window !== 'undefined' ? window.innerWidth : 1280,
    height: typeof window !== 'undefined' ? window.innerHeight : 720,
  }));
  const [barSize, setBarSize] = useState<{ width: number; height: number }>(
    () => ({
      width:
        typeof window !== 'undefined'
          ? Math.min(340, Math.max(240, window.innerWidth - 16))
          : 340,
      height: 40,
    }),
  );

  useEffect(() => {
    const handleResize = () => {
      setViewportSize({
        width: window.innerWidth,
        height: window.innerHeight,
      });
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  useEffect(() => {
    const el = barContainerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      setBarSize((prev) =>
        Math.abs(prev.width - rect.width) < 1 &&
        Math.abs(prev.height - rect.height) < 1
          ? prev
          : { width: rect.width, height: rect.height },
      );
    }
  }, [viewportSize, currentStepIndex, totalSteps]);

  useEffect(() => {
    if (!isSpeedMenuOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (
        speedMenuRef.current &&
        !speedMenuRef.current.contains(e.target as Node)
      ) {
        setIsSpeedMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isSpeedMenuOpen]);

  const caption = stepMeta?.title || stepMeta?.description;
  const activePos = dragPosition ?? position;
  const resolvedPos = activePos
    ? clampReplayBarPosition(activePos, barSize, viewportSize)
    : null;

  const handleDragStart = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const container = barContainerRef.current;
    if (!container) return;
    e.preventDefault();

    const rect = container.getBoundingClientRect();
    const offsetX = e.clientX - rect.left;
    const offsetY = e.clientY - rect.top;
    let latestPos: ReplayBarPosition = {
      x: Math.round(rect.left),
      y: Math.round(rect.top),
    };
    setDragPosition(latestPos);

    const handlePointerMove = (moveEvent: PointerEvent) => {
      latestPos = clampReplayBarPosition(
        {
          x: moveEvent.clientX - offsetX,
          y: moveEvent.clientY - offsetY,
        },
        { width: rect.width, height: rect.height },
        { width: window.innerWidth, height: window.innerHeight },
      );
      setDragPosition(latestPos);
    };

    const handlePointerUp = () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerUp);
      setDragPosition(null);
      onPositionChange(latestPos);
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerUp);
  };

  return (
    <div
      ref={barContainerRef}
      style={
        resolvedPos
          ? { left: `${resolvedPos.x}px`, top: `${resolvedPos.y}px` }
          : undefined
      }
      className={
        resolvedPos
          ? 'fixed z-30 flex flex-col items-center gap-1.5 max-w-[calc(100vw-16px)]'
          : 'fixed bottom-[74px] left-1/2 -translate-x-1/2 z-30 flex flex-col items-center gap-1.5 max-w-[calc(100vw-24px)]'
      }
    >
      {caption && (
        <div
          className="absolute bottom-full left-1/2 -translate-x-1/2 mb-1.5 pointer-events-none px-2.5 py-1 rounded-lg bg-white/90 dark:bg-slate-900/90 border border-slate-200 dark:border-slate-700/80 backdrop-blur-md shadow-sm text-[11px] font-medium text-slate-700 dark:text-slate-200 truncate max-w-[min(360px,calc(100vw-32px))]"
          title={stepMeta?.description || stepMeta?.title || undefined}
        >
          {caption}
        </div>
      )}

      <div
        id="tour-replay-bar"
        data-responsive-popover="replay-bar"
        className="inline-flex items-center max-w-full h-9 px-1.5 gap-0.5 sm:gap-1 rounded-xl bg-white/95 dark:bg-slate-900/95 border border-slate-200 dark:border-slate-700/80 backdrop-blur-md shadow-lg"
      >
        <button
          type="button"
          onPointerDown={handleDragStart}
          className="inline-flex items-center justify-center w-6 h-7 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-grab active:cursor-grabbing touch-none transition-colors"
          title="Drag to move"
          aria-label="Drag replay bar"
        >
          <GripVertical className="w-3.5 h-3.5" />
        </button>
        <button
          onClick={() => onStepChange(0)}
          disabled={currentStepIndex <= 0}
          className="hidden sm:inline-flex items-center justify-center w-7 h-7 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 disabled:pointer-events-none cursor-pointer transition-colors"
          title="First step (Home)"
          aria-label="First step"
        >
          <SkipBack className="w-3.5 h-3.5" />
        </button>

        <button
          onClick={() => onStepChange(prevStepIndex ?? currentStepIndex - 1)}
          disabled={currentStepIndex <= 0}
          className="inline-flex items-center justify-center w-7 h-7 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 disabled:pointer-events-none cursor-pointer transition-colors"
          title="Previous step (←)"
          aria-label="Previous step"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>

        <button
          onClick={onTogglePlay}
          className={`inline-flex items-center justify-center w-7 h-7 rounded-lg cursor-pointer transition-colors ${
            isPlaying
              ? 'bg-sky-500 text-white hover:bg-sky-600'
              : 'bg-sky-500/15 text-sky-600 dark:text-sky-300 hover:bg-sky-500/25'
          }`}
          title={isPlaying ? 'Pause replay (Space)' : 'Play replay (Space)'}
          aria-label={isPlaying ? 'Pause replay' : 'Play replay'}
        >
          {isPlaying ? (
            <Pause className="w-3.5 h-3.5" />
          ) : (
            <Play className="w-3.5 h-3.5 fill-current" />
          )}
        </button>

        <button
          onClick={() => onStepChange(nextStepIndex ?? currentStepIndex + 1)}
          disabled={currentStepIndex >= totalSteps}
          className="inline-flex items-center justify-center w-7 h-7 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 disabled:pointer-events-none cursor-pointer transition-colors"
          title="Next step (→)"
          aria-label="Next step"
        >
          <ChevronRight className="w-4 h-4" />
        </button>

        <button
          onClick={() => onStepChange(totalSteps)}
          disabled={currentStepIndex >= totalSteps}
          className="hidden sm:inline-flex items-center justify-center w-7 h-7 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 disabled:pointer-events-none cursor-pointer transition-colors"
          title="Last step (End)"
          aria-label="Last step"
        >
          <SkipForward className="w-3.5 h-3.5" />
        </button>

        <div className="h-4 w-px bg-slate-200 dark:bg-slate-700/80 mx-0.5" />

        <div className="inline-flex items-center gap-1.5 sm:gap-2 px-0.5 sm:px-1">
          <input
            type="range"
            min={0}
            max={totalSteps}
            step={1}
            value={currentStepIndex}
            onChange={(e) => onStepChange(Number(e.target.value))}
            aria-label="Replay progress"
            className="w-12 sm:w-28 h-1.5 accent-sky-500 cursor-pointer"
          />
          <span className="min-w-[52px] text-center text-[11px] font-medium text-slate-600 dark:text-slate-300 tabular-nums select-none">
            {currentStepIndex + 1}/{totalSteps + 1}
          </span>
        </div>

        <div className="h-4 w-px bg-slate-200 dark:bg-slate-700/80 mx-0.5" />

        <div ref={speedMenuRef} className="relative">
          <button
            onClick={() => setIsSpeedMenuOpen((prev) => !prev)}
            className="inline-flex items-center justify-center gap-0.5 h-7 px-1.5 sm:px-2 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer transition-colors tabular-nums"
            title="Playback speed"
            aria-label="Playback speed"
          >
            <span>{formatReplaySpeed(speed)}</span>
            <ChevronUp className="w-3 h-3 text-slate-400" />
          </button>

          {isSpeedMenuOpen && (
            <div className="absolute bottom-full right-0 mb-1.5 z-40 min-w-[72px] p-1 rounded-xl bg-white/95 dark:bg-slate-900/95 border border-slate-200 dark:border-slate-700/80 backdrop-blur-md shadow-xl flex flex-col gap-0.5">
              {REPLAY_SPEED_OPTIONS.map((opt) => (
                <button
                  key={opt}
                  onClick={() => {
                    onSpeedChange(opt);
                    setIsSpeedMenuOpen(false);
                  }}
                  className={`w-full px-2.5 py-1 rounded-lg text-xs font-medium text-left cursor-pointer transition-colors tabular-nums ${
                    speed === opt
                      ? 'bg-sky-500 text-white'
                      : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {formatReplaySpeed(opt)}
                </button>
              ))}
            </div>
          )}
        </div>

        <button
          onClick={onClose}
          className="inline-flex items-center justify-center w-7 h-7 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer transition-colors"
          title="Hide replay bar"
          aria-label="Hide replay bar"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};

export default ReplayBar;
