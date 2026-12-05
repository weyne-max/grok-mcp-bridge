import test from "node:test";
import assert from "node:assert/strict";
import { GrokMcpServer } from "../src/server.mjs";

test("MCP initialize and tools/list adhere to JSON-RPC 2.0 spec", async () => {
  const srv = new GrokMcpServer({ apiKey: "xai-test" });
  const init = await srv.handleRpc({ jsonrpc: "2.0", id: 1, method: "initialize" });
  assert.equal(init.result.serverInfo.name, "grok-mcp-bridge");

  const list = await srv.handleRpc({ jsonrpc: "2.0", id: 2, method: "tools/list" });
  assert.equal(list.result.tools.length, 2);
  assert.equal(list.result.tools[0].name, "grok_review_diff");
});

test("grok_review_diff forwards diff audit to xAI endpoint", async () => {
  const srv = new GrokMcpServer({
    apiKey: "xai-test",
    fetchImpl: async (_url, opts) => {
      const payload = JSON.parse(opts.body);
      assert.equal(payload.model, "grok-4-latest");
      return {
        ok: true,
        json: async () => ({
          choices: [{ message: { content: "P1: Missing transaction lock on balance update." } }],
        }),
      };
    },
  });

  const call = await srv.handleRpc({
    jsonrpc: "2.0",
    id: 3,
    method: "tools/call",
    params: { name: "grok_review_diff", arguments: { diff: "+ UPDATE accounts SET balance = balance - 10;" } },
  });
  assert.equal(call.result.isError, false);
  assert.match(call.result.content[0].text, /Missing transaction lock/);
});
