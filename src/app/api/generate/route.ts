import Anthropic from "@anthropic-ai/sdk";
import { NextRequest, NextResponse } from "next/server";

const client = new Anthropic();

interface Message {
  role: "user" | "assistant";
  content: string;
}

interface GenerateRequest {
  messages: Message[];
  dialect: string;
}

export async function POST(req: NextRequest) {
  const { messages, dialect }: GenerateRequest = await req.json();

  if (!messages?.length || !dialect) {
    return NextResponse.json(
      { error: "Missing messages or dialect" },
      { status: 400 }
    );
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
