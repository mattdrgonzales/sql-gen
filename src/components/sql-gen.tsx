"use client";

import {
  useState,
  useRef,
  useCallback,
  type DragEvent,
  type ChangeEvent,
  type KeyboardEvent,
  type ReactNode,
} from "react";

// ── types ────────────────────────────────────────────────────────────────────

interface Table {
  name: string;
  columns: string[];
  rows: string[][];
  source: "file" | "manual";
}

interface Message {
  nl: string;
  sql: string;
}

// ── helpers ──────────────────────────────────────────────────────────────────

function parseCSV(text: string) {
  const lines = text.trim().split("\n").filter(Boolean);
  if (lines.length === 0) return { columns: [] as string[], rows: [] as string[][] };
  const headers = lines[0].split(",").map((h) => h.trim().replace(/^"|"$/g, ""));
  const rows = lines.slice(1, 6).map((l) =>
    l.split(",").map((v) => v.trim().replace(/^"|"$/g, ""))
  );
  return { columns: headers, rows };
}

function inferType(values: string[]) {
  const sample = values.filter(Boolean).slice(0, 10);
  if (sample.every((v) => !isNaN(Number(v)) && v !== "")) return "NUMBER";
  if (sample.every((v) => /^\d{4}-\d{2}-\d{2}/.test(v))) return "DATE";
  return "TEXT";
}

function buildSchemaContext(tables: Table[]) {
  return tables
    .map((t) => {
      const cols = t.columns
        .map((col, i) => {
          const vals = t.rows.map((r) => r[i] || "");
          const type = inferType(vals);
          const sample = vals.slice(0, 3).filter(Boolean).join(", ");
          return `  ${col} ${type}${sample ? ` -- e.g. ${sample}` : ""}`;
        })
        .join("\n");
      return `TABLE ${t.name} (\n${cols}\n)`;
    })
    .join("\n\n");
}

const DIALECTS = [
  "PostgreSQL",
  "MySQL",
  "SQLite",
  "BigQuery",
  "Snowflake",
  "SQL Server",
  "DuckDB",
] as const;

const EXAMPLES = [
  "Show me all customers who placed more than 3 orders last month",
  "What are the top 10 products by revenue this quarter?",
  "Find users who signed up but never made a purchase",
];

// ── main component ────────────────────────────────────────────────────────────

