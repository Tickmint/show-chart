import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { chromium } from 'playwright-core';
import { preview } from 'vite';
import {
  analyzeLayoutSnapshot,
  formatAuditReport,
  parseCliArgs,
} from './responsive-audit.mjs';

const AUDIT_CASE_ID = '11111111-1111-4111-8111-111111111111';

function loadFixtureBuffers(rootDir) {
  const eurPath = path.join(
    rootDir,
    'tests',
    'fixtures',
    'EUR_USD_test_data.json.gz',
  );
  const gbpPath = path.join(
    rootDir,
    'tests',
    'fixtures',
    'GBP_USD_test_data.json.gz',
  );
  if (!fs.existsSync(eurPath) || !fs.existsSync(gbpPath)) {
    throw new Error(
      'Missing chart test fixtures. Run "pnpm run prepare:test-data" first.',
    );
  }
  return {
    eurBuffer: fs.readFileSync(eurPath),
    gbpBuffer: fs.readFileSync(gbpPath),
  };
}

async function launchSystemBrowser() {
  const channels = ['chrome', 'msedge'];
  let lastError = null;
  for (const channel of channels) {
    try {
      return await chromium.launch({ headless: true, channel });
    } catch (error) {
      lastError = error;
    }
  }
  const detail =
    lastError instanceof Error ? lastError.message : String(lastError);
  throw new Error(
    `Could not launch system Chrome or Edge via playwright-core: ${detail}`,
  );
}

async function startPreviewServer(rootDir) {
  const distIndex = path.join(rootDir, 'dist', 'index.html');
  if (!fs.existsSync(distIndex)) {
    throw new Error(
      'dist/index.html not found. Run "pnpm run build" before "pnpm run verify:responsive".',
    );
  }

  const server = await preview({
    root: rootDir,
    configFile: false,
    preview: {
      host: '127.0.0.1',
      port: 0,
      open: false,
    },
    logLevel: 'silent',
  });

  const address = server.httpServer?.address();
  if (!address || typeof address === 'string') {
    throw new Error('Failed to resolve preview server port.');
  }

  return {
    url: `http://127.0.0.1:${address.port}/`,
    close: () =>
      new Promise((resolve) => {
        if (!server.httpServer) {
          resolve();
          return;
        }
        server.httpServer.close(() => resolve());
      }),
  };
}

async function setupAuditPageMocks(page, fixtures) {
  await page.addInitScript(() => {
    try {
      window.localStorage.setItem(
        'forex_chart_onboarding_tour',
        JSON.stringify({
          seenSteps: [
            'chart',
            'case-selector',
            'timeframe-selector',
            'replay-bar',
            'info',
            'elements',
            'news',
          ],
          dontRemindAgain: true,
        }),
      );
    } catch {}
  });

  await page.route('**/api/cloudflare/d1/query', async (route) => {
    let sql = '';
    try {
      const body = route.request().postDataJSON();
      sql = typeof body?.sql === 'string' ? body.sql : '';
    } catch {
      sql = '';
    }

    if (/FROM\s+cases\b/i.test(sql)) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          result: [
            {
              results: [
                {
                  id: AUDIT_CASE_ID,
                  name: 'EURUSD Responsive Audit Case',
                },
              ],
            },
          ],
        }),
      });
      return;
    }

    if (/FROM\s+case_items\b/i.test(sql)) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          result: [
            {
              results: [
                {
                  id: 'item-eurusd',
                  case_id: AUDIT_CASE_ID,
                  group_id: null,
                  title: 'EURUSD Asian Session High Reversal',
                  r2_key: 'cases-data/EUR_USD_test_data.json.gz',
                  group_name: null,
                },
                {
                  id: 'item-gbpusd',
                  case_id: AUDIT_CASE_ID,
                  group_id: null,
                  title: 'GBPUSD London Breakout Setup',
                  r2_key: 'cases-data/GBP_USD_test_data.json.gz',
                  group_name: null,
                },
              ],
            },
          ],
        }),
      });
      return;
    }

    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        success: true,
        result: [{ results: [] }],
      }),
    });
  });

  await page.route('**/api/cloudflare/r2/objects/**', async (route) => {
    const reqUrl = route.request().url();
    const payload = reqUrl.includes('GBP_USD')
      ? fixtures.gbpBuffer
      : fixtures.eurBuffer;
    await route.fulfill({
      status: 200,
      contentType: 'application/gzip',
      body: payload,
    });
  });
}

