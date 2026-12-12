import {
  useEffect,
  useRef,
  useCallback,
  memo,
  forwardRef,
  useImperativeHandle,
  useState,
} from 'react';
import { RotateCcw, Newspaper } from 'lucide-react';
import {
  createChart,
  type IChartApi,
  type ISeriesApi,
  ColorType,
  type Time,
} from 'lightweight-charts';
import {
  type Candle,
  type Drawing,
  isLineDrawing,
  isPoiDrawing,
  isPiboDrawing,
  isPositionDrawing,
} from '../../types/chart.js';
import { type ThemeMode } from '../../types/theme.js';
import {
  renderLine,
  renderZone,
  renderPoi,
  renderPibo,
  renderPosition,
  renderCandleNews,
  renderCandleLabels,
  extractHorizontalSegments,
  type NewsAnchor,
  type PoiTextContext,
} from '../../utils/canvasDrawing.js';
import { canInheritTimeframe } from '../../utils/timeframeService.js';
import { hideDuplicateDrawings } from '../../utils/drawingOverlapService.js';
import {
  MIN_BAR_SPACING,
  MAX_BAR_SPACING,
  DEFAULT_BAR_SPACING,
  DEFAULT_RIGHT_OFFSET,
  DEFAULT_SCALE_MARGINS,
  computeDefaultViewport,
  computeReplayFollowRange,
  EMPTY_SERIES_STATE,
  planCandleSeriesUpdate,
  type SeriesState,
} from '../../utils/chartViewportService.js';
import {
  THEME_PALETTES,
  getThemeChartOptions,
} from '../../utils/themeService.js';
import {
  formatDateTime,
  formatChartPrice,
  detectPricePrecision,
} from '../../utils/chartInfoService.js';

export interface ForexChartRef {
  resetView: () => void;
}

interface ForexChartProps {
  candles: Candle[];
  drawings: Drawing[];
  currentTimeframe: string;
  timeframeUnits?: Record<string, number>;
  isDrawingsVisible: boolean;
  scopeFilter: { common: boolean; timeframe: boolean };
  elementVisibility: { [id: string]: boolean };
  hoveredDrawingId: string | null;
  hoveredElementId: string | null;
  onHoverDrawing: (id: string | null) => void;
  theme?: ThemeMode;
  onPriceScaleWidthChange?: (width: number) => void;
  isNewsVisible?: boolean;
  viewportResetKey?: string;
  isReplayPlaying?: boolean;
}

