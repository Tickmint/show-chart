export const DEFAULT_VIEWPORTS = [
  { name: 'mobile', width: 375, height: 812 },
  { name: 'tablet', width: 768, height: 1024 },
  { name: 'desktop', width: 1440, height: 900 },
];

function formatElementLabel(element) {
  return element.text
    ? `${element.selector} ("${element.text}")`
    : element.selector;
}

function isNestedPair(a, b) {
  if (a.id && Array.isArray(b.ancestorIds) && b.ancestorIds.includes(a.id)) {
    return true;
  }
  if (b.id && Array.isArray(a.ancestorIds) && a.ancestorIds.includes(b.id)) {
    return true;
  }
  return false;
}

export function analyzeLayoutSnapshot(snapshot, options = {}) {
  const tolerancePx = options.tolerancePx ?? 1;
  const issues = [];

  if (snapshot.chartLoaded === false) {
    issues.push({
      type: 'chart-not-loaded',
      message: 'Chart view did not finish loading (missing chart controls)',
    });
  }

  if (snapshot.documentScrollWidth > snapshot.innerWidth + tolerancePx) {
    const overflowPx = Math.round(
      snapshot.documentScrollWidth - snapshot.innerWidth,
    );
    issues.push({
      type: 'horizontal-overflow',
      message: `Document scrollWidth ${Math.round(snapshot.documentScrollWidth)}px exceeds viewport ${snapshot.innerWidth}px (+${overflowPx}px)`,
    });
  }

  if (snapshot.rootWidth <= 0 || snapshot.rootHeight <= 0) {
    issues.push({
      type: 'root-collapsed',
      message: `#root dimensions collapsed (${snapshot.rootWidth}x${snapshot.rootHeight})`,
    });
  }

  const elements = snapshot.interactiveElements ?? [];

  for (const element of elements) {
    const clippedLeft = element.left < -tolerancePx;
    const clippedRight = element.right > snapshot.innerWidth + tolerancePx;
    if (clippedLeft || clippedRight) {
      const label = formatElementLabel(element);
      const details = [];
      if (clippedLeft) {
        details.push(`left=${Math.round(element.left)}px`);
      }
      if (clippedRight) {
        details.push(
          `right=${Math.round(element.right)}px > ${snapshot.innerWidth}px`,
        );
      }
      issues.push({
        type: 'clipped-element',
        message: `Element ${label} extends outside viewport (${details.join(', ')})`,
      });
    }
  }

  for (const popover of snapshot.popoverElements ?? []) {
    const clippedLeft = popover.left < -tolerancePx;
    const clippedRight = popover.right > snapshot.innerWidth + tolerancePx;
    const clippedTop = popover.top < -tolerancePx;
    const clippedBottom = popover.bottom > snapshot.innerHeight + tolerancePx;
    if (clippedLeft || clippedRight || clippedTop || clippedBottom) {
      const label = formatElementLabel(popover);
      const details = [];
      if (clippedLeft) {
        details.push(`left=${Math.round(popover.left)}px`);
      }
      if (clippedRight) {
        details.push(
          `right=${Math.round(popover.right)}px > ${snapshot.innerWidth}px`,
        );
      }
      if (clippedTop) {
        details.push(`top=${Math.round(popover.top)}px`);
      }
      if (clippedBottom) {
        details.push(
          `bottom=${Math.round(popover.bottom)}px > ${snapshot.innerHeight}px`,
        );
      }
      issues.push({
        type: 'clipped-element',
        message: `Popover ${label} extends outside viewport (${details.join(', ')})`,
      });
    }
  }

  for (let i = 0; i < elements.length; i += 1) {
    const a = elements[i];
    if (!a) continue;
    for (let j = i + 1; j < elements.length; j += 1) {
      const b = elements[j];
      if (!b || isNestedPair(a, b)) continue;
      if (Boolean(a.inPopover) !== Boolean(b.inPopover)) continue;
      const overlapX = Math.min(a.right, b.right) - Math.max(a.left, b.left);
      const overlapY = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      if (overlapX > tolerancePx && overlapY > tolerancePx) {
        issues.push({
          type: 'overlapping-elements',
          message: `Elements ${formatElementLabel(a)} and ${formatElementLabel(b)} overlap by ${Math.round(overlapX)}x${Math.round(overlapY)}px`,
        });
      }
    }
  }

  for (const errorMessage of snapshot.pageErrors ?? []) {
    issues.push({
      type: 'page-error',
      message: `Runtime page error: ${errorMessage}`,
    });
  }

  for (const target of snapshot.expectedVisibleTargets ?? []) {
    if (!target.visible) {
      issues.push({
        type: 'missing-target-ui',
        message: `${target.label} (${target.selector}) did not appear visible in viewport after clicking trigger`,
      });
    }
  }

  return issues;
}

export function formatAuditReport(results) {
  const lines = [];
  for (const result of results) {
    const { viewport, issues } = result;
    const header = `${viewport.name} (${viewport.width}x${viewport.height})`;
    if (issues.length === 0) {
      lines.push(`[PASS] ${header}`);
    } else {
      lines.push(`[FAIL] ${header}`);
      for (const issue of issues) {
        lines.push(`  - [${issue.type}] ${issue.message}`);
      }
    }
  }
  return lines.join('\n');
}

export function parseCliArgs(argv) {
  let url = null;
  let viewports = DEFAULT_VIEWPORTS;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--url' && i + 1 < argv.length) {
      url = argv[i + 1] ?? null;
      i += 1;
    } else if (arg === '--viewports' && i + 1 < argv.length) {
      const raw = argv[i + 1] ?? '';
      const parsed = raw
        .split(',')
        .map((token) => token.trim())
        .filter(Boolean)
        .map((token) => {
          const match = /^([^:]+):(\d+)x(\d+)$/i.exec(token);
          if (!match) {
            throw new Error(
              `Invalid viewport spec "${token}". Expected format name:WxH`,
            );
          }
          return {
            name: match[1],
            width: Number.parseInt(match[2], 10),
            height: Number.parseInt(match[3], 10),
          };
        });
      if (parsed.length > 0) {
        viewports = parsed;
      }
      i += 1;
    }
  }

  return { url, viewports };
}
