import test from "node:test"
import assert from "node:assert/strict"
import { createClient, quotaInfo } from "../src/comate-client.mjs"
import { handleChatCompletions } from "../src/handler.mjs"
import { createSessionStore } from "../src/sessions.mjs"

const json = (data) => new Response(JSON.stringify(data), { headers: { "content-type": "application/json" } })
const sse = (events) =>
  new Response(events.map((ev) => `data: ${JSON.stringify({ content: ev })}\n\n`).join(""), {
    headers: { "content-type": "text/event-stream" },
  })
const answer = (delta) => ({ type: "ANSWER", detail: { delta } })
const quota = (detail = {}) => ({ type: "QUOTA_EXCEED", detail })

function backend({ autoModel = "", execute = () => [answer("ok")] } = {}) {
  const log = { checks: 0, conversations: 0, bodies: [] }
  const fetchImpl = async (url, init) => {
    const u = String(url)
    if (u.includes("/models/available")) return json({ status: "OK", data: [{ modelId: "glm", displayName: "GLM", ratio: "1x" }] })
    if (u.includes("/info/autoModelCheck")) {
      log.checks++
      return json({ status: "OK", data: autoModel ? { autoModel, userActions: null } : null })
    }
    if (u.endsWith("/v2/conversation")) return json({ code: 200, data: { id: `c${++log.conversations}` } })
    if (u.endsWith("/v2/task")) return json({ code: 200, data: { taskId: `t${log.conversations}` } })
    if (u.endsWith("/v2/execute")) {
      const body = JSON.parse(init.body)
      log.bodies.push(body)
      return sse(execute(body))
    }
    throw new Error(`Unexpected url: ${u}`)
  }
  return { log, fetchImpl }
}

const ask = (fetchImpl, body, options, extra) =>
  handleChatCompletions({
    body: { messages: [{ role: "user", content: "hi" }], ...body },
    license: "lic-1234",
    options,
    fetchImpl,
    ...extra,
  })

test("Auto-Free is always listed next to the account's models", async () => {
  const { log, fetchImpl } = backend()
  const list = await createClient({ license: "lic-1234", fetchImpl }).listModelsWithAutoFree()
  assert.deepEqual(list.map((m) => m.modelId), ["glm", "auto-free"])
  assert.equal(log.checks, 0)
})

test("quotaInfo reads object and string payloads", () => {
  const userActions = JSON.stringify({ cards: [{ message: "额度已用尽" }] })
  assert.deepEqual(quotaInfo({ autoModel: "free_1", userActions }), { autoModel: "free_1", notice: "额度已用尽" })
  assert.deepEqual(quotaInfo(JSON.stringify({ autoModel: "free_1" })), { autoModel: "free_1", notice: "" })
  assert.deepEqual(quotaInfo(null), { autoModel: "", notice: "" })
})

test("choosing auto-free sends the server-issued model id", async () => {
  const { log, fetchImpl } = backend({ autoModel: "free_1" })
  const res = await ask(fetchImpl, { model: "auto-free" })
  assert.equal(res.status, 200)
  assert.equal(log.bodies[0].modelKey, "free_1")
})

test("choosing auto-free while the server does not offer it explains why and sends nothing", async () => {
  const { log, fetchImpl } = backend()
  const res = await ask(fetchImpl, { model: "auto-free", stream: true })
  assert.equal(res.status, 503)
  assert.match((await res.json()).error.message, /积分还没用完.*本小时/)
  assert.equal(log.bodies.length, 0)
})

test("quota error stays an error by default and points to Auto-Free", async () => {
  const { log, fetchImpl } = backend({ execute: () => [quota({ autoModel: "free_1" })] })
  const res = await ask(fetchImpl, { model: "glm" })
  assert.equal(res.status, 429)
  assert.match((await res.json()).error.message, /Auto-Free/)
  assert.equal(log.bodies.length, 1)
})