export default function SQLGen() {
  const [tables, setTables] = useState<Table[]>([]);
  const [manualTableName, setManualTableName] = useState("");
  const [dialect, setDialect] = useState("PostgreSQL");
  const [query, setQuery] = useState("");
  const [messages, setMessages] = useState<Message[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [dragging, setDragging] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const processFile = useCallback((file: File) => {
    const name = file.name.replace(/\.(csv|txt)$/i, "").replace(/[^a-zA-Z0-9_]/g, "_");
    const reader = new FileReader();
    reader.onload = (e) => {
      const { columns, rows } = parseCSV(e.target?.result as string);
      setTables((prev) => {
        if (prev.find((t) => t.name === name)) return prev;
        return [...prev, { name, columns, rows, source: "file" }];
      });
    };
    reader.readAsText(file);
  }, []);

  const onDrop = useCallback(
    (e: DragEvent) => {
      e.preventDefault();
      setDragging(false);
      Array.from(e.dataTransfer.files).forEach(processFile);
    },
    [processFile]
  );

  const addManualTable = () => {
    const n = manualTableName.trim().replace(/[^a-zA-Z0-9_]/g, "_");
    if (!n) return;
    if (tables.find((t) => t.name === n)) return;
    setTables((prev) => [...prev, { name: n, columns: [], rows: [], source: "manual" }]);
    setManualTableName("");
  };

  const removeTable = (name: string) =>
    setTables((prev) => prev.filter((t) => t.name !== name));

  const generate = async () => {
    if (!query.trim()) return;
    if (tables.length === 0) {
      setError("Add at least one table first.");
      return;
    }
    setError("");
    setLoading(true);

    const schemaCtx = buildSchemaContext(tables);
    const fullHistory: { role: "user" | "assistant"; content: string }[] = [];
    messages.forEach((m) => {
      fullHistory.push({ role: "user", content: m.nl });
      fullHistory.push({ role: "assistant", content: m.sql });
    });
    fullHistory.push({
      role: "user",
      content: `Schema:\n${schemaCtx}\n\nDialect: ${dialect}\n\nRequest: ${query}`,
    });

    try {
      const res = await fetch("/api/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: fullHistory, dialect }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Request failed");

      setMessages((prev) => [...prev, { nl: query, sql: data.sql }]);
      setQuery("");
    } catch (err) {
      setError("API error: " + (err instanceof Error ? err.message : "Unknown"));
    } finally {
      setLoading(false);
    }
  };

  const copySQL = (sql: string) => navigator.clipboard.writeText(sql);
  const clearAll = () => {
    setMessages([]);
    setError("");
  };
  const endSession = () => {
    setTables([]);
    setMessages([]);
    setQuery("");
    setError("");
    setManualTableName("");
  };

  return (
    <div
      style={{
        minHeight: "100vh",
        background: "#0a0a0f",
        color: "#e2e2e8",
        fontFamily: "'JetBrains Mono', 'Fira Code', 'Courier New', monospace",
        display: "flex",
        flexDirection: "column",
      }}
    >
      {/* header */}
      <header
        style={{
          borderBottom: "1px solid #1e1e2e",
          padding: "18px 32px",
          display: "flex",
          alignItems: "center",
          gap: 16,
          background: "#0d0d16",
        }}
      >
        <div
          style={{
            width: 36,
            height: 36,
            borderRadius: 8,
            background: "linear-gradient(135deg, #7c3aed, #2563eb)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            fontSize: 18,
          }}
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />
          </svg>
        </div>
        <div>
          <div
            style={{
              fontSize: 15,
              fontWeight: 700,
              letterSpacing: "0.04em",
              color: "#f0f0f8",
            }}
          >
            NL &rarr; SQL
          </div>
          <div style={{ fontSize: 11, color: "#6b6b8a", letterSpacing: "0.06em" }}>
            NATURAL LANGUAGE QUERY GENERATOR
          </div>
        </div>
        <div
          style={{
            marginLeft: "auto",
            display: "flex",
            alignItems: "center",
            gap: 10,
          }}
        >
          {(tables.length > 0 || messages.length > 0) && (
            <button
              onClick={endSession}
              style={{
                background: "none",
                border: "1px solid #3a1a1a",
                color: "#c06060",
                padding: "5px 12px",
                borderRadius: 6,
                fontSize: 11,
                fontFamily: "inherit",
                cursor: "pointer",
                letterSpacing: "0.04em",
                transition: "border-color 0.2s, color 0.2s",
              }}
              onMouseEnter={(e) => {
                (e.target as HTMLElement).style.borderColor = "#5a2a2a";
                (e.target as HTMLElement).style.color = "#e07070";
              }}
              onMouseLeave={(e) => {
                (e.target as HTMLElement).style.borderColor = "#3a1a1a";
                (e.target as HTMLElement).style.color = "#c06060";
              }}
            >
              END SESSION
            </button>
          )}
          <span style={{ fontSize: 11, color: "#6b6b8a" }}>DIALECT</span>
          <select
            value={dialect}
            onChange={(e) => setDialect(e.target.value)}
            style={{
              background: "#13131f",
              border: "1px solid #2a2a3e",
              color: "#c0c0d8",
              padding: "5px 10px",
              borderRadius: 6,
              fontSize: 12,
              fontFamily: "inherit",
              cursor: "pointer",
            }}
          >
            {DIALECTS.map((d) => (
              <option key={d}>{d}</option>
            ))}
          </select>
        </div>
      </header>

      <div style={{ display: "flex", flex: 1, overflow: "hidden" }}>
        {/* sidebar */}
        <aside
          style={{
            width: 260,
            minWidth: 260,
            borderRight: "1px solid #1e1e2e",
            background: "#0d0d16",
            display: "flex",
            flexDirection: "column",
            padding: 16,
            gap: 12,
            overflowY: "auto",
          }}
        >
          <div
            style={{
              fontSize: 11,
              color: "#6b6b8a",
              letterSpacing: "0.08em",
              marginBottom: 4,
            }}
          >
            TABLES
          </div>

          {/* drop zone */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={onDrop}
            onClick={() => fileRef.current?.click()}
            style={{
              border: `2px dashed ${dragging ? "#7c3aed" : "#2a2a3e"}`,
              borderRadius: 8,
              padding: "16px 12px",
              textAlign: "center",
              cursor: "pointer",
              transition: "border-color 0.2s",
              background: dragging ? "#1a0a2e" : "transparent",
            }}
          >
            <svg
              width="24"
              height="24"
              viewBox="0 0 24 24"
              fill="none"
              stroke="#6b6b8a"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              style={{ margin: "0 auto 6px" }}
            >
              <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" />
            </svg>
            <div style={{ fontSize: 11, color: "#6b6b8a", lineHeight: 1.5 }}>
              Drop CSV files
              <br />
              or click to upload
            </div>
            <input
              ref={fileRef}
              type="file"
              accept=".csv,.txt"
              multiple
              style={{ display: "none" }}
              onChange={(e: ChangeEvent<HTMLInputElement>) =>
                Array.from(e.target.files || []).forEach(processFile)
              }
            />
          </div>

          {/* manual table name */}
          <div style={{ display: "flex", gap: 6 }}>
            <input
              placeholder="table_name"
              value={manualTableName}
              onChange={(e) => setManualTableName(e.target.value)}
              onKeyDown={(e: KeyboardEvent) =>
                e.key === "Enter" && addManualTable()
              }
              style={{
                flex: 1,
                background: "#13131f",
                border: "1px solid #2a2a3e",
                color: "#c0c0d8",
                padding: "6px 10px",
                borderRadius: 6,
                fontSize: 11,
                fontFamily: "inherit",
              }}
            />
            <button
              onClick={addManualTable}
              style={{
                background: "#1e1e3a",
                border: "1px solid #3a3a5e",
                color: "#9090c0",
                padding: "6px 10px",
                borderRadius: 6,
                cursor: "pointer",
                fontSize: 13,
              }}
            >
              +
            </button>
          </div>

          {/* table list */}
          {tables.length === 0 && (
            <div
              style={{
                fontSize: 11,
                color: "#3a3a5a",
                textAlign: "center",
                marginTop: 8,
              }}
            >
              No tables yet
            </div>
          )}
          {tables.map((t) => (
            <div
              key={t.name}
              style={{
                background: "#13131f",
                border: "1px solid #2a2a3e",
                borderRadius: 8,
                padding: "10px 12px",
              }}
            >
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                }}
              >
                <span
                  style={{ fontSize: 12, color: "#a0a0c8", fontWeight: 600 }}
                >
                  {t.name}
                </span>
                <button
                  onClick={() => removeTable(t.name)}
                  style={{
                    background: "none",
                    border: "none",
                    color: "#4a4a6a",
                    cursor: "pointer",
                    fontSize: 14,
                    lineHeight: 1,
                    padding: 0,
                  }}
                >
                  &times;
                </button>
              </div>
              {t.columns.length > 0 && (
                <div style={{ marginTop: 6 }}>
                  {t.columns.slice(0, 5).map((col, i) => {
                    const vals = t.rows.map((r) => r[i] || "");
                    const type = inferType(vals);
                    return (
                      <div
                        key={col}
                        style={{
                          fontSize: 10,
                          color: "#5a5a7a",
                          display: "flex",
                          justifyContent: "space-between",
                          padding: "1px 0",
                        }}
                      >
                        <span style={{ color: "#7070a0" }}>{col}</span>
                        <span style={{ color: "#3a5a8a" }}>{type}</span>
                      </div>
                    );
                  })}
                  {t.columns.length > 5 && (
                    <div
                      style={{ fontSize: 10, color: "#3a3a5a", marginTop: 2 }}
                    >
                      +{t.columns.length - 5} more
                    </div>
                  )}
                </div>
              )}
              {t.source === "manual" && t.columns.length === 0 && (
                <div
                  style={{ fontSize: 10, color: "#3a3a5a", marginTop: 4 }}
                >
                  manual reference
                </div>
              )}
            </div>
          ))}
        </aside>

        {/* main panel */}
        <main
          style={{
            flex: 1,
            display: "flex",
            flexDirection: "column",
            overflow: "hidden",
          }}
        >
          {/* conversation */}
          <div
            style={{
              flex: 1,
              overflowY: "auto",
              padding: "24px 32px",
              display: "flex",
              flexDirection: "column",
              gap: 24,
            }}
          >
            {messages.length === 0 && (
              <div
                style={{
                  flex: 1,
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  justifyContent: "center",
                  color: "#3a3a5a",
                  textAlign: "center",
                  gap: 12,
                }}
              >
                <svg
                  width="48"
                  height="48"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="#3a3a5a"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />
                </svg>
                <div style={{ fontSize: 13, lineHeight: 1.7 }}>
                  Upload CSV tables in the sidebar
                  <br />
                  then describe what you need in plain English
                </div>
                <div
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    gap: 6,
                    marginTop: 8,
                    background: "#0d0d16",
                    border: "1px solid #1e1e2e",
                    borderRadius: 8,
                    padding: "12px 20px",
                  }}
                >
                  {EXAMPLES.map((ex) => (
                    <div
                      key={ex}
                      onClick={() => setQuery(ex)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => e.key === "Enter" && setQuery(ex)}
                      style={{
                        fontSize: 11,
                        color: "#5a5a8a",
                        cursor: "pointer",
                        padding: "4px 0",
                        transition: "color 0.15s",
                      }}
                      onMouseEnter={(e) =>
                        ((e.target as HTMLElement).style.color = "#9090c8")
                      }
                      onMouseLeave={(e) =>
                        ((e.target as HTMLElement).style.color = "#5a5a8a")
                      }
                    >
                      &rarr; {ex}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {messages.map((m, i) => (
              <div
                key={i}
                style={{ display: "flex", flexDirection: "column", gap: 8 }}
              >
                {/* user bubble */}
                <div style={{ display: "flex", justifyContent: "flex-end" }}>
                  <div
                    style={{
                      background: "#1a1a2e",
                      border: "1px solid #2a2a4e",
                      borderRadius: "10px 10px 2px 10px",
                      padding: "10px 14px",
                      maxWidth: "70%",
                      fontSize: 13,
                      color: "#c0c0e0",
                      lineHeight: 1.5,
                    }}
                  >
                    {m.nl}
                  </div>
                </div>

                {/* sql block */}
                <div
                  style={{
                    background: "#0d1117",
                    border: "1px solid #1e2a3e",
                    borderRadius: "2px 10px 10px 10px",
                    overflow: "hidden",
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      padding: "8px 14px",
                      borderBottom: "1px solid #1e2a3e",
                      background: "#0a0e14",
                    }}
                  >
                    <span
                      style={{
                        fontSize: 10,
                        color: "#3a6a9a",
                        letterSpacing: "0.08em",
                        fontWeight: 600,
                      }}
                    >
                      {dialect.toUpperCase()} &middot; QUERY {i + 1}
                    </span>
                    <button
                      onClick={() => copySQL(m.sql)}
                      style={{
                        background: "#1a2a3a",
                        border: "1px solid #2a4a6a",
                        color: "#6090b0",
                        padding: "3px 10px",
                        borderRadius: 4,
                        fontSize: 10,
                        cursor: "pointer",
                        fontFamily: "inherit",
                        letterSpacing: "0.04em",
                      }}
                    >
                      COPY
                    </button>
                  </div>
                  <pre
                    style={{
                      margin: 0,
                      padding: "16px 20px",
                      fontSize: 12,
                      lineHeight: 1.7,
                      overflowX: "auto",
                      color: "#a0c8e0",
                      whiteSpace: "pre-wrap",
                      wordBreak: "break-word",
                    }}
                  >
                    {colorizeSQL(m.sql)}
                  </pre>
                </div>
              </div>
            ))}

            {loading && (
              <div style={{ display: "flex", justifyContent: "flex-start" }}>
                <div
                  style={{
                    background: "#0d1117",
                    border: "1px solid #1e2a3e",
                    borderRadius: 10,
                    padding: "12px 20px",
                    fontSize: 12,
                    color: "#3a6a9a",
                    display: "flex",
                    alignItems: "center",
                    gap: 10,
                  }}
                >
                  <Spinner /> Generating {dialect} query...
                </div>
              </div>
            )}
          </div>

          {/* error */}
          {error && (
            <div
              role="alert"
              style={{
                margin: "0 32px 8px",
                background: "#1a0a0a",
                border: "1px solid #5a1a1a",
                borderRadius: 6,
                padding: "8px 14px",
                fontSize: 11,
                color: "#c06060",
              }}
            >
              {error}
            </div>
          )}

          {/* input bar */}
          <div
            style={{
              borderTop: "1px solid #1e1e2e",
              padding: "16px 32px",
              display: "flex",
              gap: 10,
              alignItems: "flex-end",
              background: "#0d0d16",
            }}
          >
            <textarea
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  generate();
                }
              }}
              placeholder="Describe what you need in plain English... (Enter to generate, Shift+Enter for newline)"
              style={{
                flex: 1,
                background: "#13131f",
                border: "1px solid #2a2a3e",
                color: "#d0d0e8",
                padding: "12px 14px",
                borderRadius: 8,
                fontSize: 13,
                fontFamily: "inherit",
                resize: "none",
                lineHeight: 1.5,
                minHeight: 48,
                maxHeight: 120,
                outline: "none",
              }}
              rows={2}
            />
            <div
              style={{ display: "flex", flexDirection: "column", gap: 6 }}
            >
              <button
                onClick={generate}
                disabled={loading || !query.trim()}
                style={{
                  background:
                    loading
                      ? "#1a1a2e"
                      : "linear-gradient(135deg, #7c3aed, #2563eb)",
                  border: "none",
                  color: loading ? "#4a4a6a" : "#fff",
                  padding: "12px 20px",
                  borderRadius: 8,
                  cursor: loading ? "not-allowed" : "pointer",
                  fontSize: 12,
                  fontFamily: "inherit",
                  fontWeight: 700,
                  letterSpacing: "0.06em",
                  whiteSpace: "nowrap",
                  transition: "opacity 0.2s",
                }}
              >
                {loading ? "..." : "GENERATE"}
              </button>
              {messages.length > 0 && (
                <button
                  onClick={clearAll}
                  style={{
                    background: "none",
                    border: "1px solid #2a2a3e",
                    color: "#4a4a6a",
                    padding: "6px 10px",
                    borderRadius: 8,
                    cursor: "pointer",
                    fontSize: 10,
                    fontFamily: "inherit",
                    letterSpacing: "0.06em",
                  }}
                >
                  CLEAR
                </button>
              )}
            </div>
          </div>
        </main>
      </div>
    </div>
  );
}

