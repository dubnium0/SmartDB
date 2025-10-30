import React, { useState, useCallback, useEffect } from 'react';
import type { LlmProvider, QueryResult, Table } from './types';
import { connectToDb, fetchTables, executeQuery } from './services/dbService';
import { fetchModels, generateSql } from './services/llmService';
import { Spinner } from './components/Spinner';
import { ToastContainer } from './components/Toast';
import { useToast } from './hooks/useToast';

const GEMINI_DEFAULT_MODEL = 'gemini-2.0-flash-2.5';

// --- Sub-components defined in the same file for simplicity ---

interface DBConnectionProps {
  dbUrl: string;
  setDbUrl: (url: string) => void;
  onConnect: () => void;
  isConnected: boolean;
  isLoading: boolean;
}

const DBConnection: React.FC<DBConnectionProps> = ({ dbUrl, setDbUrl, onConnect, isConnected, isLoading }) => (
  <div className="p-4 bg-gray-800/50 rounded-lg shadow-md">
    <h2 className="text-lg font-semibold text-blue-300 mb-3">1. Database Connection</h2>
    <div className="flex flex-col sm:flex-row gap-2">
      <input
        type="text"
        value={dbUrl}
        onChange={(e) => setDbUrl(e.target.value)}
        placeholder="postgresql://user:pass@host:port/db"
        className="flex-grow bg-gray-900 border border-gray-600 rounded-md px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-50"
        disabled={isConnected || isLoading}
      />
      <button
        onClick={onConnect}
        className="flex justify-center items-center bg-blue-600 hover:bg-blue-700 disabled:bg-blue-800 disabled:cursor-not-allowed text-white font-bold py-2 px-4 rounded-md transition-colors duration-200"
        disabled={isConnected || isLoading || !dbUrl}
      >
        {isLoading ? <Spinner size="sm" /> : isConnected ? 'Connected' : 'Connect'}
      </button>
    </div>
    {isConnected && <p className="text-green-400 text-sm mt-2">Successfully connected to the database.</p>}
  </div>
);


interface TableSelectorProps {
    tables: Table[];
    selectedTables: string[];
    onTableToggle: (tableName: string) => void;
    isLoading: boolean;
}
  
const TableSelector: React.FC<TableSelectorProps> = ({ tables, selectedTables, onTableToggle, isLoading }) => (
    <div className="p-4 bg-gray-800/50 rounded-lg shadow-md mt-4">
      <h2 className="text-lg font-semibold text-blue-300 mb-3">2. Select Tables</h2>
      {isLoading ? (
        <div className="flex justify-center items-center h-24"><Spinner /></div>
      ) : tables.length > 0 ? (
        <div className="grid grid-cols-2 md:grid-cols-3 gap-3 max-h-60 overflow-y-auto pr-2">
          {tables.map(table => (
            <label key={table.name} className="flex items-center space-x-2 bg-gray-700/50 p-2 rounded-md cursor-pointer hover:bg-gray-700 transition-colors">
              <input
                type="checkbox"
                checked={selectedTables.includes(table.name)}
                onChange={() => onTableToggle(table.name)}
                className="form-checkbox h-5 w-5 text-blue-500 bg-gray-800 border-gray-600 rounded focus:ring-blue-500"
              />
              <span className="text-gray-200">{table.name}</span>
            </label>
          ))}
        </div>
      ) : (
        <p className="text-gray-400">Connect to a database to see tables.</p>
      )}
    </div>
);


interface QueryInterfaceProps {
    provider: LlmProvider;
    setProvider: (provider: LlmProvider) => void;
    geminiApiKey: string;
    setGeminiApiKey: (key: string) => void;
    llmEndpoint: string;
    setLlmEndpoint: (url: string) => void;
    availableModels: string[];
    selectedModel: string;
    setSelectedModel: (model: string) => void;
    onRefreshModels: () => void;
    isLoadingModels: boolean;
    naturalQuery: string;
    setNaturalQuery: (query: string) => void;
    onGenerate: () => void;
    generatedSql: string;
    onExecute: () => void;
    isLoadingSql: boolean;
    isLoadingResults: boolean;
}

