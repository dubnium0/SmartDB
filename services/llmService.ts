import type { LlmProvider, Table } from '../types';

const API_BASE = '/api';

const buildRequestUrl = (path: string, params?: Record<string, string | undefined>): string => {
  const searchParams = new URLSearchParams();

  if (params) {
    Object.entries(params).forEach(([key, value]) => {
      if (value !== undefined && value !== null && value !== '') {
        searchParams.set(key, value);
      }
    });
  }

  const queryString = searchParams.toString();
  return queryString ? `${API_BASE}${path}?${queryString}` : `${API_BASE}${path}`;
};

const getJson = async <T>(path: string, params?: Record<string, string | undefined>): Promise<T> => {
  const response = await fetch(buildRequestUrl(path, params), {
    method: 'GET',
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

const formatSchemaForPrompt = (tables: Table[]): string => {
  return tables
    .map((table) => {
      const columns = table.columns
        .map((column) => `  - ${column.name} (${column.type})${column.isPrimaryKey ? ' (PRIMARY KEY)' : ''}`)
        .join('\n');
      return `Table: ${table.name}\nColumns:\n${columns}`;
    })
    .join('\n\n');
};

const createPrompt = (schema: string, question: string): string =>
  `
You are an expert PostgreSQL assistant. Your task is to translate a natural language question into a syntactically correct PostgreSQL query.

You will be given the database schema for a set of tables and a question in natural language.

Here is the schema of the available tables:
---
${schema}
---

Based on this schema, write a PostgreSQL query to answer the following question:
"${question}"

RULES:
1. Only use the tables and columns provided in the schema. Do not invent columns.
2. Your response MUST contain only the raw SQL query.
3. Do not add any explanations, comments, introductory text, or markdown code fences like \`\`\`sql.
`.trim();

interface FetchModelsParams {
  provider: LlmProvider;
  endpoint?: string;
  apiKey?: string;
}

export const fetchModels = async ({ provider, endpoint, apiKey }: FetchModelsParams): Promise<string[]> => {
  const response = await getJson<{ models: string[] }>('/llm/models', {
    provider,
    endpoint,
    apiKey,
  });
  return response.models ?? [];
};

interface GenerateSqlParams {
  provider: LlmProvider;
  endpoint?: string;
  apiKey?: string;
  model: string;
  selectedTables: Table[];
  naturalLanguageQuery: string;
  temperature?: number;
}

export const generateSql = async ({
  provider,
  endpoint,
  apiKey,
  model,
  selectedTables,
  naturalLanguageQuery,
  temperature = 0.1,
}: GenerateSqlParams): Promise<string> => {
  if (!model) {
    throw new Error('Please choose a model before generating SQL.');
  }
  if (provider === 'lmstudio' && !endpoint) {
    throw new Error('Enter the LM Studio endpoint before generating SQL.');
  }
  if (provider === 'gemini' && !apiKey) {
    throw new Error('Enter your Gemini API key before generating SQL.');
  }
  if (!Array.isArray(selectedTables) || selectedTables.length === 0) {
    throw new Error('Select at least one table before generating SQL.');
  }
  if (!naturalLanguageQuery.trim()) {
    throw new Error('Natural language query cannot be empty.');
  }

  const schemaString = formatSchemaForPrompt(selectedTables);
  const prompt = createPrompt(schemaString, naturalLanguageQuery);

  const body: Record<string, unknown> = {
    provider,
    model,
    prompt,
    temperature,
  };

  if (provider === 'gemini') {
    body.apiKey = apiKey;
  }

  if (provider === 'lmstudio') {
    body.endpoint = endpoint;
  }

  const { sql } = await postJson<{ sql: string }>('/llm/generate', body);

  if (!sql) {
    throw new Error('The LLM returned an empty response.');
  }

  return sql.trim();
};