for (const stream of [false, true]) {
  test(`fallback option switches to Auto-Free and reports it (stream=${stream})`, async () => {
    const { log, fetchImpl } = backend({
      autoModel: "free_1",
      execute: (b) => (b.modelKey === "free_1" ? [answer("free answer")] : [quota()]),
    })
    const res = await ask(fetchImpl, { model: "glm", stream }, { autoFreeFallback: true })
    assert.equal(res.status, 200)
    const text = await res.text()
    assert.match(text, /free answer/)
    assert.match(text, /"model":"auto-free"/)
    assert.doesNotMatch(text, /"model":"glm"/)
    assert.deepEqual(log.bodies.map((b) => b.modelKey), ["glm", "free_1"])
    assert.equal(log.checks, 1)
  })
}

test("fallback from a reused session replays the whole conversation", async () => {
  let broke = false
  const { log, fetchImpl } = backend({
    autoModel: "free_1",
    execute: (b) => (b.modelKey === "free_1" ? [answer("free")] : broke ? [quota()] : [answer("first")]),
  })
  const sessions = createSessionStore()
  await ask(fetchImpl, { model: "glm" }, {}, { sessions })
  broke = true
  const messages = [
    { role: "user", content: "hi" },
    { role: "assistant", content: "first" },
    { role: "user", content: "next" },
  ]
  const res = await ask(fetchImpl, { model: "glm", messages }, { autoFreeFallback: true }, { sessions })
  assert.equal((await res.json()).choices[0].message.content, "free")
  assert.equal(log.conversations, 2)
  assert.match(log.bodies[2].query, /first/)
})

test("no switch without a free model, after partial output, or when Auto-Free itself is used up", async () => {
  const none = backend({ execute: () => [quota()] })
  assert.equal((await ask(none.fetchImpl, { model: "glm" }, { autoFreeFallback: true })).status, 429)
  assert.equal(none.log.bodies.length, 1)

  const partial = backend({ autoModel: "free_1", execute: () => [answer("half"), quota()] })
  assert.equal((await ask(partial.fetchImpl, { model: "glm" }, { autoFreeFallback: true })).status, 429)
  assert.equal(partial.log.bodies.length, 1)

  const spent = backend({ autoModel: "free_1", execute: () => [quota({ autoModel: "free_1" })] })
  const res = await ask(spent.fetchImpl, { model: "auto-free" }, { autoFreeFallback: true })
  assert.equal(res.status, 429)
  assert.match((await res.json()).error.message, /每小时有免费限额/)
  assert.equal(spent.log.bodies.length, 1)
})

const weather = { type: "function", function: { name: "get_weather", parameters: { type: "object", properties: { city: { type: "string" } } } } }
const xmlCall = (inner) => answer(`<tool_call_call id="call_abc123" name="get_weather">${inner}</tool_call_call>`)

test("nested tool arguments are unwrapped, unless the tool defines that field", async () => {
  const nested = '<arguments>{"arguments":{"city":"北京"}}</arguments>'
  const { fetchImpl } = backend({ autoModel: "free_1", execute: () => [xmlCall(nested)] })
  const args = async (tool) => {
    const res = await ask(fetchImpl, { model: "auto-free", tools: [tool] })
    return JSON.parse((await res.json()).choices[0].message.tool_calls[0].function.arguments)
  }
  assert.deepEqual(await args(weather), { city: "北京" })
  const own = { type: "function", function: { name: "get_weather", parameters: { type: "object", properties: { arguments: { type: "object" } } } } }
  assert.deepEqual(await args(own), { arguments: { city: "北京" } })
})

test("repeated tool call ids get replaced within a reply and across turns", async () => {
  const call = xmlCall('<arguments>{"city":"北京"}</arguments>')
  const { fetchImpl } = backend({ autoModel: "free_1", execute: () => [call, call] })
  const first = await (await ask(fetchImpl, { model: "auto-free", tools: [weather] })).json()
  const ids = first.choices[0].message.tool_calls.map((c) => c.id)
  assert.equal(ids[0], "call_abc123")
  assert.equal(new Set(ids).size, 2)

  const messages = [
    { role: "user", content: "hi" },
    first.choices[0].message,
    ...ids.map((id) => ({ role: "tool", tool_call_id: id, content: "晴" })),
  ]
  const second = await (await ask(fetchImpl, { model: "auto-free", tools: [weather], messages })).json()
  for (const c of second.choices[0].message.tool_calls) assert.ok(!ids.includes(c.id))
})