const QueryInterface: React.FC<QueryInterfaceProps> = ({
    provider,
    setProvider,
    geminiApiKey,
    setGeminiApiKey,
    llmEndpoint,
    setLlmEndpoint,
    availableModels,
    selectedModel,
    setSelectedModel,
    onRefreshModels,
    isLoadingModels,
    naturalQuery,
    setNaturalQuery,
    onGenerate,
    generatedSql,
    onExecute,
    isLoadingSql,
    isLoadingResults,
}) => {
    const isGemini = provider === 'gemini';

    return (
    <div className="p-4 bg-gray-800/50 rounded-lg shadow-md flex flex-col h-full">
        <h2 className="text-lg font-semibold text-purple-300 mb-3">3. Natural Language Query</h2>
        <div className="space-y-3">
            <div>
                <label className="text-sm text-gray-400" htmlFor="llm-provider">LLM Provider</label>
                <select
                    id="llm-provider"
                    value={provider}
                    onChange={event => setProvider(event.target.value as LlmProvider)}
                    className="w-full bg-gray-900 border border-gray-600 rounded-md px-3 py-2 mt-1 focus:outline-none focus:ring-2 focus:ring-purple-500"
                >
                    <option value="gemini">Google Gemini (API)</option>
                    <option value="lmstudio">LM Studio (Local)</option>
                </select>
            </div>

            {isGemini ? (
                <>
                    <div>
                        <label className="text-sm text-gray-400" htmlFor="gemini-api-key">Gemini API Key</label>
                        <input
                            id="gemini-api-key"
                            type="password"
                            value={geminiApiKey}
                            onChange={e => setGeminiApiKey(e.target.value)}
                            placeholder="AIza..."
                            className="w-full bg-gray-900 border border-gray-600 rounded-md px-3 py-2 focus:outline-none focus:ring-2 focus:ring-purple-500"
                        />
                    </div>
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                        <p className="text-sm text-gray-400">Default model: {GEMINI_DEFAULT_MODEL}</p>
                        <button
                            onClick={onRefreshModels}
                            className="flex justify-center items-center bg-purple-600 hover:bg-purple-700 disabled:bg-purple-800 disabled:cursor-not-allowed text-white font-semibold py-2 px-4 rounded-md transition-colors duration-200"
                            disabled={isLoadingModels || !geminiApiKey.trim()}
                            type="button"
                        >
                            {isLoadingModels ? <><Spinner size="sm" /><span className="ml-2">Refreshing...</span></> : 'Fetch Models'}
                        </button>
                    </div>
                </>
            ) : (
                <div>
                    <label className="text-sm text-gray-400" htmlFor="llm-endpoint">LM Studio Endpoint</label>
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                        <input
                            id="llm-endpoint"
                            type="text"
                            value={llmEndpoint}
                            onChange={e => setLlmEndpoint(e.target.value)}
                            placeholder="http://localhost:1234/v1"
                            className="w-full bg-gray-900 border border-gray-600 rounded-md px-3 py-2 focus:outline-none focus:ring-2 focus:ring-purple-500"
                        />
                        <button
                            onClick={onRefreshModels}
                            className="flex justify-center items-center bg-purple-600 hover:bg-purple-700 disabled:bg-purple-800 disabled:cursor-not-allowed text-white font-semibold py-2 px-4 rounded-md transition-colors duration-200"
                            disabled={isLoadingModels || !llmEndpoint.trim()}
                            type="button"
                        >
                            {isLoadingModels ? <><Spinner size="sm" /><span className="ml-2">Loading...</span></> : 'Load Models'}
                        </button>
                    </div>
                </div>
            )}

            <div>
                <label className="text-sm text-gray-400 block" htmlFor="llm-model">Model</label>
                <select
                    id="llm-model"
                    value={selectedModel}
                    onChange={e => setSelectedModel(e.target.value)}
                    className="w-full bg-gray-900 border border-gray-600 rounded-md px-3 py-2 mt-1 focus:outline-none focus:ring-2 focus:ring-purple-500"
                    disabled={(availableModels.length === 0 && !selectedModel) || isLoadingModels}
                >
                    <option value="" disabled>Select a model</option>
                    {availableModels.map(model => (
                        <option key={model} value={model}>{model}</option>
                    ))}
                    {selectedModel && !availableModels.includes(selectedModel) && (
                        <option value={selectedModel}>{selectedModel}</option>
                    )}
                </select>
                {availableModels.length === 0 && !isLoadingModels && (
                    <p className="text-sm text-gray-500 mt-1">
                        {isGemini
                          ? 'Enter your Gemini API key and click "Fetch Models" to retrieve available models.'
                          : 'No models loaded yet. Click "Load Models" after starting LM Studio.'}
                    </p>
                )}
            </div>
        </div>
        <textarea
            value={naturalQuery}
            onChange={e => setNaturalQuery(e.target.value)}
            placeholder="e.g., 'Show me all users who signed up this year and bought a laptop'"
            className="w-full h-24 bg-gray-900 border border-gray-600 rounded-md px-3 py-2 mt-3 mb-3 focus:outline-none focus:ring-2 focus:ring-purple-500 resize-none"
        />
        <button
            onClick={onGenerate}
            disabled={
                isLoadingSql ||
                !naturalQuery.trim() ||
                !selectedModel ||
                (isGemini ? !geminiApiKey.trim() : !llmEndpoint.trim())
            }
            className="w-full flex justify-center items-center bg-purple-600 hover:bg-purple-700 disabled:bg-purple-800 disabled:cursor-not-allowed text-white font-bold py-2 px-4 rounded-md transition-colors duration-200"
        >
            {isLoadingSql ? <><Spinner size="sm" /><span className="ml-2">Generating SQL...</span></> : 'Generate SQL'}
        </button>

        <h2 className="text-lg font-semibold text-teal-300 mt-4 mb-3">4. Generated SQL</h2>
        <div className="flex-grow bg-gray-900 rounded-md p-3 border border-gray-600 font-mono text-sm text-teal-300 overflow-auto mb-3 h-32">
            <pre><code>{generatedSql || '// SQL will appear here'}</code></pre>
        </div>
        <button
            onClick={onExecute}
            disabled={isLoadingResults || !generatedSql}
            className="w-full flex justify-center items-center bg-teal-600 hover:bg-teal-700 disabled:bg-teal-800 disabled:cursor-not-allowed text-white font-bold py-2 px-4 rounded-md transition-colors duration-200"
        >
            {isLoadingResults ? <><Spinner size="sm" /><span className="ml-2">Executing...</span></> : 'Execute Query'}
        </button>
    </div>
    );
};

