export const MIN_BAR_SPACING = 4;
export const MAX_BAR_SPACING = 85;
export const DEFAULT_BAR_SPACING = 11;
export const DEFAULT_RIGHT_OFFSET = 18;
export const DEFAULT_SCALE_MARGINS = { top: 0.18, bottom: 0.18 };

export interface DefaultViewport {
  barSpacing: number;
  minBarSpacing: number;
  from: number;
  to: number;
}

export function computeDefaultViewport(
  candleCount: number,
  containerWidth: number,
): DefaultViewport {
  const safeWidth = containerWidth > 0 ? containerWidth : 1200;

  let targetBarSpacing = DEFAULT_BAR_SPACING;
  if (candleCount > 0 && candleCount <= 40) {
    const coverageRatio = Math.min(
      0.62,
      Math.max(0.42, 0.7 - candleCount * 0.006),
    );
    const calculatedSpacing = Math.floor(
      (safeWidth * coverageRatio) / candleCount,
    );
    targetBarSpacing = Math.min(65, Math.max(16, calculatedSpacing));
  } else if (candleCount > 0 && candleCount <= 70) {
    targetBarSpacing = 14;
  }

  targetBarSpacing = Math.max(MIN_BAR_SPACING, targetBarSpacing);

  const visibleBars = Math.max(12, Math.floor(safeWidth / targetBarSpacing));

  let from: number;
  let to: number;

  if (candleCount <= 0) {
    from = 0;
    to = visibleBars;
  } else if (candleCount < visibleBars) {
    const candleCenter = (candleCount - 1) / 2;
    const halfVisible = visibleBars / 2;
    from = candleCenter - halfVisible;
    to = candleCenter + halfVisible;
  } else {
    to = candleCount - 1 + DEFAULT_RIGHT_OFFSET;
    from = to - visibleBars;
  }

  return {
    barSpacing: targetBarSpacing,
    minBarSpacing: MIN_BAR_SPACING,
    from,
    to,
  };
}

export function computeReplayFollowRange(
  prevRange: { from: number; to: number },
  prevCount: number,
  nextCount: number,
  forceFollow = false,
): { from: number; to: number } {
  const delta = nextCount - prevCount;
  if (delta === 0 && !forceFollow) return prevRange;

  const span = Math.max(12, prevRange.to - prevRange.from);
  const minRightPad = Math.max(DEFAULT_RIGHT_OFFSET, Math.round(span * 0.18));

  if (forceFollow || prevRange.to >= prevCount - 5) {
    const nextTo = Math.max(prevRange.to + delta, nextCount - 1 + minRightPad);
    return {
      from: nextTo - span,
      to: nextTo,
    };
  }

  return prevRange;
}
