import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import fetch from 'node-fetch';
import pg from 'pg';

dotenv.config();

const { Client } = pg;
const app = express();
const PORT = process.env.SERVER_PORT ? Number(process.env.SERVER_PORT) : 4000;
const DEFAULT_SCHEMA = process.env.POSTGRES_SCHEMA || 'public';
const GEMINI_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta';

app.use(cors({
  origin: process.env.ALLOWED_ORIGINS ? process.env.ALLOWED_ORIGINS.split(',') : true,
}));
app.use(express.json({ limit: '1mb' }));

const normalizeEndpoint = (rawEndpoint) => {
  if (!rawEndpoint) {
    return null;
  }
  const trimmed = rawEndpoint.trim();
  if (!trimmed) {
    return null;
  }
  if (!/^https?:\/\//i.test(trimmed)) {
    return `http://${trimmed.replace(/^\/+/, '')}`;
  }
  return trimmed.replace(/\/+$/, '');
};

const stripModelPrefix = (modelName = '') => modelName.replace(/^models\//, '');

const callGemini = async (apiKey, path, { method = 'GET', body, signal } = {}) => {
  if (!apiKey || typeof apiKey !== 'string') {
    throw new Error('Gemini API key is required.');
  }

  const url = new URL(`${GEMINI_BASE_URL}/${path}`);
  url.searchParams.set('key', apiKey);

  const response = await fetch(url.toString(), {
    method,
    headers: {
      'Content-Type': 'application/json',
    },
    body: body ? JSON.stringify(body) : undefined,
    signal,
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`Gemini API responded with status ${response.status}: ${text}`);
  }

  return response.json();
};

const formatColumnType = (row) => {
  if (!row) {
    return 'text';
  }
  const {
    data_type: dataType,
    udt_name: udtName,
    character_maximum_length: charLength,
    numeric_precision: numericPrecision,
    numeric_scale: numericScale,
  } = row;

  const baseType = dataType || udtName || 'text';

  if (charLength) {
    return `${baseType}(${charLength})`;
  }

  if (numericPrecision && typeof numericScale === 'number') {
    return `${baseType}(${numericPrecision}, ${numericScale})`;
  }

  if (numericPrecision) {
    return `${baseType}(${numericPrecision})`;
  }

  return baseType;
};

const createClient = (connectionString) => {
  const config = {
    connectionString,
  };

  if (process.env.POSTGRES_SSL === 'true') {
    config.ssl = {
      rejectUnauthorized: false,
    };
  }

  return new Client(config);
};

app.get('/health', (_req, res) => {
  res.json({ status: 'ok' });
});

app.post('/api/db/connect', async (req, res) => {
  const { connectionString } = req.body ?? {};

  if (!connectionString || typeof connectionString !== 'string') {
    return res.status(400).json({ error: 'A valid PostgreSQL connection string is required.' });
  }

  const client = createClient(connectionString);
  try {
    await client.connect();
    await client.query('SELECT 1');
    return res.json({ ok: true });
  } catch (error) {
    console.error('Failed to connect to PostgreSQL:', error);
    return res.status(400).json({
      error: error instanceof Error ? error.message : 'Unable to connect to PostgreSQL.',
    });
  } finally {
    await client.end().catch(() => {});
  }
});

app.post('/api/db/tables', async (req, res) => {
  const { connectionString, schema } = req.body ?? {};

  if (!connectionString || typeof connectionString !== 'string') {
    return res.status(400).json({ error: 'A valid PostgreSQL connection string is required.' });
  }

  const targetSchema = typeof schema === 'string' && schema.trim() ? schema.trim() : DEFAULT_SCHEMA;
  const client = createClient(connectionString);

  const tableSql = `
    SELECT
      c.table_name,
      c.column_name,
      c.data_type,
      c.udt_name,
      c.character_maximum_length,
      c.numeric_precision,
      c.numeric_scale,
      CASE WHEN tc.constraint_type = 'PRIMARY KEY' THEN true ELSE false END AS is_primary_key
    FROM information_schema.columns c
    LEFT JOIN information_schema.key_column_usage kcu
      ON c.table_schema = kcu.table_schema
      AND c.table_name = kcu.table_name
      AND c.column_name = kcu.column_name
    LEFT JOIN information_schema.table_constraints tc
      ON kcu.table_schema = tc.table_schema
      AND kcu.table_name = tc.table_name
      AND kcu.constraint_name = tc.constraint_name
      AND tc.constraint_type = 'PRIMARY KEY'
    WHERE c.table_schema = $1
    ORDER BY c.table_name, c.ordinal_position;
  `;

  try {
    await client.connect();
    const { rows } = await client.query(tableSql, [targetSchema]);

    const tablesMap = new Map();
    rows.forEach((row) => {
      const tableName = row.table_name;
      if (!tablesMap.has(tableName)) {
        tablesMap.set(tableName, []);
      }
      tablesMap.get(tableName).push({
        name: row.column_name,
        type: formatColumnType(row),
        isPrimaryKey: row.is_primary_key,
      });
    });

    const tables = Array.from(tablesMap.entries()).map(([name, columns]) => ({
      name,
      columns,
    }));

    return res.json(tables);
  } catch (error) {
    console.error('Failed to fetch tables:', error);
    return res.status(500).json({
      error: error instanceof Error ? error.message : 'Unable to retrieve table metadata.',
    });
  } finally {
    await client.end().catch(() => {});
  }
});

app.post('/api/db/query', async (req, res) => {
  const { connectionString, sql } = req.body ?? {};

  if (!connectionString || typeof connectionString !== 'string') {
    return res.status(400).json({ error: 'A valid PostgreSQL connection string is required.' });
  }

  if (!sql || typeof sql !== 'string') {
    return res.status(400).json({ error: 'SQL query is required.' });
  }

  const trimmedSql = sql.trim();

  if (!/^(select|with)\b/i.test(trimmedSql)) {
    return res.status(400).json({ error: 'Only SELECT statements are supported.' });
  }

  const client = createClient(connectionString);

  try {
    await client.connect();
    const result = await client.query(trimmedSql);

    const headers = result.fields.map((field) => field.name);
    const rows = result.rows.map((row) =>
      headers.map((header) => {
        const value = row[header];
        if (value === null || value === undefined) {
          return null;
        }
        if (value instanceof Date) {
          return value.toISOString();
        }
        if (typeof value === 'object') {
          return JSON.stringify(value);
        }
        return value;
      }),
    );

    return res.json({
      headers,
      rows,
      rowCount: result.rowCount,
    });
  } catch (error) {
    console.error('Failed to execute query:', error);
    return res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to execute SQL statement.',
    });
  } finally {
    await client.end().catch(() => {});
  }
});

