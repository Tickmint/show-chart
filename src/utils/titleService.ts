import { type ChartCase, type ForexChartData } from '../types/chart.js';

export const DEFAULT_DOCUMENT_TITLE =
  'Forex Candlestick Chart & Drawing Analyzer';

export function getCaseDocumentTitle(
  caseItem?: Partial<ChartCase> | null,
  chartData?: ForexChartData | null,
): string {
  if (!caseItem) {
    if (chartData?.title && chartData.title.trim()) {
      return chartData.title.trim();
    }
    if (chartData?.symbol && chartData.symbol.trim()) {
      return chartData.symbol.trim();
    }
    return DEFAULT_DOCUMENT_TITLE;
  }

  const title = (caseItem.title || '').trim();
  const caseName = (caseItem.caseName || '').trim();
  const name = (caseItem.name || '').trim();
  const chartTitle = (chartData?.title || '').trim();
  const chartSymbol = (chartData?.symbol || '').trim();

  if (title && caseName && title !== caseName) {
    return `${title} - ${caseName}`;
  }

  const primaryTitle = title || caseName || name || chartTitle || chartSymbol;
  return primaryTitle || DEFAULT_DOCUMENT_TITLE;
}

export function shouldShowCaseSelector(caseCount: number): boolean {
  return caseCount >= 2;
}
