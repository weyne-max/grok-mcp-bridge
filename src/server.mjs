const XAI_ENDPOINT = "https://api.x.ai/v1/chat/completions";

export const MCP_TOOLS = [
  {
    name: "grok_review_diff",
    description: "Run an independent architectural, concurrency, and security audit on a git diff using xAI Grok models.",
    inputSchema: {
      type: "object",
      properties: {
        diff: { type: "string", description: "Unified git diff to audit" },
        focus: { type: "string", description: "Optional audit focus (security, race-conditions, schema-safety)" },
        model: { type: "string", description: "xAI model identifier (defaults to grok-4-latest)" },
      },
      required: ["diff"],
    },
  },
  {
    name: "grok_reason_architecture",
    description: "Query xAI Grok for trade-off analysis on distributed systems, database migrations, or multi-agent workflows.",
    inputSchema: {
      type: "object",
      properties: {
        problem: { type: "string", description: "Engineering design problem and constraints" },
        model: { type: "string", description: "xAI model identifier (defaults to grok-4-latest)" },
      },
      required: ["problem"],
    },
  },
];

export class GrokMcpServer {
  constructor({ apiKey = process.env.XAI_API_KEY, fetchImpl = globalThis.fetch } = {}) {
    this.apiKey = apiKey;
    this.fetchImpl = fetchImpl;
  }

  async callGrok(systemPrompt, userPrompt, model = "grok-4-latest") {
    if (!this.apiKey) {
      throw new Error("XAI_API_KEY environment variable is not set.");
    }
    const res = await this.fetchImpl(XAI_ENDPOINT, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0.1,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
      }),
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      throw new Error(`xAI API error (${res.status}): ${errText.slice(0, 300)}`);
    }
    const data = await res.json();
    return data.choices?.[0]?.message?.content || "";
  }

  async handleRpc(request) {
    const { jsonrpc = "2.0", id, method, params = {} } = request || {};

    if (method === "notifications/initialized") {
      return null;
    }

    if (method === "initialize") {
      return {
        jsonrpc,
        id,
        result: {
          protocolVersion: "2024-11-05",
          capabilities: { tools: {} },
          serverInfo: { name: "grok-mcp-bridge", version: "0.1.4" },
        },
      };
    }

    if (method === "tools/list") {
      return {
        jsonrpc,
        id,
        result: { tools: MCP_TOOLS },
      };
    }

    if (method === "tools/call") {
      const toolName = params.name;
      const args = params.arguments || {};
      try {
        if (toolName === "grok_review_diff") {
          const focusNote = args.focus ? `Focus area: ${args.focus}.` : "";
          const text = await this.callGrok(
            `You are a principal systems & security engineer auditing production diffs. Report concrete bugs, edge cases, and severity levels concisely. ${focusNote}`,
            args.diff || "",
            args.model || "grok-4-latest"
          );
          return {
            jsonrpc,
            id,
            result: { content: [{ type: "text", text }], isError: false },
          };
        }

        if (toolName === "grok_reason_architecture") {
          const text = await this.callGrok(
            "You are a principal distributed-systems architect. Provide concrete trade-offs, failure modes, and a recommended path.",
            args.problem || "",
            args.model || "grok-4-latest"
          );
          return {
            jsonrpc,
            id,
            result: { content: [{ type: "text", text }], isError: false },
          };
        }

        return {
          jsonrpc,
          id,
          error: { code: -32601, message: `Unknown tool: ${toolName}` },
        };
      } catch (err) {
        return {
          jsonrpc,
          id,
          result: {
            content: [{ type: "text", text: `Error: ${err.message}` }],
            isError: true,
          },
        };
      }
    }

    return {
      jsonrpc,
      id,
      error: { code: -32601, message: `Method not found: ${method}` },
    };
  }
}