async function collectViewportSnapshot(page, viewport, expectChartLoaded) {
  const pageErrors = [];
  const onPageError = (err) => {
    pageErrors.push(err instanceof Error ? err.message : String(err));
  };
  page.on('pageerror', onPageError);

  try {
    await page.setViewportSize({
      width: viewport.width,
      height: viewport.height,
    });
    await page.waitForFunction(
      () => {
        const root = document.getElementById('root');
        return Boolean(root && root.childElementCount > 0);
      },
      { timeout: 10000 },
    );

    let chartLoaded = true;
    if (expectChartLoaded) {
      try {
        await page.waitForSelector(
          '#btn-chart-info, #btn-mobile-toolbar-menu',
          {
            state: 'visible',
            timeout: 10000,
          },
        );
      } catch {
        chartLoaded = false;
      }
    }

    await page.evaluate(
      () =>
        new Promise((resolve) => {
          requestAnimationFrame(() => {
            requestAnimationFrame(() => setTimeout(resolve, 150));
          });
        }),
    );

    const domSnapshot = await page.evaluate(() => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const rootEl = document.getElementById('root');
      const rootRect = rootEl ? rootEl.getBoundingClientRect() : null;
      const docScrollWidth = Math.max(
        document.documentElement.scrollWidth,
        document.body ? document.body.scrollWidth : 0,
      );

      const isHiddenOrScrollable = (el, rect) => {
        if (rect.width <= 0 || rect.height <= 0) return true;
        let current = el;
        while (current && current instanceof HTMLElement) {
          if (current.getAttribute('aria-hidden') === 'true') return true;
          const style = window.getComputedStyle(current);
          if (
            style.display === 'none' ||
            style.visibility === 'hidden' ||
            Number.parseFloat(style.opacity) === 0
          ) {
            return true;
          }
          if (current !== el) {
            const overflowX = style.overflowX;
            const overflowY = style.overflowY;
            if (
              (overflowX === 'auto' || overflowX === 'scroll') &&
              current.scrollWidth > current.clientWidth + 1
            ) {
              return true;
            }
            if (overflowY === 'auto' || overflowY === 'scroll') {
              const parentRect = current.getBoundingClientRect();
              if (
                rect.bottom <= parentRect.top + 1 ||
                rect.top >= parentRect.bottom - 1
              ) {
                return true;
              }
            }
          }
          current = current.parentElement;
        }
        return false;
      };

      const buildSelector = (el) => {
        const tag = el.tagName.toLowerCase();
        if (el.id) return `${tag}#${el.id}`;
        const classList =
          typeof el.className === 'string'
            ? el.className
                .trim()
                .split(/\s+/)
                .filter(Boolean)
                .slice(0, 2)
                .join('.')
            : '';
        return classList ? `${tag}.${classList}` : tag;
      };

      const candidates = Array.from(
        document.querySelectorAll(
          'button, a[href], input, select, textarea, [role="button"], #tour-case-selector, #tour-timeframe-selector',
        ),
      ).filter((node) => node instanceof HTMLElement);

      const visibleEntries = [];
      for (const node of candidates) {
        const rect = node.getBoundingClientRect();
        if (isHiddenOrScrollable(node, rect)) continue;
        visibleEntries.push({
          id: `el-${visibleEntries.length}`,
          node,
          rect,
        });
      }

      const interactiveElements = visibleEntries.map((entry) => {
        const ancestorIds = [];
        for (const other of visibleEntries) {
          if (other.id !== entry.id && other.node.contains(entry.node)) {
            ancestorIds.push(other.id);
          }
        }
        const rawText = (
          entry.node.innerText ||
          entry.node.getAttribute('aria-label') ||
          entry.node.getAttribute('title') ||
          ''
        )
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 40);

        return {
          id: entry.id,
          ancestorIds,
          inPopover: Boolean(entry.node.closest('[data-responsive-popover]')),
          selector: buildSelector(entry.node),
          text: rawText,
          left: entry.rect.left,
          right: entry.rect.right,
          top: entry.rect.top,
          bottom: entry.rect.bottom,
          width: entry.rect.width,
          height: entry.rect.height,
        };
      });

      const popoverElements = Array.from(
        document.querySelectorAll('[data-responsive-popover]'),
      )
        .filter((node) => node instanceof HTMLElement)
        .map((node) => {
          const rect = node.getBoundingClientRect();
          const kind = node.getAttribute('data-responsive-popover') || '';
          return {
            selector: kind
              ? `div[data-responsive-popover="${kind}"]`
              : buildSelector(node),
            text: kind,
            left: rect.left,
            right: rect.right,
            top: rect.top,
            bottom: rect.bottom,
            width: rect.width,
            height: rect.height,
          };
        })
        .filter((item) => item.width > 0 && item.height > 0);

      return {
        innerWidth: vw,
        innerHeight: vh,
        documentScrollWidth: docScrollWidth,
        rootWidth: rootRect ? rootRect.width : 0,
        rootHeight: rootRect ? rootRect.height : 0,
        interactiveElements,
        popoverElements,
      };
    });

    return {
      ...domSnapshot,
      chartLoaded,
      pageErrors,
    };
  } finally {
    page.off('pageerror', onPageError);
  }
}

