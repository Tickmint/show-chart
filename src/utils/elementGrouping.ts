import {
  type ChartElement,
  type ElementCategoryKey,
  isLineDrawing,
  isPiboDrawing,
  isPoiDrawing,
  isPositionDrawing,
  isZoneDrawing,
} from '../types/chart.js';
import { parseTimeframeDuration } from './timeframeService.js';

export const ELEMENT_CATEGORY_ORDER: readonly ElementCategoryKey[] = [
  'line',
  'zone',
  'poi',
  'pibo',
  'position',
  'label',
  'other',
];

export const ELEMENT_CATEGORY_LABELS: Record<ElementCategoryKey, string> = {
  line: 'Lines',
  zone: 'Boxes / Zones',
  poi: 'POI / Key Levels',
  pibo: 'Fibonacci / Pibo',
  position: 'Positions',
  label: 'Labels',
  other: 'Other',
};

export interface ElementTypeGroup {
  type: ElementCategoryKey;
  label: string;
  elements: ChartElement[];
}

export interface TimeframeElementGroup {
  timeframe: string;
  elements: ChartElement[];
  typeGroups: ElementTypeGroup[];
}

export function getElementCategory(el: ChartElement): ElementCategoryKey {
  if (el.category) {
    return el.category;
  }
  const first = el.drawings[0];
  if (!first) {
    return 'other';
  }
  if (isPositionDrawing(first)) return 'position';
  if (isPiboDrawing(first)) return 'pibo';
  if (isPoiDrawing(first)) return 'poi';
  if (isZoneDrawing(first)) return 'zone';
  if (isLineDrawing(first)) return 'line';
  return 'other';
}

export function groupElementsByTimeframeAndType(
  elements: ChartElement[],
): TimeframeElementGroup[] {
  const byTimeframe: Record<string, ChartElement[]> = {};
  for (const el of elements) {
    const tf = el.sourceTimeframe || 'Common';
    if (!byTimeframe[tf]) {
      byTimeframe[tf] = [];
    }
    byTimeframe[tf].push(el);
  }

  const sortedTimeframes = Object.keys(byTimeframe).sort((a, b) => {
    if (a === 'Common') return 1;
    if (b === 'Common') return -1;
    return parseTimeframeDuration(b) - parseTimeframeDuration(a);
  });

  return sortedTimeframes.map((timeframe) => {
    const tfElements = byTimeframe[timeframe] || [];
    const buckets: Partial<Record<ElementCategoryKey, ChartElement[]>> = {};

    for (const el of tfElements) {
      const category = getElementCategory(el);
      if (!buckets[category]) {
        buckets[category] = [];
      }
      buckets[category]!.push(el);
    }

    const typeGroups: ElementTypeGroup[] = [];
    for (const category of ELEMENT_CATEGORY_ORDER) {
      const groupElements = buckets[category];
      if (groupElements && groupElements.length > 0) {
        typeGroups.push({
          type: category,
          label: ELEMENT_CATEGORY_LABELS[category],
          elements: groupElements,
        });
      }
    }

    return {
      timeframe,
      elements: tfElements,
      typeGroups,
    };
  });
}
