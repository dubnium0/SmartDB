import type { QueryResult, Table } from '../types';

const API_BASE = '/api';

const postJson = async <T>(path: string, body: unknown): Promise<T> => {
  const response = await fetch(`${API_BASE}${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body ?? {}),
  });

  const contentType = response.headers.get('content-type');
  const isJson = contentType?.includes('application/json');
  const payload = isJson ? await response.json() : await response.text();

  if (!response.ok) {
    const errorMessage =
      (typeof payload === 'object' && payload !== null && 'error' in payload
        ? (payload as { error?: string }).error
        : undefined) || payload || 'Request failed.';
    throw new Error(typeof errorMessage === 'string' ? errorMessage : 'Request failed.');
  }

  return payload as T;
};

export const connectToDb = async (connectionString: string): Promise<boolean> => {
  await postJson('/db/connect', { connectionString });
  return true;
};

export const fetchTables = async (connectionString: string, schema?: string): Promise<Table[]> => {
  return postJson<Table[]>('/db/tables', { connectionString, schema });
};

export const executeQuery = async (connectionString: string, sql: string): Promise<QueryResult> => {
  return postJson<QueryResult>('/db/query', { connectionString, sql });
};