async function waitForUiSettled(page) {
  await page.evaluate(
    () =>
      new Promise((resolve) => {
        requestAnimationFrame(() => {
          requestAnimationFrame(() => setTimeout(resolve, 120));
        });
      }),
  );
}

async function dismissOpenPopovers(page, viewport) {
  const x = 10;
  const y = Math.min(400, Math.max(120, viewport.height - 20));
  await page.mouse.move(x, y);
  await page.mouse.click(x, y);
  await waitForUiSettled(page);
}

async function collectInteractivePopoverIssues(page, viewport) {
  const extraIssues = [];

  const isTargetVisibleInViewport = async (selector) => {
    return await page.evaluate((sel) => {
      const el = document.querySelector(sel);
      if (!el || !(el instanceof HTMLElement)) return false;
      const style = window.getComputedStyle(el);
      if (
        style.display === 'none' ||
        style.visibility === 'hidden' ||
        Number.parseFloat(style.opacity) === 0
      ) {
        return false;
      }
      const rect = el.getBoundingClientRect();
      return (
        rect.width > 0 &&
        rect.height > 0 &&
        rect.right > 0 &&
        rect.left < window.innerWidth &&
        rect.bottom > 0 &&
        rect.top < window.innerHeight
      );
    }, selector);
  };

  const auditCurrentPopoverState = async (label, expectedSelector) => {
    if (expectedSelector) {
      await page
        .waitForSelector(expectedSelector, { state: 'visible', timeout: 1500 })
        .catch(() => {});
    }
    await waitForUiSettled(page);
    const snap = await collectViewportSnapshot(page, viewport, false);
    if (expectedSelector) {
      const visible = await isTargetVisibleInViewport(expectedSelector);
      snap.expectedVisibleTargets = [
        { label, selector: expectedSelector, visible },
      ];
    }
    for (const issue of analyzeLayoutSnapshot(snap)) {
      extraIssues.push({
        type: issue.type,
        message: `[${label}] ${issue.message}`,
      });
    }
  };

  const elementsBtn = page.locator('#btn-show-hide-item');
  if (await elementsBtn.isVisible()) {
    await elementsBtn.hover();
    await page
      .waitForSelector('[data-responsive-popover="elements"]', {
        state: 'visible',
        timeout: 1500,
      })
      .catch(() => {});
    if (
      !(await isTargetVisibleInViewport('[data-responsive-popover="elements"]'))
    ) {
      await elementsBtn.click();
    }
    await auditCurrentPopoverState(
      'Elements popover',
      '[data-responsive-popover="elements"]',
    );
    await dismissOpenPopovers(page, viewport);
  }

  const infoBtn = page.locator('#btn-chart-info');
  if (await infoBtn.isVisible()) {
    await infoBtn.hover();
    await page
      .waitForSelector('[data-responsive-popover="info"]', {
        state: 'visible',
        timeout: 1500,
      })
      .catch(() => {});
    if (
      !(await isTargetVisibleInViewport('[data-responsive-popover="info"]'))
    ) {
      await infoBtn.click();
    }
    await auditCurrentPopoverState(
      'Info popover',
      '[data-responsive-popover="info"]',
    );
    await dismissOpenPopovers(page, viewport);
  }

  const replayBtn = page.locator('#btn-replay-toggle');
  if (await replayBtn.isVisible()) {
    await replayBtn.click();
    await auditCurrentPopoverState('Replay bar', '#tour-replay-bar');
    const closeReplayBtn = page.locator('button[aria-label="Hide replay bar"]');
    if (await closeReplayBtn.isVisible()) {
      await closeReplayBtn.click();
      await waitForUiSettled(page);
    }
  }

  const overflowBtn = page.locator('#btn-mobile-toolbar-menu');
  if (await overflowBtn.isVisible()) {
    await overflowBtn.click();
    await auditCurrentPopoverState(
      'Overflow menu',
      '[data-responsive-popover="overflow-menu"]',
    );

    const menuElementsBtn = page.locator(
      '[data-mobile-menu-action="elements"]',
    );
    if (await menuElementsBtn.isVisible()) {
      await menuElementsBtn.click();
      await auditCurrentPopoverState(
        'Elements popover',
        '[data-responsive-popover="elements"]',
      );
      await dismissOpenPopovers(page, viewport);
    }

    if (await overflowBtn.isVisible()) {
      await overflowBtn.click();
      await waitForUiSettled(page);
      const menuInfoBtn = page.locator('[data-mobile-menu-action="info"]');
      if (await menuInfoBtn.isVisible()) {
        await menuInfoBtn.click();
        await auditCurrentPopoverState(
          'Info popover',
          '[data-responsive-popover="info"]',
        );
        await dismissOpenPopovers(page, viewport);
      } else {
        await dismissOpenPopovers(page, viewport);
      }
    }

    if (await overflowBtn.isVisible()) {
      await overflowBtn.click();
      await waitForUiSettled(page);
      const menuReplayBtn = page.locator('[data-mobile-menu-action="replay"]');
      if (await menuReplayBtn.isVisible()) {
        await menuReplayBtn.click();
        await auditCurrentPopoverState('Replay bar', '#tour-replay-bar');
        const closeReplayBtn = page.locator(
          'button[aria-label="Hide replay bar"]',
        );
        if (await closeReplayBtn.isVisible()) {
          await closeReplayBtn.click();
          await waitForUiSettled(page);
        }
      } else {
        await dismissOpenPopovers(page, viewport);
      }
    }
  }

  return extraIssues;
}

