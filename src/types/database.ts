export interface D1Case {
  id: string;
  name: string;
  title?: string | null;
  description?: string | null;
  group_name?: string | null;
  created_at?: number | string | null;
  updated_at?: number | string | null;
}

export interface D1CaseGroup {
  id: string;
  case_id: string;
  name: string;
}

export interface D1CaseItem {
  id: string;
  case_id?: string | null;
  group_id?: string | null;
  name?: string | null;
  title?: string | null;
  description?: string | null;
  group_name?: string | null;
  order_index?: number | null;
  r2_key: string;
  created_at?: number | string | null;
  updated_at?: number | string | null;
}

export interface D1CaseWithItems extends D1Case {
  items: D1CaseItem[];
}

export interface D1QueryResult<T> {
  results: T[];
  success: boolean;
  meta?: {
    duration?: number;
    rows_read?: number;
    rows_written?: number;
    [key: string]: unknown;
  };
}

export interface D1ApiResponse<T> {
  result: D1QueryResult<T>[];
  success: boolean;
  errors: Array<{ code: number; message: string }>;
  messages: string[];
}
