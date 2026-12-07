export interface ViewportSpec {
  name: string;
  width: number;
  height: number;
}

export interface InteractiveElementRect {
  id?: string;
  ancestorIds?: string[];
  inPopover?: boolean;
  selector: string;
  text: string;
  left: number;
  right: number;
  top: number;
  bottom: number;
  width: number;
  height: number;
}

export interface ExpectedVisibleTarget {
  label: string;
  selector: string;
  visible: boolean;
}

export interface LayoutSnapshot {
  innerWidth: number;
  innerHeight: number;
  documentScrollWidth: number;
  rootWidth: number;
  rootHeight: number;
  chartLoaded?: boolean;
  interactiveElements?: InteractiveElementRect[];
  popoverElements?: InteractiveElementRect[];
  expectedVisibleTargets?: ExpectedVisibleTarget[];
  pageErrors?: string[];
}

export interface AuditIssue {
  type:
    | 'horizontal-overflow'
    | 'root-collapsed'
    | 'clipped-element'
    | 'overlapping-elements'
    | 'chart-not-loaded'
    | 'missing-target-ui'
    | 'page-error';
  message: string;
}

export interface ViewportAuditResult {
  viewport: ViewportSpec;
  issues: AuditIssue[];
}

export const DEFAULT_VIEWPORTS: ViewportSpec[];

export function analyzeLayoutSnapshot(
  snapshot: LayoutSnapshot,
  options?: { tolerancePx?: number },
): AuditIssue[];

export function formatAuditReport(results: ViewportAuditResult[]): string;

export function parseCliArgs(argv: string[]): {
  url: string | null;
  viewports: ViewportSpec[];
};