async function main() {
  const { url: cliUrl, viewports } = parseCliArgs(process.argv.slice(2));
  const rootDir = process.cwd();

  let previewHandle = null;
  let browser = null;

  try {
    let targetUrl = cliUrl;
    let fixtures = null;
    const expectChartLoaded = !cliUrl;

    if (!targetUrl) {
      fixtures = loadFixtureBuffers(rootDir);
      previewHandle = await startPreviewServer(rootDir);
      targetUrl = `${previewHandle.url}case/${AUDIT_CASE_ID}`;
    }

    browser = await launchSystemBrowser();
    const results = [];

    for (const viewport of viewports) {
      const page = await browser.newPage({
        viewport: { width: viewport.width, height: viewport.height },
      });
      try {
        if (fixtures) {
          await setupAuditPageMocks(page, fixtures);
        }
        await page.goto(targetUrl, {
          waitUntil: 'domcontentloaded',
          timeout: 15000,
        });
        const snapshot = await collectViewportSnapshot(
          page,
          viewport,
          expectChartLoaded,
        );
        const issues = analyzeLayoutSnapshot(snapshot);
        if (expectChartLoaded && snapshot.chartLoaded) {
          const popoverIssues = await collectInteractivePopoverIssues(
            page,
            viewport,
          );
          issues.push(...popoverIssues);
        }
        results.push({ viewport, issues });
      } finally {
        await page.close();
      }
    }

    console.log('\nResponsive Layout Audit:');
    console.log(formatAuditReport(results));
    console.log('');

    const hasFailures = results.some((r) => r.issues.length > 0);
    if (hasFailures) {
      process.exitCode = 1;
    }
  } finally {
    if (browser) {
      await browser.close();
    }
    if (previewHandle) {
      await previewHandle.close();
    }
  }
}

main().catch((error) => {
  console.error(
    `[responsive-audit] ${error instanceof Error ? error.message : String(error)}`,
  );
  process.exitCode = 1;
});
