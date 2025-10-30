export interface Column {
  name: string;
  type: string;
  isPrimaryKey?: boolean;
}

export interface Table {
  name: string;
  columns: Column[];
}

export type LlmProvider = 'gemini' | 'lmstudio';

export interface QueryResult {
  headers: string[];
  rows: (string | number | null)[][];
  rowCount?: number;
}

export interface ToastMessage {
  id: number;
  message: string;
  type: 'success' | 'error' | 'info';
}
