import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_VIEWPORTS,
  analyzeLayoutSnapshot,
  formatAuditReport,
  parseCliArgs,
} from '../verify-script/responsive/responsive-audit.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const root = path.resolve(__dirname, '..');

describe('responsive verification audit', () => {
  it('defines mobile, tablet, and desktop default viewports', () => {
    expect(DEFAULT_VIEWPORTS).toEqual([
      { name: 'mobile', width: 375, height: 812 },
      { name: 'tablet', width: 768, height: 1024 },
      { name: 'desktop', width: 1440, height: 900 },
    ]);
  });

  it('returns zero issues for a valid layout snapshot and tolerates <= 1px subpixel rounding', () => {
    const cleanIssues = analyzeLayoutSnapshot({
      innerWidth: 375,
      innerHeight: 812,
      documentScrollWidth: 375,
      rootWidth: 375,
      rootHeight: 812,
      chartLoaded: true,
      interactiveElements: [
        {
          id: 'el-0',
          ancestorIds: [],
          selector: 'button.toolbar-btn',
          text: 'Theme',
          left: 12,
          right: 60,
          top: 12,
          bottom: 44,
          width: 48,
          height: 32,
        },
      ],
      pageErrors: [],
    });
    expect(cleanIssues).toEqual([]);

    const subpixelIssues = analyzeLayoutSnapshot({
      innerWidth: 375,
      innerHeight: 812,
      documentScrollWidth: 375.5,
      rootWidth: 375,
      rootHeight: 812,
      chartLoaded: true,
      interactiveElements: [
        {
          id: 'el-0',
          ancestorIds: [],
          selector: 'button.edge-btn',
          text: 'Edge',
          left: -0.5,
          right: 375.5,
          top: 12,
          bottom: 44,
          width: 40,
          height: 32,
        },
      ],
      pageErrors: [],
    });
    expect(subpixelIssues).toEqual([]);
  });

  it('flags horizontal-overflow when documentScrollWidth exceeds innerWidth + 1', () => {
    const issues = analyzeLayoutSnapshot({
      innerWidth: 375,
      innerHeight: 812,
      documentScrollWidth: 420,
      rootWidth: 375,
      rootHeight: 812,
      interactiveElements: [],
      pageErrors: [],
    });

    expect(issues.some((issue) => issue.type === 'horizontal-overflow')).toBe(
      true,
    );
  });

  it('flags root-collapsed when #root width or height is <= 0', () => {
    const zeroWidth = analyzeLayoutSnapshot({
      innerWidth: 1440,
      innerHeight: 900,
      documentScrollWidth: 1440,
      rootWidth: 0,
      rootHeight: 900,
      interactiveElements: [],
      pageErrors: [],
    });
    expect(zeroWidth.some((issue) => issue.type === 'root-collapsed')).toBe(
      true,
    );

    const zeroHeight = analyzeLayoutSnapshot({
      innerWidth: 1440,
      innerHeight: 900,
      documentScrollWidth: 1440,
      rootWidth: 1440,
      rootHeight: 0,
      interactiveElements: [],
      pageErrors: [],
    });
    expect(zeroHeight.some((issue) => issue.type === 'root-collapsed')).toBe(
      true,
    );
  });

  it('flags clipped-element when a visible interactive element extends outside viewport', () => {
    const issues = analyzeLayoutSnapshot({
      innerWidth: 375,
      innerHeight: 812,
      documentScrollWidth: 375,
      rootWidth: 375,
      rootHeight: 812,
      interactiveElements: [
        {
          id: 'el-0',
          ancestorIds: [],
          selector: 'button#left-clipped',
          text: 'Left',
          left: -12,
          right: 40,
          top: 12,
          bottom: 44,
          width: 52,
          height: 32,
        },
        {
          id: 'el-1',
          ancestorIds: [],
          selector: 'button#right-clipped',
          text: 'Right',
          left: 340,
          right: 395,
          top: 12,
          bottom: 44,
          width: 55,
          height: 32,
        },
      ],
      pageErrors: [],
    });

    const clipped = issues.filter((issue) => issue.type === 'clipped-element');
    expect(clipped).toHaveLength(2);
    expect(clipped[0]?.message).toContain('button#left-clipped');
    expect(clipped[1]?.message).toContain('button#right-clipped');
  });

  it('flags overlapping-elements when two non-nested visible controls overlap by more than 1px', () => {
    const issues = analyzeLayoutSnapshot({
      innerWidth: 375,
      innerHeight: 812,
      documentScrollWidth: 375,
      rootWidth: 375,
      rootHeight: 812,
      chartLoaded: true,
      interactiveElements: [
        {
          id: 'el-0',
          ancestorIds: [],
          selector: 'div#tour-case-selector',
          text: 'Case 1/2 EURUSD',
          left: 12,
          right: 260,
          top: 12,
          bottom: 44,
          width: 248,
          height: 32,
        },
        {
          id: 'el-1',
          ancestorIds: [],
          selector: 'button#btn-chart-info',
          text: 'Info',
          left: 15,
          right: 85,
          top: 12,
          bottom: 44,
          width: 70,
          height: 32,
        },
      ],
      pageErrors: [],
    });

    const overlaps = issues.filter(
      (issue) => issue.type === 'overlapping-elements',
    );
    expect(overlaps).toHaveLength(1);
    expect(overlaps[0]?.message).toContain('div#tour-case-selector');
    expect(overlaps[0]?.message).toContain('button#btn-chart-info');
  });

  it('does not flag overlapping-elements for parent-child controls or edge-touching elements', () => {
    const issues = analyzeLayoutSnapshot({
      innerWidth: 375,
      innerHeight: 812,
      documentScrollWidth: 375,
      rootWidth: 375,
      rootHeight: 812,
      chartLoaded: true,
      interactiveElements: [
        {
          id: 'el-0',
          ancestorIds: [],
          selector: 'div#tour-case-selector',
          text: 'Case 1/2',
          left: 12,
          right: 180,
          top: 12,
          bottom: 44,
          width: 168,
          height: 32,
        },
        {
          id: 'el-1',
          ancestorIds: ['el-0'],
          selector: 'button.prev-case',
          text: '',
          left: 16,
          right: 40,
          top: 16,
          bottom: 40,
          width: 24,
          height: 24,
        },
        {
          id: 'el-2',
          ancestorIds: [],
          selector: 'button#btn-chart-info',
          text: 'Info',
          left: 180,
          right: 240,
          top: 12,
          bottom: 44,
          width: 60,
          height: 32,
        },
      ],
      pageErrors: [],
    });

    expect(
      issues.filter((issue) => issue.type === 'overlapping-elements'),
    ).toEqual([]);
  });

  it('flags chart-not-loaded when chartLoaded is false', () => {
    const issues = analyzeLayoutSnapshot({
      innerWidth: 375,
      innerHeight: 812,
      documentScrollWidth: 375,
      rootWidth: 375,
      rootHeight: 812,
      chartLoaded: false,
      interactiveElements: [],
      pageErrors: [],
    });

    expect(issues.some((issue) => issue.type === 'chart-not-loaded')).toBe(
      true,
    );
  });

  it('flags page-error when runtime errors are present', () => {
    const issues = analyzeLayoutSnapshot({
      innerWidth: 1440,
      innerHeight: 900,
      documentScrollWidth: 1440,
      rootWidth: 1440,
      rootHeight: 900,
      interactiveElements: [],
      pageErrors: ['Uncaught ReferenceError: foo is not defined'],
    });

    expect(issues).toHaveLength(1);
    expect(issues[0]?.type).toBe('page-error');
    expect(issues[0]?.message).toContain('Uncaught ReferenceError');
  });

  it('formats PASS/FAIL report without mentioning screenshots', () => {
    const report = formatAuditReport([
      {
        viewport: { name: 'mobile', width: 375, height: 812 },
        issues: [
          {
            type: 'horizontal-overflow',
            message: 'Document scrollWidth 420px exceeds viewport 375px',
          },
        ],
      },
      {
        viewport: { name: 'desktop', width: 1440, height: 900 },
        issues: [],
      },
    ]);

    expect(report).toContain('[FAIL] mobile (375x812)');
    expect(report).toContain(
      'Document scrollWidth 420px exceeds viewport 375px',
    );
    expect(report).toContain('[PASS] desktop (1440x900)');
    expect(report.toLowerCase()).not.toContain('screenshot');
    expect(report.toLowerCase()).not.toContain('.png');
  });

  it('parses --url and --viewports CLI flags', () => {
    const parsed = parseCliArgs([
      '--url',
      'http://127.0.0.1:4173/',
      '--viewports',
      'mobile:375x812,laptop:1280x720',
    ]);

    expect(parsed.url).toBe('http://127.0.0.1:4173/');
    expect(parsed.viewports).toEqual([
      { name: 'mobile', width: 375, height: 812 },
      { name: 'laptop', width: 1280, height: 720 },
    ]);
  });

  it('wires playwright-core and verify:responsive into package.json', () => {
    const pkg = JSON.parse(
      fs.readFileSync(path.join(root, 'package.json'), 'utf8'),
    ) as {
      devDependencies?: Record<string, string>;
      scripts?: Record<string, string>;
    };

    expect(pkg.devDependencies?.['playwright-core']).toBeDefined();
    expect(pkg.scripts?.['verify:responsive']).toBe(
      'node verify-script/responsive/check-responsive.mjs',
    );
    expect(pkg.scripts?.verify).toContain('pnpm run verify:responsive');
  });

  it('flags clipped-element when an opened popover overflows left or right edge', () => {
    const issues = analyzeLayoutSnapshot({
      innerWidth: 393,
      innerHeight: 852,
      documentScrollWidth: 393,
      rootWidth: 393,
      rootHeight: 852,
      interactiveElements: [],
      popoverElements: [
        {
          selector: 'div[data-responsive-popover="elements"]',
          text: 'Elements',
          left: -82,
          right: 278,
          top: 48,
          bottom: 420,
          width: 360,
          height: 372,
        },
      ],
      pageErrors: [],
    });

    expect(issues.some((issue) => issue.type === 'clipped-element')).toBe(true);
    expect(issues[0]?.message).toContain('left=-82px');
  });

  it('uses progressive single-row toolbar and viewport-safe popover anchoring', () => {
    const appSource = fs.readFileSync(
      path.join(root, 'src', 'App.tsx'),
      'utf8',
    );
    const infoSource = fs.readFileSync(
      path.join(root, 'src', 'components', 'Controls', 'InfoPopover.tsx'),
      'utf8',
    );
    const popoverSource = fs.readFileSync(
      path.join(root, 'src', 'components', 'Controls', 'LineItemsPopover.tsx'),
      'utf8',
    );

    expect(appSource).toContain('btn-mobile-toolbar-menu');
    expect(appSource).toContain('MoreHorizontal');
    expect(appSource).toContain('hidden sm:inline-flex');
    expect(appSource).toContain('hidden md:inline-flex');
    expect(appSource).toContain('hidden lg:inline-flex');
    expect(appSource).toContain('lg:hidden');
    expect(appSource).toContain('data-responsive-popover="overflow-menu"');
    expect(appSource).toContain('data-mobile-menu-action="elements"');
    expect(appSource).toContain('data-mobile-menu-action="info"');
    expect(infoSource).toContain('data-responsive-popover="info"');
    expect(infoSource).toContain('fixed top-12 right-3');
    expect(popoverSource).toContain('data-responsive-popover="elements"');
    expect(popoverSource).toContain('fixed top-12 right-3');
  });

  it('flags missing-target-ui when a clicked trigger fails to show its target UI in viewport', () => {
    const issues = analyzeLayoutSnapshot({
      innerWidth: 393,
      innerHeight: 852,
      documentScrollWidth: 393,
      rootWidth: 393,
      rootHeight: 852,
      interactiveElements: [],
      expectedVisibleTargets: [
        {
          label: 'Replay bar',
          selector: '#tour-replay-bar',
          visible: false,
        },
      ],
      pageErrors: [],
    });

    expect(issues.some((issue) => issue.type === 'missing-target-ui')).toBe(
      true,
    );
    expect(issues[0]?.message).toContain('Replay bar');
  });

  it('clamps ReplayBar position to viewport and exposes replay menu action on mobile', () => {
    const replayBarSource = fs.readFileSync(
      path.join(root, 'src', 'components', 'Controls', 'ReplayBar.tsx'),
      'utf8',
    );
    const appSource = fs.readFileSync(
      path.join(root, 'src', 'App.tsx'),
      'utf8',
    );

    expect(replayBarSource).toContain('clampReplayBarPosition');
    expect(replayBarSource).toContain('data-responsive-popover="replay-bar"');
    expect(appSource).toContain('data-mobile-menu-action="replay"');
  });
});