app.get('/api/llm/models', async (req, res) => {
  const providerRaw = typeof req.query.provider === 'string' ? req.query.provider.toLowerCase() : 'gemini';

  if (providerRaw === 'gemini') {
    const apiKey = typeof req.query.apiKey === 'string' ? req.query.apiKey.trim() : '';

    if (!apiKey) {
      return res.status(400).json({ error: 'Gemini API key is required.' });
    }

    try {
      const payload = await callGemini(apiKey, 'models');
      const models = (payload?.models || [])
        .map((model) => stripModelPrefix(model?.name))
        .filter(Boolean);

      return res.json({ provider: 'gemini', models });
    } catch (error) {
      console.error('Failed to fetch Gemini models:', error);
      const message = error instanceof Error ? error.message : 'Unable to fetch Gemini models.';
      return res.status(502).json({ error: message });
    }
  }

  if (providerRaw === 'lmstudio') {
    const endpoint = normalizeEndpoint(req.query.endpoint);

    if (!endpoint) {
      return res.status(400).json({ error: 'LM Studio endpoint is required.' });
    }

    try {
      const response = await fetch(`${endpoint}/models`);

      if (!response.ok) {
        const body = await response.text();
        return res.status(response.status).json({
          error: `LM Studio responded with status ${response.status}`,
          details: body,
        });
      }

      const payload = await response.json();
      const models = (payload?.data || payload?.models || [])
        .map((model) => model?.id || model?.name)
        .filter(Boolean);

      return res.json({ provider: 'lmstudio', models });
    } catch (error) {
      console.error('Failed to fetch LM Studio models:', error);
      return res.status(500).json({
        error: error instanceof Error ? error.message : 'Unable to reach LM Studio endpoint.',
      });
    }
  }

  return res.status(400).json({ error: `Unknown LLM provider "${providerRaw}".` });
});

