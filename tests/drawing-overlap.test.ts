import { describe, it, expect } from 'vitest';
import { hideDuplicateDrawings } from '../src/utils/drawingOverlapService.js';
import {
  computePoiTextLayout,
  extractHorizontalSegments,
  type HorizontalSegment,
} from '../src/utils/canvasDrawing.js';
import type {
  Candle,
  Drawing,
  LineDrawing,
  PoiDrawing,
  ZoneDrawing,
} from '../src/types/chart.js';

function level(
  id: string,
  price: number,
  text: string,
  priority: number | undefined,
  sourceTimeframe = 'M15',
): PoiDrawing {
  return {
    id,
    type: 'keyLevel',
    color: '#fff',
    topPrice: price,
    bottomPrice: price,
    text,
    priority,
    sourceTimeframe,
  };
}

function zone(
  id: string,
  top: number,
  bottom: number,
  text: string,
  priority: number,
  type: 'keyLevel' | 'poi' = 'keyLevel',
): PoiDrawing {
  return {
    id,
    type,
    color: '#fff',
    topPrice: top,
    bottomPrice: bottom,
    text,
    priority,
    sourceTimeframe: 'M15',
  };
}

function wave(id: string, from: number, to: number, priority: number) {
  const line: LineDrawing = {
    id,
    type: 'line',
    color: '#fff',
    direction: 'up',
    fromTime: from,
    toTime: to,
    priority,
    sourceTimeframe: 'M15',
  };
  return line;
}

function ids(drawings: Drawing[]): string[] {
  return drawings.map((d) => d.id);
}

describe('hideDuplicateDrawings', () => {
  it('keeps the highest priority level and merges the hidden label', () => {
    const result = hideDuplicateDrawings([
      level('inv', 1.1, 'Invalidation', 3),
      level('bro', 1.1, 'Break Out', 4),
      level('rh', 1.1, 'Recent High', 2),
    ]);

    expect(ids(result)).toEqual(['bro']);
    expect((result[0] as PoiDrawing).text).toBe(
      'Break Out · Invalidation · Recent High',
    );
  });

  it('adds the timeframe to merged labels when timeframes differ', () => {
    const result = hideDuplicateDrawings([
      level('inv-m15', 1.1, 'Invalidation', 1_003, 'M15'),
      level('rl-h1', 1.1, 'Recent Low', 2_002, 'H1'),
    ]);

    expect(ids(result)).toEqual(['rl-h1']);
    expect((result[0] as PoiDrawing).text).toBe(
      'Recent Low H1 · Invalidation M15',
    );
  });

  it('does not touch the input drawings', () => {
    const kept = level('bro', 1.1, 'Break Out', 4);
    hideDuplicateDrawings([kept, level('rh', 1.1, 'Recent High', 2)]);
    expect(kept.text).toBe('Break Out');
  });

  it('leaves drawings without priority alone', () => {
    const result = hideDuplicateDrawings([
      level('a', 1.1, 'A', undefined),
      level('b', 1.1, 'B', undefined),
    ]);
    expect(ids(result)).toEqual(['a', 'b']);
  });

  it('keeps levels at different prices', () => {
    const result = hideDuplicateDrawings([
      level('rh', 1.1, 'Recent High', 2),
      level('rl', 1.05, 'Recent Low', 2),
    ]);
    expect(ids(result)).toEqual(['rh', 'rl']);
  });

  it('hides a zone only when top and bottom both match', () => {
    const same = hideDuplicateDrawings([
      zone('poi', 1.2, 1.1, 'POI', 2, 'poi'),
      zone('kl', 1.2, 1.1, 'Key Level', 3),
    ]);
    expect(ids(same)).toEqual(['kl']);

    const partial = hideDuplicateDrawings([
      zone('kl', 1.2, 1.1, 'Key Level', 3),
      zone('poi', 1.15, 1.1, 'POI', 2, 'poi'),
    ]);
    expect(ids(partial)).toEqual(['kl', 'poi']);
  });

  it('does not compare a level with a zone edge', () => {
    const result = hideDuplicateDrawings([
      zone('kl', 1.2, 1.1, 'Key Level', 3),
      level('inv', 1.1, 'Invalidation', 3),
    ]);
    expect(ids(result)).toEqual(['kl', 'inv']);
  });

  it('hides a wave drawn over the same span by a stronger wave', () => {
    const result = hideDuplicateDrawings([
      wave('child', 100, 200, 1_900),
      wave('main', 100, 200, 2_002),
      wave('other', 200, 300, 1_900),
    ]);
    expect(ids(result)).toEqual(['main', 'other']);
  });

  it('merges range labels into the label field', () => {
    const range: ZoneDrawing = {
      id: 'rg',
      type: 'zone',
      color: '#fff',
      topPrice: 1.2,
      bottomPrice: 1.1,
      label: 'Range',
      priority: 1,
    };
    const result = hideDuplicateDrawings([
      range,
      { ...range, id: 'rg-h1', label: 'Range', priority: 5 },
    ]);
    expect(ids(result)).toEqual(['rg-h1']);
    expect((result[0] as ZoneDrawing).label).toBe('Range');
  });
});

