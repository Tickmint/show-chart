import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { ChartElement, Drawing } from '../src/types/chart.js';
import {
  getElementCategory,
  groupElementsByTimeframeAndType,
} from '../src/utils/elementGrouping.js';
import { LineItemsPopover } from '../src/components/Controls/LineItemsPopover.js';

function makeElement(
  id: string,
  name: string,
  drawingType: Drawing['type'] | null,
  sourceTimeframe?: string,
  category?: ChartElement['category'],
): ChartElement {
  const drawings: Drawing[] = drawingType
    ? [
        {
          id: `${id}-d1`,
          type: drawingType,
          color: '#38bdf8',
          sourceTimeframe,
        } as Drawing,
      ]
    : [];

  return {
    id,
    name,
    displayName: name,
    color: '#38bdf8',
    sourceTimeframe,
    drawings,
    colors: ['#38bdf8'],
    ...(category ? { category } : {}),
  };
}

describe('Element grouping (Timeframe -> Drawing Type -> Elements)', () => {
  it('classifies every drawing type and explicit label category accurately', () => {
    expect(getElementCategory(makeElement('1', 'Line', 'line', 'M2'))).toBe(
      'line',
    );
    expect(getElementCategory(makeElement('2', 'Box', 'box', 'M2'))).toBe(
      'zone',
    );
    expect(getElementCategory(makeElement('3', 'Zone', 'zone', 'M2'))).toBe(
      'zone',
    );
    expect(getElementCategory(makeElement('4', 'POI', 'poi', 'M2'))).toBe(
      'poi',
    );
    expect(getElementCategory(makeElement('5', 'KL', 'keyLevel', 'M2'))).toBe(
      'poi',
    );
    expect(getElementCategory(makeElement('6', 'Pibo', 'pibo', 'M2'))).toBe(
      'pibo',
    );
    expect(getElementCategory(makeElement('7', 'Fib', 'fibonacci', 'M2'))).toBe(
      'pibo',
    );
    expect(getElementCategory(makeElement('8', 'Pos', 'position', 'M2'))).toBe(
      'position',
    );
    expect(getElementCategory(makeElement('9', 'Long', 'long', 'M2'))).toBe(
      'position',
    );
    expect(getElementCategory(makeElement('10', 'Short', 'short', 'M2'))).toBe(
      'position',
    );
    expect(getElementCategory(makeElement('11', 'Trade', 'trade', 'M2'))).toBe(
      'position',
    );
    expect(
      getElementCategory(makeElement('12', 'Callout', 'line', 'M2', 'label')),
    ).toBe('label');
    expect(getElementCategory(makeElement('13', 'Empty', null, 'M2'))).toBe(
      'other',
    );
  });

  it('groups multi-timeframe elements descending by timeframe and canonically by type', () => {
    const elements: ChartElement[] = [
      makeElement('el-common', 'Common Note', null),
      makeElement('el-m1-pos', 'M1 Pos', 'position', 'M1'),
      makeElement('el-m2-poi-1', 'M2 POI 1', 'poi', 'M2'),
      makeElement('el-m2-line', 'M2 Line', 'line', 'M2'),
      makeElement('el-m2-poi-2', 'M2 POI 2', 'keyLevel', 'M2'),
      makeElement('el-m5-pibo', 'M5 Pibo', 'pibo', 'M5'),
    ];

    const grouped = groupElementsByTimeframeAndType(elements);

    expect(grouped.map((g) => g.timeframe)).toEqual([
      'M5',
      'M2',
      'M1',
      'Common',
    ]);

    const m2Group = grouped[1]!;
    expect(m2Group.typeGroups.map((tg) => tg.type)).toEqual(['line', 'poi']);
    expect(m2Group.typeGroups[1]!.elements.map((e) => e.id)).toEqual([
      'el-m2-poi-1',
      'el-m2-poi-2',
    ]);

    expect(grouped[0]!.typeGroups.map((tg) => tg.type)).toEqual(['pibo']);
    expect(grouped[2]!.typeGroups.map((tg) => tg.type)).toEqual(['position']);
    expect(grouped[3]!.typeGroups.map((tg) => tg.type)).toEqual(['other']);
  });

  it('omits timeframe wrapper when only a single timeframe exists and renders type groups', () => {
    const elements: ChartElement[] = [
      makeElement('m2-line-1', 'M2 Bullish MS', 'line', 'M2'),
      makeElement('m2-poi-1', 'M2 POI', 'poi', 'M2'),
      makeElement('m2-pos-1', 'M2 Pos 1', 'position', 'M2'),
    ];

    const html = renderToStaticMarkup(
      React.createElement(LineItemsPopover, {
        isOpen: true,
        onClose: vi.fn(),
        elements,
        elementVisibility: {},
        onToggleElementVisibility: vi.fn(),
        hoveredElementId: null,
        onHoverElement: vi.fn(),
      }),
    );

    expect(html).toContain('>Elements<');
    expect(html).not.toContain('Elements by Timeframe');
    expect(html).not.toContain('data-testid="timeframe-group-M2"');
    expect(html).not.toContain('data-testid="collapse-tf-M2"');
    expect(html).not.toContain('Timeframe M2');

    expect(html).toContain('data-testid="type-group-M2-line"');
    expect(html).toContain('data-testid="type-group-M2-poi"');
    expect(html).toContain('data-testid="type-group-M2-position"');
    expect(html).toContain('data-testid="toggle-type-M2-line"');
    expect(html).toContain('data-testid="toggle-type-M2-poi"');
    expect(html).toContain('data-testid="toggle-type-M2-position"');
    expect(html).toContain('data-testid="element-item-m2-line-1"');
    expect(html).toContain('data-testid="element-item-m2-poi-1"');
    expect(html).toContain('data-testid="element-item-m2-pos-1"');
  });

  it('renders 3-level hierarchy (Timeframe -> Type -> Elements) for multiple timeframes', () => {
    const elements: ChartElement[] = [
      makeElement('m2-line-1', 'M2 Line', 'line', 'M2'),
      makeElement('m5-poi-1', 'M5 POI', 'poi', 'M5'),
    ];

    const html = renderToStaticMarkup(
      React.createElement(LineItemsPopover, {
        isOpen: true,
        onClose: vi.fn(),
        elements,
        elementVisibility: {},
        onToggleElementVisibility: vi.fn(),
        hoveredElementId: null,
        onHoverElement: vi.fn(),
      }),
    );

    expect(html).toContain('Elements by Timeframe');

    const m5Index = html.indexOf('data-testid="timeframe-group-M5"');
    const m2Index = html.indexOf('data-testid="timeframe-group-M2"');
    expect(m5Index).toBeGreaterThan(-1);
    expect(m2Index).toBeGreaterThan(m5Index);

    expect(html).toContain('data-testid="type-group-M5-poi"');
    expect(html).toContain('data-testid="toggle-type-M5-poi"');
    expect(html).toContain('data-testid="type-group-M2-line"');
    expect(html).toContain('data-testid="toggle-type-M2-line"');
    expect(html).toContain('data-testid="collapse-tf-M5"');
    expect(html).toContain('data-testid="collapse-tf-M2"');
    expect(html).toContain('aria-expanded="true"');
  });

  it('displays accurate visible/total count badge on each type group', () => {
    const elements: ChartElement[] = [
      makeElement('m2-pos-1', 'M2 Pos 1', 'position', 'M2'),
      makeElement('m2-pos-2', 'M2 Pos 2', 'position', 'M2'),
    ];

    const html = renderToStaticMarkup(
      React.createElement(LineItemsPopover, {
        isOpen: true,
        onClose: vi.fn(),
        elements,
        elementVisibility: {
          'm2-pos-1': true,
          'm2-pos-2': false,
        },
        onToggleElementVisibility: vi.fn(),
        hoveredElementId: null,
        onHoverElement: vi.fn(),
      }),
    );

    expect(html).toContain('1/2');
  });

  it('App.tsx hides Elements button and popover when activeElements.length is 0 (0/0)', () => {
    const appPath = path.resolve(__dirname, '../src/App.tsx');
    const appContent = fs.readFileSync(appPath, 'utf-8');

    expect(appContent).toContain(
      'const hasElements = hasCandles && activeElements.length > 0;',
    );

    const desktopBtnIdx = appContent.indexOf('id="btn-show-hide-item"');
    expect(desktopBtnIdx).toBeGreaterThan(-1);
    const desktopPrefix = appContent.slice(
      Math.max(0, desktopBtnIdx - 120),
      desktopBtnIdx,
    );
    expect(desktopPrefix).toContain('{hasElements && (');

    const mobileBtnIdx = appContent.indexOf(
      'data-mobile-menu-action="elements"',
    );
    expect(mobileBtnIdx).toBeGreaterThan(-1);
    const mobilePrefix = appContent.slice(
      Math.max(0, mobileBtnIdx - 120),
      mobileBtnIdx,
    );
    expect(mobilePrefix).toContain('{hasElements && (');

    const popoverIdx = appContent.indexOf('<LineItemsPopover');
    expect(popoverIdx).toBeGreaterThan(-1);
    const popoverPrefix = appContent.slice(
      Math.max(0, popoverIdx - 150),
      popoverIdx,
    );
    expect(popoverPrefix).toContain('{isPopoverOpen && hasElements && (');
  });
});
