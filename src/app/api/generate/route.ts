import Anthropic from "@anthropic-ai/sdk";
import { NextRequest, NextResponse } from "next/server";

const client = new Anthropic();

const VALID_DIALECTS = new Set([
  "PostgreSQL",
  "MySQL",
  "SQLite",
  "BigQuery",
  "Snowflake",
  "SQL Server",
  "DuckDB",
]);

const MAX_MESSAGES = 20;
const MAX_CONTENT_LENGTH = 10_000;

// Simple in-memory rate limiter (per-IP, resets on deploy)
const rateLimitMap = new Map<string, { count: number; resetAt: number }>();
const RATE_LIMIT = 20;
const RATE_WINDOW_MS = 60_000;

function isRateLimited(ip: string): boolean {
  const now = Date.now();
  const entry = rateLimitMap.get(ip);

  if (!entry || now > entry.resetAt) {
    rateLimitMap.set(ip, { count: 1, resetAt: now + RATE_WINDOW_MS });
    return false;
  }

  if (entry.count >= RATE_LIMIT) return true;

  rateLimitMap.set(ip, { count: entry.count + 1, resetAt: entry.resetAt });
  return false;
}

interface Message {
  role: "user" | "assistant";
  content: string;
}

interface GenerateRequest {
  messages: Message[];
  dialect: string;
}

export async function POST(req: NextRequest) {
  const ip = req.headers.get("x-forwarded-for") ?? req.headers.get("x-real-ip") ?? "unknown";

  if (isRateLimited(ip)) {
    return NextResponse.json(
      { error: "Rate limit exceeded. Try again in a minute." },
      { status: 429 }
    );
  }

  let body: GenerateRequest;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const { messages, dialect } = body;

  if (!messages?.length || !dialect) {
    return NextResponse.json(
      { error: "Missing messages or dialect" },
      { status: 400 }
    );
  }

  if (!VALID_DIALECTS.has(dialect)) {
    return NextResponse.json(
      { error: "Invalid dialect" },
      { status: 400 }
    );
  }

  if (messages.length > MAX_MESSAGES) {
    return NextResponse.json(
      { error: "Too many messages in conversation" },
      { status: 400 }
    );
  }

  const validRoles = new Set(["user", "assistant"]);
  for (const msg of messages) {
    if (!validRoles.has(msg.role) || typeof msg.content !== "string") {
      return NextResponse.json(
        { error: "Invalid message format" },
        { status: 400 }
      );
    }
    if (msg.content.length > MAX_CONTENT_LENGTH) {
      return NextResponse.json(
        { error: "Message content too long" },
        { status: 400 }
      );
    }
  }

  try {
    const response = await client.messages.create({
      model: "claude-sonnet-4-20250514",
      max_tokens: 1000,
      system: `You are an expert SQL engineer. Given a database schema and a natural language request, produce clean, well-commented ${dialect} SQL.

Rules:
- Output ONLY the SQL query, no prose before or after
- Add brief inline comments for non-obvious logic
- Use proper ${dialect} syntax and functions
- For multi-table queries, use explicit JOINs with table aliases
- If the request is ambiguous, choose the most reasonable interpretation
- Never include markdown fences or backticks`,
      messages,
    });

    const sql =
      response.content[0].type === "text"
        ? response.content[0].text.trim()
        : "-- No output";

    return NextResponse.json({ sql });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