const ForexChartComponent = forwardRef<ForexChartRef, ForexChartProps>(
  (
    {
      candles,
      drawings,
      currentTimeframe,
      timeframeUnits,
      isDrawingsVisible,
      scopeFilter,
      elementVisibility,
      hoveredDrawingId,
      hoveredElementId,
      onHoverDrawing,
      theme = 'dark',
      onPriceScaleWidthChange,
      isNewsVisible = true,
      viewportResetKey,
      isReplayPlaying = false,
    },
    ref,
  ) => {
    const wrapperRef = useRef<HTMLDivElement>(null);
    const containerRef = useRef<HTMLDivElement>(null);
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const chartRef = useRef<IChartApi | null>(null);
    const candlestickSeriesRef = useRef<ISeriesApi<'Candlestick'> | null>(null);
    const animationFrameRef = useRef<number | null>(null);
    const isDraggingRef = useRef<boolean>(false);
    const [contextMenu, setContextMenu] = useState<{
      x: number;
      y: number;
    } | null>(null);
    const contextMenuRef = useRef<HTMLDivElement>(null);
    const [isChartModified, setIsChartModified] = useState<boolean>(false);
    const isChartModifiedRef = useRef<boolean>(false);
    const [hoveredNews, setHoveredNews] = useState<NewsAnchor | null>(null);
    const hoveredNewsRef = useRef<NewsAnchor | null>(null);
    const newsAnchorsRef = useRef<NewsAnchor[]>([]);

    const markChartModified = useCallback(() => {
      if (!isChartModifiedRef.current) {
        isChartModifiedRef.current = true;
        setIsChartModified(true);
      }
    }, []);

    const resetChartModified = useCallback(() => {
      isChartModifiedRef.current = false;
      setIsChartModified(false);
    }, []);

    const lastPriceScaleWidthRef = useRef<number>(0);
    const newsStripRef = useRef<HTMLDivElement>(null);
    const lastNewsStripBoundsRef = useRef<{ right: number; bottom: number }>({
      right: -1,
      bottom: -1,
    });
    const lastViewportResetKeyRef = useRef<string | undefined>(undefined);
    const seriesStateRef = useRef<SeriesState>(EMPTY_SERIES_STATE);

    const latestPropsRef = useRef({
      candles,
      drawings,
      currentTimeframe,
      timeframeUnits,
      isDrawingsVisible,
      scopeFilter,
      elementVisibility,
      hoveredDrawingId,
      hoveredElementId,
      theme,
      onPriceScaleWidthChange,
      isNewsVisible,
      isReplayPlaying,
    });

    useEffect(() => {
      latestPropsRef.current = {
        candles,
        drawings,
        currentTimeframe,
        timeframeUnits,
        isDrawingsVisible,
        scopeFilter,
        elementVisibility,
        hoveredDrawingId,
        hoveredElementId,
        theme,
        onPriceScaleWidthChange,
        isNewsVisible,
        isReplayPlaying,
      };
    });

    const redrawCanvas = useCallback(() => {
      const canvas = canvasRef.current;
      const chart = chartRef.current;
      const series = candlestickSeriesRef.current;
      if (!canvas || !chart || !series) return;

      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const dpr = window.devicePixelRatio || 1;
      const width = canvas.width / dpr;
      const height = canvas.height / dpr;

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, width, height);

      const priceScaleWidth = chart.priceScale('right').width();
      if (
        priceScaleWidth > 0 &&
        priceScaleWidth !== lastPriceScaleWidthRef.current
      ) {
        lastPriceScaleWidthRef.current = priceScaleWidth;
        latestPropsRef.current.onPriceScaleWidthChange?.(priceScaleWidth);
      }
      const timeScaleHeight = chart.timeScale().height();
      const newsStripEl = newsStripRef.current;
      if (newsStripEl) {
        const nextRight = Math.max(0, priceScaleWidth) + 10;
        const nextBottom = Math.max(0, timeScaleHeight) + 10;
        if (
          lastNewsStripBoundsRef.current.right !== nextRight ||
          lastNewsStripBoundsRef.current.bottom !== nextBottom
        ) {
          lastNewsStripBoundsRef.current = {
            right: nextRight,
            bottom: nextBottom,
          };
          newsStripEl.style.right = `${nextRight}px`;
          newsStripEl.style.bottom = `${nextBottom}px`;
        }
      }
      const paneWidth = Math.max(0, width - priceScaleWidth);
      const paneHeight = Math.max(0, height - timeScaleHeight);

      ctx.beginPath();
      ctx.rect(0, 0, paneWidth, paneHeight);
      ctx.clip();

      const {
        candles: currentCandles,
        drawings: currentDrawings,
        currentTimeframe: currentTf,
        timeframeUnits: tfUnits,
        isDrawingsVisible: visibleMaster,
        scopeFilter: scopes,
        elementVisibility: elVis,
        hoveredDrawingId: hoveredId,
        hoveredElementId: hoveredEl,
        theme: currentTheme = 'dark',
      } = latestPropsRef.current;

      if (!visibleMaster || currentCandles.length === 0) {
        ctx.restore();
        return;
      }

      const timeScale = chart.timeScale();

      const shownDrawings = hideDuplicateDrawings(
        currentDrawings.filter((drawing) => {
          const elId = drawing.group || drawing.element || 'Elements';

          const isElementVisible =
            elVis[elId] !== undefined ? elVis[elId] : drawing.visible !== false;
          if (!isElementVisible) return false;

          const isCommon = !drawing.sourceTimeframe;
          if (isCommon && !scopes.common) return false;
          if (!isCommon && !scopes.timeframe) return false;

          if (isPiboDrawing(drawing)) {
            if (
              drawing.sourceTimeframe &&
              drawing.sourceTimeframe !== currentTf
            ) {
              return false;
            }
          } else if (
            drawing.sourceTimeframe &&
            !canInheritTimeframe(drawing.sourceTimeframe, currentTf, tfUnits)
          ) {
            return false;
          }

          return !(
            !isCommon &&
            drawing.type !== 'poi' &&
            drawing.type !== 'keyLevel' &&
            drawing.type !== 'pibo' &&
            drawing.type !== 'fibonacci' &&
            !isPositionDrawing(drawing) &&
            drawing.sourceTimeframe !== currentTf &&
            drawing.stretch === false
          );
        }),
      );

      const poiTextContext: PoiTextContext = {
        segments: extractHorizontalSegments(
          shownDrawings,
          currentCandles,
          timeScale,
          series,
          paneWidth,
          currentTf,
          tfUnits,
        ),
        occupied: [],
      };

      for (const drawing of shownDrawings) {
        const elId = drawing.group || drawing.element || 'Elements';

        const isHovered = hoveredEl === elId || hoveredId === drawing.id;

        try {
          if (isLineDrawing(drawing)) {
            renderLine(
              ctx,
              drawing,
              currentCandles,
              timeScale,
              series,
              isHovered,
              currentTf,
              tfUnits,
              currentTheme,
            );
          } else if (isPoiDrawing(drawing)) {
            renderPoi(
              ctx,
              drawing,
              currentCandles,
              timeScale,
              series,
              paneWidth,
              isHovered,
              currentTf,
              tfUnits,
              currentTheme,
              poiTextContext,
            );
          } else if (isPiboDrawing(drawing)) {
            renderPibo(
              ctx,
              drawing,
              currentCandles,
              timeScale,
              series,
              paneWidth,
              isHovered,
              currentTf,
              tfUnits,
              currentTheme,
            );
          } else if (isPositionDrawing(drawing)) {
            renderPosition(
              ctx,
              drawing,
              currentCandles,
              timeScale,
              series,
              paneWidth,
              isHovered,
              currentTf,
              tfUnits,
              currentTheme,
            );
          } else {
            renderZone(
              ctx,
              drawing,
              currentCandles,
              timeScale,
              series,
              isHovered,
              currentTf,
              tfUnits,
              currentTheme,
            );
          }
        } catch {}
      }

      try {
        renderCandleLabels(
          ctx,
          currentCandles,
          timeScale,
          series,
          paneWidth,
          paneHeight,
          true,
          currentTheme,
          currentDrawings,
          currentTf,
          tfUnits,
          elVis,
          hoveredEl,
        );
      } catch {}

      if (latestPropsRef.current.isNewsVisible !== false) {
        try {
          const anchors = renderCandleNews(
            ctx,
            currentCandles,
            timeScale,
            series,
            paneWidth,
            paneHeight,
            currentTheme,
            hoveredNewsRef.current?.candle.time,
          );
          newsAnchorsRef.current = anchors;
        } catch {
          newsAnchorsRef.current = [];
        }
      } else {
        newsAnchorsRef.current = [];
      }

      ctx.restore();
    }, []);

    const requestCanvasRedraw = useCallback(() => {
      if (animationFrameRef.current) {
        cancelAnimationFrame(animationFrameRef.current);
      }
      animationFrameRef.current = requestAnimationFrame(() => {
        redrawCanvas();
      });
    }, [redrawCanvas]);

    const applyDefaultView = useCallback((candleCount: number) => {
      const chart = chartRef.current;
      const container = containerRef.current;
      if (!chart || !container || candleCount === 0) return;

      const viewport = computeDefaultViewport(
        candleCount,
        container.clientWidth || 1200,
      );

      chart.timeScale().applyOptions({
        barSpacing: viewport.barSpacing,
        minBarSpacing: viewport.minBarSpacing,
      });
      chart
        .timeScale()
        .setVisibleLogicalRange({ from: viewport.from, to: viewport.to });
      chart.priceScale('right').applyOptions({ autoScale: true });
    }, []);

    const resetView = useCallback(() => {
      if (!chartRef.current) return;
      applyDefaultView(latestPropsRef.current.candles.length);
      resetChartModified();
      requestCanvasRedraw();
    }, [applyDefaultView, requestCanvasRedraw, resetChartModified]);

    const openContextMenu = useCallback((clientX: number, clientY: number) => {
      if (!isChartModifiedRef.current) {
        return;
      }
      const container = wrapperRef.current || containerRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      const rawX = clientX - rect.left;
      const rawY = clientY - rect.top;

      const menuWidth = 160;
      const menuHeight = 36;
      const x = Math.min(
        Math.max(8, rawX),
        Math.max(8, rect.width - menuWidth - 8),
      );
      const y = Math.min(
        Math.max(8, rawY),
        Math.max(8, rect.height - menuHeight - 8),
      );

      setContextMenu({ x, y });
    }, []);

    useImperativeHandle(
      ref,
      () => ({
        resetView,
      }),
      [resetView],
    );

    useEffect(() => {
      const container = containerRef.current;
      if (!container) return;

      const initialTheme = latestPropsRef.current.theme || 'dark';
      const themeOpts = getThemeChartOptions(initialTheme);
      const palette = THEME_PALETTES[initialTheme].chart;

      const chart = createChart(container, {
        width: container.clientWidth,
        height: container.clientHeight,
        ...themeOpts,
        layout: {
          ...themeOpts.layout,
          background: { type: ColorType.Solid, color: palette.background },
        },
        localization: {
          timeFormatter: (time: number) => {
            return formatDateTime(time, false);
          },
          priceFormatter: (price: number) => formatChartPrice(price),
        },
        timeScale: {
          ...themeOpts.timeScale,
          timeVisible: latestPropsRef.current.currentTimeframe !== 'D1',
          secondsVisible: false,
          rightOffset: DEFAULT_RIGHT_OFFSET,
          barSpacing: DEFAULT_BAR_SPACING,
          minBarSpacing: MIN_BAR_SPACING,
          tickMarkFormatter: (
            time: Time,
            tickMarkType: number,
            locale: string,
          ) => {
            const ts =
              typeof time === 'number'
                ? time
                : typeof time === 'string'
                  ? Date.parse(time) / 1000
                  : Number(time);
            if (isNaN(ts)) return null;
            const date = new Date(ts * 1000);
            switch (tickMarkType) {
              case 0:
                return date.getFullYear().toString();
              case 1:
                return date.toLocaleString(locale || 'en-US', {
                  month: 'short',
                });
              case 2:
                return date.getDate().toString();
              case 3:
                return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
              case 4:
                return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}:${String(date.getSeconds()).padStart(2, '0')}`;
              default:
                return null;
            }
          },
        },
        rightPriceScale: {
          ...themeOpts.rightPriceScale,
          scaleMargins: DEFAULT_SCALE_MARGINS,
        },
        kineticScroll: {
          touch: false,
          mouse: false,
        },
        handleScroll: {
          mouseWheel: false,
          pressedMouseMove: true,
          horzTouchDrag: true,
          vertTouchDrag: true,
        },
        handleScale: {
          axisPressedMouseMove: true,
          axisDoubleClickReset: true,
          mouseWheel: false,
          pinch: true,
        },
      });

      chartRef.current = chart;

      const candleSeries = chart.addCandlestickSeries({
        upColor: palette.upCandleColor,
        downColor: palette.downCandleColor,
        borderVisible: false,
        wickUpColor: palette.upCandleColor,
        wickDownColor: palette.downCandleColor,
        priceFormat: {
          type: 'custom',
          minMove: 0.00001,
          formatter: (price: number) => formatChartPrice(price),
        },
      });
      candlestickSeriesRef.current = candleSeries;

      chart.timeScale().subscribeVisibleTimeRangeChange(() => {
        requestCanvasRedraw();
      });
      chart.timeScale().subscribeVisibleLogicalRangeChange(() => {
        requestCanvasRedraw();
      });

      let pointerStartX = 0;
      let pointerStartY = 0;

      const handlePointerDown = (e: PointerEvent) => {
        if (e.button === 0) {
          pointerStartX = e.clientX;
          pointerStartY = e.clientY;
          isDraggingRef.current = true;
        }
      };

      const handlePointerMove = (e: PointerEvent) => {
        if (isDraggingRef.current) {
          const dx = Math.abs(e.clientX - pointerStartX);
          const dy = Math.abs(e.clientY - pointerStartY);
          if (dx > 3 || dy > 3) {
            markChartModified();
          }
          requestCanvasRedraw();
        } else if (container) {
          const rect = container.getBoundingClientRect();
          const px = e.clientX - rect.left;
          const py = e.clientY - rect.top;
          let matched: NewsAnchor | null = null;
          for (const a of newsAnchorsRef.current) {
            const dx = px - a.x;
            const dy = py - a.y;
            if (dx * dx + dy * dy <= (a.radius + 6) * (a.radius + 6)) {
              matched = a;
              break;
            }
          }
          if (matched) {
            if (hoveredNewsRef.current?.candle.time !== matched.candle.time) {
              hoveredNewsRef.current = matched;
              setHoveredNews(matched);
              requestCanvasRedraw();
            }
          } else if (hoveredNewsRef.current) {
            hoveredNewsRef.current = null;
            setHoveredNews(null);
            requestCanvasRedraw();
          }
        }
      };

      const handlePointerLeave = () => {
        if (hoveredNewsRef.current) {
          hoveredNewsRef.current = null;
          setHoveredNews(null);
          requestCanvasRedraw();
        }
      };

      const stopDragLoop = () => {
        isDraggingRef.current = false;
        redrawCanvas();
      };

      const handleWheel = (e: WheelEvent) => {
        e.preventDefault();
        const chartInstance = chartRef.current;
        if (!chartInstance) return;

        const timeScale = chartInstance.timeScale();
        const currentRange = timeScale.getVisibleLogicalRange();
        if (!currentRange) return;

        const delta = e.deltaY;
        if (delta === 0) return;

        const rect = container.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const logicalUnderCursor = timeScale.coordinateToLogical(x);

        const zoomSpeed = 0.0018;
        const scale = Math.exp(delta * zoomSpeed);

        const center =
          logicalUnderCursor !== null
            ? logicalUnderCursor
            : (currentRange.from + currentRange.to) / 2;

        const currentSpan = currentRange.to - currentRange.from;
        const newFrom = center - (center - currentRange.from) * scale;
        const newTo = center + (currentRange.to - center) * scale;
        const newSpan = newTo - newFrom;

        const minBarSpacing = MIN_BAR_SPACING;
        const maxBarSpacing = MAX_BAR_SPACING;
        const minSpan = Math.max(12, Math.floor(rect.width / maxBarSpacing));
        const maxSpan = Math.max(
          minSpan + 5,
          Math.floor(rect.width / minBarSpacing),
        );

        const clampedSpan = Math.min(Math.max(newSpan, minSpan), maxSpan);
        if (
          Math.abs(clampedSpan - currentSpan) < 0.01 &&
          ((scale > 1 && currentSpan >= maxSpan) ||
            (scale < 1 && currentSpan <= minSpan))
        ) {
          return;
        }

        const ratio = clampedSpan / currentSpan;
        const clampedFrom = center - (center - currentRange.from) * ratio;
        const clampedTo = center + (currentRange.to - center) * ratio;

        timeScale.setVisibleLogicalRange({ from: clampedFrom, to: clampedTo });
        markChartModified();
        requestCanvasRedraw();
      };

      container.addEventListener('pointerdown', handlePointerDown);
      container.addEventListener('pointerleave', handlePointerLeave);
      window.addEventListener('pointermove', handlePointerMove);
      window.addEventListener('pointerup', stopDragLoop);
      window.addEventListener('pointercancel', stopDragLoop);
      container.addEventListener('wheel', handleWheel, { passive: false });

      const resizeObserver = new ResizeObserver((entries) => {
        const entry = entries[0];
        if (!entry || !container) return;
        const { width, height } = entry.contentRect;
        if (width > 0 && height > 0) {
          chart.applyOptions({ width, height });

          const canvas = canvasRef.current;
          if (canvas) {
            const dpr = window.devicePixelRatio || 1;
            canvas.width = width * dpr;
            canvas.height = height * dpr;
            canvas.style.width = `${width}px`;
            canvas.style.height = `${height}px`;
          }

          requestCanvasRedraw();

          const pWidth = chart.priceScale('right').width();
          if (pWidth > 0 && pWidth !== lastPriceScaleWidthRef.current) {
            lastPriceScaleWidthRef.current = pWidth;
            latestPropsRef.current.onPriceScaleWidthChange?.(pWidth);
          }
        }
      });

      resizeObserver.observe(container);

      const handleDblClick = () => {
        resetView();
      };

      const handleContextMenu = (e: MouseEvent) => {
        e.preventDefault();
        e.stopPropagation();
        openContextMenu(e.clientX, e.clientY);
      };

      container.addEventListener('dblclick', handleDblClick);
      container.addEventListener('contextmenu', handleContextMenu, true);

      return () => {
        container.removeEventListener('pointerdown', handlePointerDown);
        container.removeEventListener('pointerleave', handlePointerLeave);
        window.removeEventListener('pointermove', handlePointerMove);
        window.removeEventListener('pointerup', stopDragLoop);
        window.removeEventListener('pointercancel', stopDragLoop);
        container.removeEventListener('wheel', handleWheel);
        container.removeEventListener('dblclick', handleDblClick);
        container.removeEventListener('contextmenu', handleContextMenu, true);
        resizeObserver.disconnect();
        chart.remove();
        chartRef.current = null;
      };
    }, [
      markChartModified,
      openContextMenu,
      redrawCanvas,
      requestCanvasRedraw,
      resetView,
    ]);

    useEffect(() => {
      if (!contextMenu) return;

      const handlePointerDown = (e: PointerEvent) => {
        if (
          contextMenuRef.current &&
          !contextMenuRef.current.contains(e.target as Node)
        ) {
          setContextMenu(null);
        }
      };

      const handleKeyDown = (e: KeyboardEvent) => {
        if (e.key === 'Escape') {
          setContextMenu(null);
        }
      };

      window.addEventListener('pointerdown', handlePointerDown);
      window.addEventListener('keydown', handleKeyDown);

      return () => {
        window.removeEventListener('pointerdown', handlePointerDown);
        window.removeEventListener('keydown', handleKeyDown);
      };
    }, [contextMenu]);

    useEffect(() => {
      if (!candlestickSeriesRef.current) return;

      const previous = seriesStateRef.current;
      const isSameViewport =
        viewportResetKey !== undefined &&
        lastViewportResetKeyRef.current === viewportResetKey &&
        previous.count > 0;
      const plan = planCandleSeriesUpdate(previous, candles, isSameViewport);
      if (plan.mode === 'none' || plan.mode === 'clear') {
        if (plan.mode === 'clear') {
          candlestickSeriesRef.current.setData([]);
          requestCanvasRedraw();
        }
        seriesStateRef.current = plan.next;
        return;
      }
      const prevRange = isSameViewport
        ? chartRef.current?.timeScale().getVisibleLogicalRange()
        : null;
      const prevCount = previous.count;

      if (!isSameViewport) {
        const precision = detectPricePrecision(candles);
        const minMove =
          precision === 0 ? 1 : Number((10 ** -precision).toFixed(precision));
        const priceFormatter = (price: number) =>
          formatChartPrice(price, precision);
        chartRef.current?.applyOptions({
          localization: { priceFormatter },
        });
        candlestickSeriesRef.current.applyOptions({
          priceFormat: {
            type: 'custom',
            minMove,
            formatter: priceFormatter,
          },
        });
      }

      if (plan.mode === 'incremental') {
        const startUpdateIdx = Math.max(0, prevCount - 1);
        for (let i = startUpdateIdx; i < candles.length; i++) {
          const c = candles[i]!;
          candlestickSeriesRef.current.update({
            time: c.time as Time,
            open: c.open,
            high: c.high,
            low: c.low,
            close: c.close,
          });
        }
      } else {
        const chartCandles = candles.map((c) => ({
          time: c.time as Time,
          open: c.open,
          high: c.high,
          low: c.low,
          close: c.close,
        }));
        candlestickSeriesRef.current.setData(chartCandles);
      }

      seriesStateRef.current = plan.next;

      if (!isSameViewport) {
        applyDefaultView(candles.length);
        resetChartModified();
      } else if (prevRange && chartRef.current) {
        const forceFollow =
          Boolean(latestPropsRef.current.isReplayPlaying) &&
          !isDraggingRef.current;
        const nextRange = computeReplayFollowRange(
          prevRange,
          prevCount,
          candles.length,
          forceFollow,
        );
        chartRef.current.timeScale().setVisibleLogicalRange(nextRange);
        if (forceFollow || !isChartModifiedRef.current) {
          chartRef.current
            .priceScale('right')
            .applyOptions({ autoScale: true });
        }
      }

      lastViewportResetKeyRef.current = viewportResetKey;
      requestCanvasRedraw();

      const pWidth = chartRef.current?.priceScale('right').width() ?? 0;
      if (pWidth > 0 && pWidth !== lastPriceScaleWidthRef.current) {
        lastPriceScaleWidthRef.current = pWidth;
        latestPropsRef.current.onPriceScaleWidthChange?.(pWidth);
      }
    }, [
      candles,
      viewportResetKey,
      applyDefaultView,
      requestCanvasRedraw,
      resetChartModified,
    ]);

    useEffect(() => {
      if (!isReplayPlaying) return;
      const chart = chartRef.current;
      const count = latestPropsRef.current.candles.length;
      if (!chart || count === 0) return;

      const currentRange = chart.timeScale().getVisibleLogicalRange();
      if (!currentRange) return;

      const nextRange = computeReplayFollowRange(
        currentRange,
        count,
        count,
        true,
      );
      chart.timeScale().setVisibleLogicalRange(nextRange);
      chart.priceScale('right').applyOptions({ autoScale: true });
      requestCanvasRedraw();
    }, [isReplayPlaying, requestCanvasRedraw]);

    useEffect(() => {
      resetChartModified();
      const chart = chartRef.current;
      if (chart) {
        chart.timeScale().applyOptions({
          timeVisible: currentTimeframe !== 'D1',
        });
      }
    }, [currentTimeframe, resetChartModified]);

    useEffect(() => {
      const chart = chartRef.current;
      const series = candlestickSeriesRef.current;
      if (!chart || !series) return;

      const themeOpts = getThemeChartOptions(theme);
      const palette = THEME_PALETTES[theme].chart;

      chart.applyOptions({
        ...themeOpts,
        layout: {
          ...themeOpts.layout,
          background: { type: ColorType.Solid, color: palette.background },
        },
        rightPriceScale: {
          ...themeOpts.rightPriceScale,
          scaleMargins: DEFAULT_SCALE_MARGINS,
        },
      });

      series.applyOptions({
        upColor: palette.upCandleColor,
        downColor: palette.downCandleColor,
        wickUpColor: palette.upCandleColor,
        wickDownColor: palette.downCandleColor,
      });

      requestCanvasRedraw();
    }, [theme, requestCanvasRedraw]);

    useEffect(() => {
      requestCanvasRedraw();
    }, [
      drawings,
      currentTimeframe,
      isDrawingsVisible,
      scopeFilter,
      elementVisibility,
      hoveredDrawingId,
      hoveredElementId,
      theme,
      isNewsVisible,
      requestCanvasRedraw,
    ]);

    return (
      <div
        ref={wrapperRef}
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
          openContextMenu(e.clientX, e.clientY);
        }}
        className="relative w-full h-full select-none overflow-hidden bg-slate-50 dark:bg-[#090d16]"
      >
        <div ref={containerRef} className="w-full h-full" />
        <canvas
          ref={canvasRef}
          onMouseLeave={() => onHoverDrawing(null)}
          className="absolute top-0 left-0 pointer-events-none z-10"
        />
        <div
          id="tour-news-strip"
          ref={newsStripRef}
          aria-hidden="true"
          className="absolute pointer-events-none"
          style={{
            left: '10px',
            right: '70px',
            bottom: '38px',
            height: '24px',
          }}
        />
        {hoveredNews && (
          <div
            style={{
              left: `${Math.max(
                10,
                Math.min(
                  hoveredNews.x - 130,
                  (containerRef.current?.clientWidth || 800) - 290,
                ),
              )}px`,
              bottom: `${Math.max(
                16,
                (containerRef.current?.clientHeight || 600) -
                  (hoveredNews.y - hoveredNews.radius) +
                  10,
              )}px`,
            }}
            className="absolute z-40 bg-white/95 dark:bg-slate-900/95 border border-slate-200 dark:border-slate-700/80 rounded-xl p-3 shadow-2xl backdrop-blur-md w-72 pointer-events-none text-xs max-h-[min(380px,calc(100vh-120px))] flex flex-col"
          >
            <div className="flex items-center justify-between pb-2 mb-2 border-b border-slate-200 dark:border-slate-800 shrink-0">
              <div className="flex items-center gap-1.5 font-semibold text-slate-900 dark:text-slate-100">
                <Newspaper className="w-3.5 h-3.5 text-sky-500" />
                <span>News Events ({hoveredNews.news.length})</span>
              </div>
            </div>
            <div className="space-y-2 overflow-y-auto pr-1">
              {hoveredNews.news.map((item, idx) => {
                const itemTime = item.time ?? hoveredNews.candle.time;
                const formattedTime = formatDateTime(itemTime, false);
                return (
                  <div
                    key={idx}
                    className="space-y-1 pb-2 border-b border-slate-100 dark:border-slate-800/60 last:border-0 last:pb-0"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        {item.impact && (
                          <span
                            className={`text-[9px] px-1.5 py-0.5 rounded font-semibold uppercase shrink-0 ${
                              item.impact === 'high'
                                ? 'bg-red-500/15 text-red-600 dark:text-red-400 border border-red-500/30'
                                : item.impact === 'medium'
                                  ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30'
                                  : 'bg-sky-500/15 text-sky-600 dark:text-sky-400 border border-sky-500/30'
                            }`}
                          >
                            {item.impact}
                          </span>
                        )}
                        <span className="font-semibold text-slate-800 dark:text-slate-200 truncate">
                          {item.title}
                        </span>
                      </div>
                      <span className="text-[10px] text-slate-400 dark:text-slate-500 font-mono shrink-0">
                        {formattedTime}
                      </span>
                    </div>
                    {item.description && (
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-tight">
                        {item.description}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
        {contextMenu && isChartModified && (
          <div
            ref={contextMenuRef}
            style={{ left: contextMenu.x, top: contextMenu.y }}
            className="absolute z-50 bg-white dark:bg-[#1e222d] border border-slate-200 dark:border-slate-700/90 rounded-md p-1 text-xs select-none backdrop-blur-md"
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
          >
            <button
              onClick={() => {
                resetView();
                setContextMenu(null);
              }}
              className="flex items-center justify-center gap-2 px-3 py-1.5 rounded text-slate-700 dark:text-slate-200 hover:bg-sky-50 dark:hover:bg-sky-600/30 hover:text-sky-600 dark:hover:text-white group cursor-pointer whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 group-hover:text-sky-500 dark:group-hover:text-sky-400" />
              <span className="font-medium text-xs leading-none">
                Reset chart view
              </span>
            </button>
          </div>
        )}
      </div>
    );
  },
);

export const ForexChart = memo(ForexChartComponent);
export default ForexChart;