app.post('/api/llm/generate', async (req, res) => {
  const {
    provider: providerRaw = 'gemini',
    endpoint: rawEndpoint,
    apiKey: rawApiKey,
    model,
    prompt,
    temperature,
  } = req.body ?? {};

  if (!prompt || typeof prompt !== 'string') {
    return res.status(400).json({ error: 'Prompt text is required.' });
  }

  const provider = typeof providerRaw === 'string' ? providerRaw.toLowerCase() : 'gemini';
  const tempValue = typeof temperature === 'number' ? temperature : 0.1;

  if (provider === 'gemini') {
    const apiKey = typeof rawApiKey === 'string' ? rawApiKey.trim() : '';
    const modelId = typeof model === 'string' && model.trim() ? model.trim() : 'gemini-2.0-flash-2.5';

    if (!apiKey) {
      return res.status(400).json({ error: 'Gemini API key is required.' });
    }

    try {
      const data = await callGemini(apiKey, `models/${encodeURIComponent(modelId)}:generateContent`, {
        method: 'POST',
        body: {
          contents: [
            {
              role: 'user',
              parts: [{ text: prompt }],
            },
          ],
          generationConfig: {
            temperature: tempValue,
          },
        },
      });

      const text = data?.candidates?.[0]?.content?.parts
        ?.map((part) => part?.text)
        .filter(Boolean)
        .join('\n')
        ?.replace(/```sql|```/gi, '')
        .trim();

      if (!text) {
        return res.status(502).json({ error: 'Gemini returned an empty response.' });
      }

      return res.json({
        sql: text,
        raw: data,
      });
    } catch (error) {
      console.error('Failed to generate SQL via Gemini:', error);
      const message = error instanceof Error ? error.message : 'Unable to reach Gemini API.';
      return res.status(502).json({ error: message });
    }
  }

  if (provider === 'lmstudio') {
    const endpoint = normalizeEndpoint(rawEndpoint);

    if (!endpoint) {
      return res.status(400).json({ error: 'LM Studio endpoint is required.' });
    }

    if (!model || typeof model !== 'string') {
      return res.status(400).json({ error: 'An LM Studio model id is required.' });
    }

    try {
      const response = await fetch(`${endpoint}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model,
          messages: [{ role: 'user', content: prompt }],
          temperature: tempValue,
          stream: false,
        }),
      });

      if (!response.ok) {
        const body = await response.text();
        return res.status(response.status).json({
          error: `LM Studio responded with status ${response.status}`,
          details: body,
        });
      }

      const data = await response.json();
      const sql = data?.choices?.[0]?.message?.content?.trim();

      if (!sql) {
        return res.status(502).json({ error: 'LM Studio returned an empty response.' });
      }

      return res.json({
        sql: sql.replace(/```sql|```/gi, '').trim(),
        raw: data,
      });
    } catch (error) {
      console.error('Failed to generate SQL via LM Studio:', error);
      return res.status(500).json({
        error: error instanceof Error ? error.message : 'Unable to reach LM Studio endpoint.',
      });
    }
  }

  return res.status(400).json({ error: `Unknown LLM provider "${provider}".` });
});

app.use((req, res) => {
  res.status(404).json({ error: `Route ${req.path} not found.` });
});

app.listen(PORT, () => {
  console.log(`API server listening on http://localhost:${PORT}`);
});
