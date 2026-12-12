import {
  type Drawing,
  isLineDrawing,
  isPoiDrawing,
  isZoneDrawing,
} from '../types/chart.js';

const LABEL_SEPARATOR = ' · ';

function overlapKey(drawing: Drawing): string | null {
  if (drawing.priority === undefined) return null;
  if (isLineDrawing(drawing)) {
    return `line:${drawing.fromTime}:${drawing.toTime}:${drawing.direction}`;
  }
  if (isPoiDrawing(drawing)) {
    if (drawing.topPrice === drawing.bottomPrice) {
      return `level:${drawing.topPrice}`;
    }
    return `zone:${drawing.topPrice}:${drawing.bottomPrice}`;
  }
  if (isZoneDrawing(drawing)) {
    if (drawing.topPrice === undefined || drawing.bottomPrice === undefined) {
      return null;
    }
    return `zone:${drawing.topPrice}:${drawing.bottomPrice}`;
  }
  return null;
}

function labelOf(drawing: Drawing): string | undefined {
  if (isPoiDrawing(drawing)) {
    return drawing.text || drawing.label || drawing.displayName;
  }
  if (isZoneDrawing(drawing)) return drawing.label || drawing.displayName;
  return undefined;
}

function withLabel(drawing: Drawing, label: string): Drawing {
  if (isPoiDrawing(drawing)) return { ...drawing, text: label };
  if (isZoneDrawing(drawing)) return { ...drawing, label };
  return drawing;
}

function mergedLabel(members: Drawing[]): string | undefined {
  const timeframes = new Set(members.map((d) => d.sourceTimeframe));
  const showTimeframe = timeframes.size > 1;
  const labels: string[] = [];
  for (const member of members) {
    const label = labelOf(member);
    if (!label) continue;
    const full =
      showTimeframe && member.sourceTimeframe
        ? `${label} ${member.sourceTimeframe}`
        : label;
    if (!labels.includes(full)) labels.push(full);
  }
  return labels.length > 0 ? labels.join(LABEL_SEPARATOR) : undefined;
}

export function hideDuplicateDrawings(drawings: Drawing[]): Drawing[] {
  const groups = new Map<string, Drawing[]>();
  for (const drawing of drawings) {
    const key = overlapKey(drawing);
    if (key === null) continue;
    const members = groups.get(key);
    if (members) members.push(drawing);
    else groups.set(key, [drawing]);
  }

  const replacements = new Map<Drawing, Drawing | null>();
  for (const members of groups.values()) {
    if (members.length < 2) continue;
    const ranked = [...members].sort(
      (a, b) => (b.priority ?? 0) - (a.priority ?? 0),
    );
    const winner = ranked[0]!;
    const label = mergedLabel(ranked);
    replacements.set(winner, label ? withLabel(winner, label) : winner);
    for (const loser of ranked.slice(1)) replacements.set(loser, null);
  }

  const result: Drawing[] = [];
  for (const drawing of drawings) {
    const replacement = replacements.get(drawing);
    if (replacement === null) continue;
    result.push(replacement ?? drawing);
  }
  return result;
}