// ── SQL syntax highlighting ──────────────────────────────────────────────────

const SQL_KEYWORDS =
  /\b(SELECT|FROM|WHERE|JOIN|LEFT|RIGHT|INNER|OUTER|FULL|ON|GROUP BY|ORDER BY|HAVING|LIMIT|OFFSET|INSERT|INTO|VALUES|UPDATE|SET|DELETE|CREATE|TABLE|INDEX|AS|AND|OR|NOT|IN|IS|NULL|BETWEEN|LIKE|DISTINCT|COUNT|SUM|AVG|MIN|MAX|CASE|WHEN|THEN|ELSE|END|WITH|UNION|ALL|EXISTS|BY|ASC|DESC|COALESCE|CAST|OVER|PARTITION|ROW_NUMBER|RANK|DENSE_RANK)\b/gi;

function colorizeSQL(sql: string): ReactNode[] {
  const lines = sql.split("\n");
  return lines.map((line, li) => {
    const parts: ReactNode[] = [];
    let last = 0;
    const re = new RegExp(SQL_KEYWORDS.source, "gi");
    let m: RegExpExecArray | null;
    while ((m = re.exec(line)) !== null) {
      if (m.index > last)
        parts.push(
          <span key={`t${li}-${last}`}>{line.slice(last, m.index)}</span>
        );
      parts.push(
        <span
          key={`k${li}-${m.index}`}
          style={{ color: "#569cd6", fontWeight: 600 }}
        >
          {m[0]}
        </span>
      );
      last = m.index + m[0].length;
    }
    if (last < line.length)
      parts.push(<span key={`t${li}-end`}>{line.slice(last)}</span>);

    // comment coloring
    const finalParts: ReactNode[] = [];
    parts.forEach((part, pi) => {
      if (
        typeof part === "object" &&
        part !== null &&
        "props" in part &&
        typeof (part as { props: { children: unknown } }).props.children ===
          "string"
      ) {
        const text = (part as { props: { children: string } }).props.children;
        if (text.includes("--")) {
          const idx = text.indexOf("--");
          finalParts.push(
            <span key={`pre-${li}-${pi}`}>{text.slice(0, idx)}</span>,
            <span
              key={`com-${li}-${pi}`}
              style={{ color: "#6a9955", fontStyle: "italic" }}
            >
              {text.slice(idx)}
            </span>
          );
          return;
        }
      }
      finalParts.push(part);
    });

    return (
      <span key={`line-${li}`}>
        {finalParts}
        {li < lines.length - 1 ? "\n" : ""}
      </span>
    );
  });
}

function Spinner() {
  return (
    <span
      style={{
        display: "inline-block",
        width: 12,
        height: 12,
        border: "2px solid #1e3a5a",
        borderTopColor: "#3a6a9a",
        borderRadius: "50%",
        animation: "spin 0.7s linear infinite",
      }}
    >
      <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
    </span>
  );
}
