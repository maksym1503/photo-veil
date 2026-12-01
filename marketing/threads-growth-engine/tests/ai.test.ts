import { test } from "node:test";
import assert from "node:assert/strict";
import { environment, active } from "./helpers";
import { paidCompletion, provider, generate } from "../src/ai";
import { run, one } from "../src/types";
test("AI disabled, missing price or unpriced model makes zero generation calls", async () => {
  const { env } = environment();
  let called = 0;
  const p = {
    async complete() {
      called++;
      return { text: "{}", input: 10, output: 10 };
    },
  };
  await assert.rejects(
    () => paidCompletion(env, "test", "system", "prompt", p),
    /ai_disabled/,
  );
  await active(env);
  env.AI_ENABLED = "true";
  env.AI_INPUT_MICROS_PER_MILLION = "0";
  await assert.rejects(
    () => paidCompletion(env, "test", "system", "prompt", p),
    /ai_pricing/,
  );
  env.AI_INPUT_MICROS_PER_MILLION = "1000000";
  await run(
    env,
    "UPDATE settings SET value=json_set(value,'$.model','costlier-model')",
  );
  await assert.rejects(
    () => paidCompletion(env, "test", "system", "prompt", p),
    /ai_pricing/,
  );
  assert.equal(called, 0);
});
test("atomic reservation enforces concurrent daily cap and retains unknown request costs", async () => {
  const { env } = environment();
  await active(env);
  env.AI_ENABLED = "true";
  await run(
    env,
    "UPDATE settings SET value=json_set(value,'$.monthlyBudgetMicros',1000000)",
  );
  let called = 0;
  const p = {
    async complete() {
      called++;
      throw Error("unknown outcome");
    },
  };
  const outcomes = await Promise.allSettled([
    paidCompletion(env, "test", "system", "prompt", p),
    paidCompletion(env, "test", "system", "prompt", p),
  ]);
  assert.ok(outcomes.every((x) => x.status === "rejected"));
  assert.equal(called, 1);
  const usage = await one<any>(env, "SELECT * FROM ai_usage");
  assert.equal(usage.actual_micros, null);
  assert.equal(usage.reserved_micros, 100000);
});
test("successful generation settles reported tokens and cost", async () => {
  const { env } = environment();
  await active(env);
  env.AI_ENABLED = "true";
  const result = await paidCompletion(env, "test", "system", "prompt", {
    async complete() {
      return { text: '{"text":"sample"}', input: 100, output: 50 };
    },
  });
  assert.equal(result.model, "test-model");
  const row = await one<any>(env, "SELECT * FROM ai_usage");
  assert.equal(row.actual_micros, 150);
  assert.equal(row.input_tokens, 100);
});
test("OpenAI adapter uses Responses API store=false and Anthropic uses official Messages API", async () => {
  for (const name of ["openai", "anthropic"]) {
    const { env } = environment();
    env.LLM_PROVIDER = name;
    env.OPENAI_API_KEY = "mock";
    env.ANTHROPIC_API_KEY = "mock";
    let url = "",
      body: any;
    const p = provider(env, (async (u: any, init: any) => {
      url = String(u);
      body = JSON.parse(init.body);
      return new Response(
        JSON.stringify(
          name === "openai"
            ? {
                output: [{ content: [{ type: "output_text", text: "{}" }] }],
                usage: { input_tokens: 10, output_tokens: 5 },
              }
            : {
                content: [{ type: "text", text: "{}" }],
                usage: { input_tokens: 10, output_tokens: 5 },
              },
        ),
      );
    }) as typeof fetch);
    const out = await p.complete("test", "system", "prompt", 1800);
    assert.equal(out.input, 10);
    assert.equal(out.output, 5);
    if (name === "openai") {
      assert.equal(url, "https://api.openai.com/v1/responses");
      assert.equal(body.store, false);
    } else assert.equal(url, "https://api.anthropic.com/v1/messages");
  }
});
test("candidate pipeline rejects first bad candidate and persists best as unapproved draft", async () => {
  const { env } = environment();
  env.OPENAI_API_KEY = "mock";
  await active(env);
  env.AI_ENABLED = "true";
  await run(
    env,
    "UPDATE settings SET value=json_set(value,'$.dailyVolume',1,'$.linkTarget',0)",
  );
  const original = globalThis.fetch;
  globalThis.fetch = (async () =>
    new Response(
      JSON.stringify({
        output: [
          {
            content: [
              {
                type: "output_text",
                text: JSON.stringify({
                  candidates: [
                    {
                      text: "Like and share this game-changer for unlimited free video editing.",
                      topic: "bad",
                      hook: "bad",
                      style: "bait",
                    },
                    {
                      text: "Check the address label before sharing a photo of that excellent new coffee maker.",
                      topic: "home deliveries",
                      hook: "checklist",
                      style: "tip",
                    },
                    {
                      text: "Before your package photo goes online, give the shipping label a quick look.",
                      topic: "home deliveries",
                      hook: "reminder",
                      style: "tip",
                    },
                  ],
                }),
              },
            ],
          },
        ],
        usage: { input_tokens: 100, output_tokens: 200 },
      }),
    )) as any;
  try {
    const result = await generate(env, 1);
    assert.equal(result.inserted, 1);
    const row = await one<any>(env, "SELECT * FROM posts");
    assert.equal(row.status, "draft");
    assert.equal(row.approved_hash, null);
    assert.match(row.text, /coffee maker/);
    assert.equal(JSON.parse(row.quality_json).alternatives.length, 3);
  } finally {
    globalThis.fetch = original;
  }
});
test("malformed autonomous critic leaves paid generated draft unapproved", async () => {
  const { env } = environment();
  await active(env);
  env.AI_ENABLED = "true";
  env.OPENAI_API_KEY = "mock";
  env.OWNER_AUTONOMOUS_APPROVAL = "test-policy";
  env.AUTO_APPROVAL_POLICY_JSON = JSON.stringify({
    version: 1,
    approvalReference: "test-policy",
    categories: ["everyday"],
    allowLinks: false,
    allowMedia: false,
    maxDaily: 1,
    minScore: 100,
  });
  await run(
    env,
    "UPDATE settings SET value=json_set(value,'$.dailyVolume',1,'$.linkTarget',0)",
  );
  let requests = 0;
  const original = globalThis.fetch;
  globalThis.fetch = (async () => {
    requests++;
    const content =
      requests === 1
        ? JSON.stringify({
            candidates: [
              {
                text: "Check the address label before sharing a photo of that excellent new coffee maker.",
                topic: "home deliveries",
                hook: "checklist",
                style: "tip",
              },
              {
                text: "Give the mail on the counter a second look before sharing a kitchen photo.",
                topic: "home photos",
                hook: "reminder",
                style: "tip",
              },
            ],
          })
        : '{"approved":"yes"}';
    return new Response(
      JSON.stringify({
        output: [{ content: [{ type: "output_text", text: content }] }],
        usage: { input_tokens: 100, output_tokens: 100 },
      }),
    );
  }) as any;
  try {
    await generate(env, 1);
    assert.equal(requests, 2);
    const p = await one<any>(env, "SELECT * FROM posts");
    assert.equal(p.status, "draft");
    assert.equal(p.approved_hash, null);
    assert.equal((await one<any>(env, "SELECT count(*) n FROM ai_usage")).n, 2);
  } finally {
    globalThis.fetch = original;
  }
});
test("critic approval path auto-approves only under an active owner policy", async () => {
  const { env } = environment();
  await active(env);
  env.AI_ENABLED = "true";
  env.OPENAI_API_KEY = "mock";
  env.OWNER_AUTONOMOUS_APPROVAL = "test-policy";
  env.AUTO_APPROVAL_POLICY_JSON = JSON.stringify({
    version: 1,
    approvalReference: "test-policy",
    categories: ["everyday"],
    allowLinks: false,
    allowMedia: false,
    maxDaily: 1,
    minScore: 100,
  });
  await run(
    env,
    "UPDATE settings SET value=json_set(value,'$.dailyVolume',1,'$.linkTarget',0)",
  );
  let requests = 0;
  const original = globalThis.fetch;
  globalThis.fetch = (async () => {
    requests++;
    const content =
      requests === 1
        ? JSON.stringify({
            candidates: [
              {
                text: "Check the address label before sharing a photo of that excellent new coffee maker.",
                topic: "home deliveries",
                hook: "checklist",
                style: "tip",
              },
              {
                text: "Give the mail on the counter a second look before sharing a kitchen photo.",
                topic: "home photos",
                hook: "reminder",
                style: "tip",
              },
            ],
          })
        : JSON.stringify({
            approved: true,
            factsSupported: true,
            originalVoice: true,
            reason: "Supported and conversational.",
          });
    return new Response(
      JSON.stringify({
        output: [{ content: [{ type: "output_text", text: content }] }],
        usage: { input_tokens: 100, output_tokens: 100 },
      }),
    );
  }) as any;
  try {
    await generate(env, 1);
    const p = await one<any>(env, "SELECT * FROM posts");
    assert.equal(requests, 2);
    assert.equal(p.status, "approved");
    assert.ok(p.approved_hash);
    assert.equal(JSON.parse(p.quality_json).approval.kind, "policy");
  } finally {
    globalThis.fetch = original;
  }
});