interface ResultsTableProps {
    queryResult: QueryResult | null;
    isLoading: boolean;
}

const ResultsTable: React.FC<ResultsTableProps> = ({ queryResult, isLoading }) => (
    <div className="p-4 bg-gray-800/50 rounded-lg shadow-md mt-4">
        <h2 className="text-lg font-semibold text-green-300 mb-3">5. Query Results</h2>
        <div className="overflow-auto max-h-96">
            {isLoading ? (
                <div className="flex justify-center items-center h-40"><Spinner /></div>
            ) : queryResult && queryResult.rows.length > 0 ? (
                <table className="min-w-full divide-y divide-gray-700">
                    <thead className="bg-gray-700/50 sticky top-0">
                        <tr>
                            {queryResult.headers.map(header => (
                                <th key={header} scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-300 uppercase tracking-wider">{header}</th>
                            ))}
                        </tr>
                    </thead>
                    <tbody className="bg-gray-800 divide-y divide-gray-700">
                        {queryResult.rows.map((row, rowIndex) => (
                            <tr key={rowIndex} className="hover:bg-gray-700/50">
                                {row.map((cell, cellIndex) => (
                                    <td key={cellIndex} className="px-6 py-4 whitespace-nowrap text-sm text-gray-200">{cell === null ? 'NULL' : String(cell)}</td>
                                ))}
                            </tr>
                        ))}
                    </tbody>
                </table>
            ) : (
                <p className="text-gray-400 text-center py-10">No results to display. Execute a query to see data.</p>
            )}
        </div>
    </div>
);



// --- Main App Component ---