describe('text layout avoids other drawings', () => {
  const timeScale = {
    timeToCoordinate: (t: unknown) => 50 + Number(t) / 2,
  } as unknown as Parameters<typeof computePoiTextLayout>[0]['timeScale'];
  const series = {
    priceToCoordinate: (p: number) => 500 - (p - 1) * 1000,
  } as unknown as Parameters<typeof computePoiTextLayout>[0]['series'];
  const measureTextWidth = (str: string) => str.length * 7;
  const textHeight = 15;

  function crosses(
    layout: ReturnType<typeof computePoiTextLayout>,
    y: number,
  ): boolean {
    return (
      y >= layout.y - layout.height / 2 && y <= layout.y + layout.height / 2
    );
  }

  const base = {
    text: 'Key Level',
    boxLeft: 50,
    boxRight: 400,
    candles: [] as Candle[],
    timeScale,
    series,
    measureTextWidth,
    fontSize: 11,
    paddingRight: 14,
    halfBar: 5.5,
  };

  it('moves zone text away from another drawing line', () => {
    const segments: HorizontalSegment[] = [
      { ownerId: 'poi', y: 128, left: 50, right: 400 },
    ];
    const layout = computePoiTextLayout({
      ...base,
      boxTop: 100,
      boxBottom: 160,
      midY: 130,
      ownerId: 'kl',
      lineSegments: segments,
    });

    expect(layout.visible).toBe(true);
    expect(crosses(layout, 128)).toBe(false);
    expect(layout.height).toBe(textHeight);
  });

  it('ignores its own lines', () => {
    const layout = computePoiTextLayout({
      ...base,
      boxTop: 100,
      boxBottom: 160,
      midY: 130,
      ownerId: 'kl',
      lineSegments: [{ ownerId: 'kl', y: 130, left: 50, right: 400 }],
    });
    expect(layout.y).toBe(130);
  });

  it('ignores lines that do not reach the text', () => {
    const layout = computePoiTextLayout({
      ...base,
      boxTop: 100,
      boxBottom: 160,
      midY: 130,
      ownerId: 'kl',
      lineSegments: [{ ownerId: 'poi', y: 130, left: 50, right: 120 }],
    });
    expect(layout.y).toBe(130);
  });

  it('moves level text above its line when another line crosses it', () => {
    const layout = computePoiTextLayout({
      ...base,
      text: 'Break Out',
      boxTop: 130,
      boxBottom: 130,
      midY: 130,
      ownerId: 'bro',
      lineSegments: [{ ownerId: 'kl', y: 133, left: 50, right: 400 }],
    });

    expect(layout.visible).toBe(true);
    expect(crosses(layout, 133)).toBe(false);
    expect(crosses(layout, 130)).toBe(false);
    expect(layout.boxLeftLineEnd).toBe(400);
    expect(layout.boxRightLineStart).toBe(400);
  });

  it('does not place text over text already drawn', () => {
    const occupied = { left: 300, right: 400, top: 120, bottom: 140 };
    const layout = computePoiTextLayout({
      ...base,
      boxTop: 100,
      boxBottom: 160,
      midY: 130,
      ownerId: 'poi',
      occupiedRects: [occupied],
    });

    const overlaps =
      layout.x < occupied.right &&
      layout.x + layout.width > occupied.left &&
      layout.y - layout.height / 2 < occupied.bottom &&
      layout.y + layout.height / 2 > occupied.top;
    expect(overlaps).toBe(false);
  });
});

describe('extractHorizontalSegments', () => {
  const candles: Candle[] = [0, 120, 240].map((time) => ({
    time,
    open: 1.1,
    high: 1.2,
    low: 1.0,
    close: 1.1,
  }));
  const timeScale = {
    timeToCoordinate: (t: unknown) => 50 + Number(t) / 2,
  } as unknown as Parameters<typeof extractHorizontalSegments>[2];
  const series = {
    priceToCoordinate: (p: number) => 500 - (p - 1) * 1000,
  } as unknown as Parameters<typeof extractHorizontalSegments>[3];

  it('returns border and center lines of levels and zones', () => {
    const drawings: Drawing[] = [
      {
        ...zone('kl', 1.2, 1.1, 'Key Level', 3),
        showBorder: true,
        fromTime: 0,
        mode: 'infinite',
      },
      {
        ...level('bro', 1.15, 'Break Out', 4),
        showCenterLine: true,
        fromTime: 120,
        mode: 'infinite',
      },
    ];
    const segments = extractHorizontalSegments(
      drawings,
      candles,
      timeScale,
      series,
      400,
      'M15',
    );

    const byOwner = (id: string) =>
      segments
        .filter((s) => s.ownerId === id)
        .map((s) => Math.round(s.y))
        .sort((a, b) => a - b);
    expect(byOwner('kl')).toEqual([300, 400]);
    expect(byOwner('bro')).toEqual([350]);
    expect(segments.every((s) => s.right === 400)).toBe(true);
  });
});