const App: React.FC = () => {
  const { toasts, addToast, removeToast } = useToast();

  // State
  const [dbUrl, setDbUrl] = useState('postgresql://user:pass@localhost:5432/mydatabase');
  const [llmProvider, setLlmProvider] = useState<LlmProvider>('gemini');
  const [geminiApiKey, setGeminiApiKey] = useState('');
  const [llmEndpoint, setLlmEndpoint] = useState('http://localhost:1234/v1');
  const [isConnected, setIsConnected] = useState(false);
  const [allTables, setAllTables] = useState<Table[]>([]);
  const [selectedTableNames, setSelectedTableNames] = useState<string[]>([]);
  const [naturalQuery, setNaturalQuery] = useState('');
  const [generatedSql, setGeneratedSql] = useState('');
  const [queryResult, setQueryResult] = useState<QueryResult | null>(null);
  const [availableModels, setAvailableModels] = useState<string[]>([GEMINI_DEFAULT_MODEL]);
  const [selectedModel, setSelectedModel] = useState(GEMINI_DEFAULT_MODEL);

  // Loading states
  const [isConnecting, setIsConnecting] = useState(false);
  const [isLoadingTables, setIsLoadingTables] = useState(false);
  const [isGeneratingSql, setIsGeneratingSql] = useState(false);
  const [isExecutingQuery, setIsExecutingQuery] = useState(false);
  const [isLoadingModels, setIsLoadingModels] = useState(false);

  useEffect(() => {
    if (llmProvider === 'gemini') {
      setAvailableModels(prev => (prev.length > 0 ? prev : [GEMINI_DEFAULT_MODEL]));
      setSelectedModel(prev => prev || GEMINI_DEFAULT_MODEL);
    } else {
      setAvailableModels([]);
      setSelectedModel('');
    }
  }, [llmProvider]);

  useEffect(() => {
    if (llmProvider === 'lmstudio') {
      setAvailableModels([]);
      setSelectedModel('');
    }
  }, [llmEndpoint, llmProvider]);

  const handleConnect = useCallback(async () => {
    const trimmedUrl = dbUrl.trim();
    if (!trimmedUrl) {
      addToast('Please enter a PostgreSQL connection string.', 'error');
      return;
    }

    setIsConnecting(true);
    setIsLoadingTables(true);
    try {
      await connectToDb(trimmedUrl);
      setIsConnected(true);
      addToast('Successfully connected to database!', 'success');

      const tables = await fetchTables(trimmedUrl);
      setAllTables(tables);
      setSelectedTableNames([]);
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'An unknown error occurred';
      addToast(`Connection failed: ${errorMessage}`, 'error');
      setIsConnected(false);
      setAllTables([]);
      setSelectedTableNames([]);
    } finally {
      setIsConnecting(false);
      setIsLoadingTables(false);
    }
  }, [dbUrl, addToast]);

  const handleTableToggle = useCallback((tableName: string) => {
    setSelectedTableNames(prev => 
      prev.includes(tableName) 
        ? prev.filter(name => name !== tableName)
        : [...prev, tableName]
    );
  }, []);

  const handleRefreshModels = useCallback(async () => {
    const trimmedEndpoint = llmEndpoint.trim();
    const trimmedApiKey = geminiApiKey.trim();

    if (llmProvider === 'gemini' && !trimmedApiKey) {
      addToast('Please enter your Gemini API key.', 'error');
      return;
    }

    if (llmProvider === 'lmstudio' && !trimmedEndpoint) {
      addToast('Please enter the LM Studio endpoint.', 'error');
      return;
    }

    setIsLoadingModels(true);
    try {
      const models = await fetchModels({
        provider: llmProvider,
        endpoint: llmProvider === 'lmstudio' ? trimmedEndpoint : undefined,
        apiKey: llmProvider === 'gemini' ? trimmedApiKey : undefined,
      });

      if (llmProvider === 'gemini') {
        const normalized = models.length > 0 ? models : [GEMINI_DEFAULT_MODEL];
        setAvailableModels(normalized);
        if (!normalized.includes(selectedModel)) {
          setSelectedModel(normalized[0]);
        }
        addToast(
          models.length > 0 ? 'Models loaded from Gemini.' : 'Using default Gemini model list.',
          models.length > 0 ? 'success' : 'info',
        );
        return;
      }

      setAvailableModels(models);

      if (models.length === 0) {
        setSelectedModel('');
        addToast('No models available. Load a model in LM Studio and try again.', 'info');
        return;
      }

      if (!models.includes(selectedModel)) {
        setSelectedModel(models[0]);
      }

      addToast('Models loaded from LM Studio.', 'success');
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'An unknown error occurred';
      addToast(`Failed to load models: ${errorMessage}`, 'error');
      if (llmProvider === 'gemini') {
        setAvailableModels([GEMINI_DEFAULT_MODEL]);
        setSelectedModel(GEMINI_DEFAULT_MODEL);
      } else {
        setAvailableModels([]);
        setSelectedModel('');
      }
    } finally {
      setIsLoadingModels(false);
    }
  }, [llmEndpoint, geminiApiKey, llmProvider, selectedModel, addToast]);

  const handleGenerateSql = useCallback(async () => {
    const trimmedEndpoint = llmEndpoint.trim();
    const trimmedApiKey = geminiApiKey.trim();

    if (llmProvider === 'lmstudio' && !trimmedEndpoint) {
        addToast('Please enter the LM Studio endpoint.', 'error');
        return;
    }
    if (llmProvider === 'gemini' && !trimmedApiKey) {
        addToast('Please enter your Gemini API key.', 'error');
        return;
    }
    if (!selectedModel) {
        addToast('Please select a model before generating SQL.', 'error');
        return;
    }

    setIsGeneratingSql(true);
    setGeneratedSql('');
    try {
        const selectedTables = allTables.filter(t => selectedTableNames.includes(t.name));
        if (selectedTables.length === 0) {
            addToast('Please select at least one table.', 'error');
            return;
        }
        const sql = await generateSql({
            provider: llmProvider,
            endpoint: llmProvider === 'lmstudio' ? trimmedEndpoint : undefined,
            apiKey: llmProvider === 'gemini' ? trimmedApiKey : undefined,
            model: selectedModel,
            selectedTables,
            naturalLanguageQuery: naturalQuery,
        });
        setGeneratedSql(sql);
        addToast('SQL generated successfully!', 'success');
    } catch (error) {
        const errorMessage = error instanceof Error ? error.message : 'An unknown error occurred';
        addToast(`Failed to generate SQL: ${errorMessage}`, 'error');
    } finally {
        setIsGeneratingSql(false);
    }
  }, [allTables, selectedTableNames, llmEndpoint, geminiApiKey, llmProvider, naturalQuery, selectedModel, addToast]);


  const handleExecuteQuery = useCallback(async () => {
    const trimmedUrl = dbUrl.trim();
    if (!trimmedUrl) {
      addToast('Connect to a database before executing queries.', 'error');
      return;
    }
    if (!isConnected) {
      addToast('Please connect to the database before running queries.', 'error');
      return;
    }
    if (!generatedSql.trim()) {
      addToast('Generate a SQL statement before executing.', 'error');
      return;
    }

    setIsExecutingQuery(true);
    setQueryResult(null);
    try {
      const result = await executeQuery(trimmedUrl, generatedSql);
      setQueryResult(result);
      addToast('Query executed successfully!', 'success');
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'An unknown error occurred';
      addToast(`Query failed: ${errorMessage}`, 'error');
    } finally {
      setIsExecutingQuery(false);
    }
  }, [dbUrl, generatedSql, isConnected, addToast]);

  return (
    <div className="min-h-screen bg-gray-900 text-gray-100 p-4 sm:p-6 lg:p-8">
      <ToastContainer toasts={toasts} onDismiss={removeToast} />
      <div className="max-w-7xl mx-auto">
        <header className="mb-6 text-center">
          <h1 className="text-4xl font-bold text-transparent bg-clip-text bg-gradient-to-r from-blue-400 to-purple-500">
            Local DB AI Assistant
          </h1>
          <p className="text-gray-400 mt-2">
            Use natural language to query your local PostgreSQL database with a local LLM.
          </p>
        </header>

        <main className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="space-y-6">
            <DBConnection 
              dbUrl={dbUrl}
              setDbUrl={setDbUrl}
              onConnect={handleConnect}
              isConnected={isConnected}
              isLoading={isConnecting}
            />
            <TableSelector
                tables={allTables}
                selectedTables={selectedTableNames}
                onTableToggle={handleTableToggle}
                isLoading={isLoadingTables}
            />
          </div>
          <div className="flex flex-col">
            <QueryInterface
                provider={llmProvider}
                setProvider={setLlmProvider}
                geminiApiKey={geminiApiKey}
                setGeminiApiKey={setGeminiApiKey}
                llmEndpoint={llmEndpoint}
                setLlmEndpoint={setLlmEndpoint}
                availableModels={availableModels}
                selectedModel={selectedModel}
                setSelectedModel={setSelectedModel}
                onRefreshModels={handleRefreshModels}
                isLoadingModels={isLoadingModels}
                naturalQuery={naturalQuery}
                setNaturalQuery={setNaturalQuery}
                onGenerate={handleGenerateSql}
                generatedSql={generatedSql}
                onExecute={handleExecuteQuery}
                isLoadingSql={isGeneratingSql}
                isLoadingResults={isExecutingQuery}
            />
          </div>
        </main>
        
        <section className="mt-6">
            <ResultsTable queryResult={queryResult} isLoading={isExecutingQuery} />
        </section>
      </div>
    </div>
  );
};

export default App;
