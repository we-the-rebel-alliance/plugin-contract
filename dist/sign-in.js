// @we-the-rebel-alliance/plugin-contract 0.0.0-beta.10. Built by scripts/build.mjs; do not edit.
import {
  traceHeaders
} from "./chunks/chunk-ALI2RBX3.js";
import "./chunks/chunk-C5DS65IR.js";

// src/sign-in/methods.ts
var plain = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
var DEVICE_CODE = /\b([A-Z0-9]{4,}-[A-Z0-9]{4,})\b/u;
function deviceCode(instructions) {
  return DEVICE_CODE.exec(instructions)?.[1];
}
function fieldsOf(value) {
  if (!Array.isArray(value)) return [];
  return value.filter((field) => plain(field) && typeof field["key"] === "string");
}
function signInMethod(value) {
  if (!plain(value)) return void 0;
  const type = value["type"];
  if (type === "oauth") {
    const id = value["id"];
    const label = value["label"];
    if (typeof id !== "string" || id === "" || typeof label !== "string") return void 0;
    return { id, type, label, form: fieldsOf(value["form"]) };
  }
  if (type === "key") {
    const label = value["label"];
    return { id: "key", type, label: typeof label === "string" && label !== "" ? label : "API key", form: fieldsOf(value["form"]) };
  }
  return void 0;
}
function orderMethods(methods) {
  return [...methods.filter((method) => method.type !== "key"), ...methods.filter((method) => method.type === "key")];
}

// src/sign-in/client.ts
var plain2 = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
var DEFAULT_INTERVAL_MS = 500;
var DEFAULT_ATTEMPT_MS = 10 * 60 * 1e3;
var MAX_MESSAGE = 500;
var defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
function safeText(value) {
  const line = value.replace(/[\u0000-\u001f\u007f]+/gu, " ").replace(/\s+/gu, " ").trim();
  return line.length <= MAX_MESSAGE ? line : `${line.slice(0, MAX_MESSAGE - 1)}\u2026`;
}
function messageOf(body) {
  if (typeof body === "string" && body.trim() !== "") return safeText(body);
  if (!plain2(body)) return void 0;
  if (typeof body["message"] === "string" && body["message"].trim() !== "") return safeText(body["message"]);
  if (plain2(body["error"]) && typeof body["error"]["message"] === "string" && body["error"]["message"].trim() !== "") {
    return safeText(body["error"]["message"]);
  }
  if (typeof body["_tag"] === "string" && body["_tag"] !== "") return safeText(body["_tag"]);
  return void 0;
}
function failure(reason, what, next) {
  const sentence = what.replace(/[.\s]+$/u, "");
  return { ok: false, reason, message: `${reason}: ${sentence}. Next step: ${next}`, next };
}
function refused(what, next) {
  return failure("refused", what, next);
}
function endpoint(options, path) {
  const base = options.url.replace(/\/+$/u, "");
  try {
    const url = new URL(`${base}${path}`);
    if (options.directory !== void 0) url.searchParams.set("location[directory]", options.directory);
    return url.toString();
  } catch {
    return `${base}${path}`;
  }
}
function dataOf(body) {
  return plain2(body) && "data" in body ? body["data"] : void 0;
}
async function ask(fetchImpl, url, init, signal) {
  if (signal?.aborted === true) return { refused: failure("cancelled", "the sign-in was cancelled", "Start the sign-in again.") };
  let response;
  try {
    response = await fetchImpl(url, { ...init, ...signal === void 0 ? {} : { signal } });
  } catch (error) {
    if (signal?.aborted) return { refused: failure("cancelled", "the sign-in was cancelled", "Start the sign-in again.") };
    const detail = error instanceof Error ? safeText(error.message) : "";
    return {
      refused: refused(
        detail === "" ? "OpenCode could not be reached" : `OpenCode could not be reached: ${detail}`,
        "Check that OpenCode is running and that its address is right, then try again."
      )
    };
  }
  const text = await response.text().catch(() => "");
  let body = void 0;
  if (text !== "") {
    try {
      body = JSON.parse(text);
    } catch {
      body = text;
    }
  }
  return { status: response.status, body };
}
function readData(answer) {
  if ("refused" in answer) return answer;
  if (answer.status < 200 || answer.status >= 300) {
    const said = messageOf(answer.body);
    return {
      refused: refused(
        said === void 0 ? `OpenCode answered ${answer.status}` : `OpenCode answered ${answer.status}: ${said}`,
        answer.status === 404 ? "Install or enable the plugin that owns this integration, then sign in again." : "Read OpenCode's log for the sign-in, then try again."
      )
    };
  }
  const data = dataOf(answer.body);
  if (data === void 0) {
    return {
      refused: refused(
        "OpenCode answered without a data envelope",
        "Check that this is an OpenCode 2.6.7 server, then try again."
      )
    };
  }
  return { data };
}
function timesOf(value, now) {
  if (!plain2(value)) return { createdAt: now, expiresAt: now + DEFAULT_ATTEMPT_MS };
  const created = value["created"];
  const expires = value["expires"];
  const createdAt = typeof created === "number" && Number.isFinite(created) ? created : now;
  const expiresAt = typeof expires === "number" && Number.isFinite(expires) ? expires : createdAt + DEFAULT_ATTEMPT_MS;
  return { createdAt, expiresAt };
}
function deviceCodeOf(url, instructions) {
  try {
    const code = new URL(url).searchParams.get("user_code");
    if (code !== null && code.trim() !== "") return code.trim();
  } catch {
  }
  return deviceCode(instructions);
}
function attemptOf(value, integration, now) {
  if (!plain2(value)) return void 0;
  const attemptID = value["attemptID"];
  const url = value["url"];
  const instructions = value["instructions"];
  const mode = value["mode"];
  if (typeof attemptID !== "string" || attemptID === "") return void 0;
  if (typeof url !== "string") return void 0;
  if (typeof instructions !== "string") return void 0;
  if (mode !== "auto" && mode !== "code") return void 0;
  const times = timesOf(value["time"], now);
  const device = deviceCodeOf(url, instructions);
  return {
    integration,
    attemptID,
    url,
    instructions,
    mode,
    paste: value["paste"] === true,
    createdAt: times.createdAt,
    expiresAt: times.expiresAt,
    ...device === void 0 ? {} : { deviceCode: device }
  };
}
async function statusOf(fetchImpl, options, attempt, signal) {
  const answered = await ask(
    fetchImpl,
    endpoint(options, `/api/integration/${encodeURIComponent(attempt.integration)}/connect/oauth/${encodeURIComponent(attempt.attemptID)}`),
    { method: "GET" },
    signal
  );
  if ("refused" in answered) return { status: "refused", failure: answered.refused };
  if (answered.status === 404) return { status: "missing" };
  if (answered.status < 200 || answered.status >= 300) {
    const said = messageOf(answered.body);
    return {
      status: "refused",
      failure: refused(
        said === void 0 ? `OpenCode answered ${answered.status}` : `OpenCode answered ${answered.status}: ${said}`,
        "Read OpenCode's log for the sign-in, then try again."
      )
    };
  }
  const data = dataOf(answered.body);
  if (!plain2(data)) {
    return {
      status: "refused",
      failure: refused("OpenCode answered the attempt with no status", "Update OpenCode or report this answer.")
    };
  }
  const status = data["status"];
  if (status === "pending") return { status };
  if (status === "complete") return { status };
  if (status === "expired") return { status };
  if (status === "failed") {
    const said = data["message"];
    return {
      status: "failed",
      message: typeof said === "string" && said.trim() !== "" ? safeText(said) : "OpenCode marked the sign-in failed"
    };
  }
  return {
    status: "refused",
    failure: refused("OpenCode answered an attempt status this client does not know", "Update OpenCode or report this answer.")
  };
}
function stopped(status) {
  if (status.status === "expired") {
    return failure("expired", "the sign-in attempt expired", "Start the sign-in again.");
  }
  return failure("refused", status.message, "Read OpenCode's log for the sign-in, then try again.");
}
function createSignIn(options) {
  const rawFetch = options.fetch ?? globalThis.fetch;
  const trace = traceHeaders(options);
  const fetchImpl = Object.keys(trace).length === 0 ? rawFetch : (input, init) => {
    const headers = new Headers(init?.headers);
    if (trace["traceparent"] !== void 0 && !headers.has("traceparent")) headers.set("traceparent", trace["traceparent"]);
    if (trace["tracestate"] !== void 0 && !headers.has("tracestate")) headers.set("tracestate", trace["tracestate"]);
    return rawFetch(input, { ...init, headers });
  };
  const interval = options.intervalMs ?? DEFAULT_INTERVAL_MS;
  const now = options.now ?? Date.now;
  const sleep = options.sleep ?? defaultSleep;
  const cancel = async (attempt, signal) => {
    const answered = await ask(
      fetchImpl,
      endpoint(options, `/api/integration/${encodeURIComponent(attempt.integration)}/connect/oauth/${encodeURIComponent(attempt.attemptID)}`),
      { method: "DELETE" },
      signal
    );
    if ("refused" in answered) return answered.refused;
    if (answered.status === 404 || answered.status >= 200 && answered.status < 300) return { ok: true, value: void 0 };
    const said = messageOf(answered.body);
    return refused(
      said === void 0 ? `OpenCode answered ${answered.status} when the attempt was cancelled` : `OpenCode answered ${answered.status}: ${said}`,
      "Read OpenCode's log for the sign-in, then cancel it again."
    );
  };
  const wait = async (attempt, waitOptions = {}) => {
    const signal = waitOptions.signal;
    for (; ; ) {
      if (signal?.aborted === true) {
        await cancel(attempt, void 0);
        return failure("cancelled", "the sign-in was cancelled", "Start the sign-in again.");
      }
      const status = await statusOf(fetchImpl, options, attempt, signal);
      if (status.status === "refused") {
        if (status.failure.reason === "cancelled") await cancel(attempt, void 0);
        return status.failure;
      }
      if (status.status === "complete") return { ok: true, value: "complete" };
      if (status.status === "failed" || status.status === "expired") return stopped(status);
      if (status.status === "missing") return failure("expired", "the sign-in attempt expired", "Start the sign-in again.");
      if (now() >= attempt.expiresAt) {
        await cancel(attempt, void 0);
        return failure("expired", "the sign-in attempt expired", "Start the sign-in again.");
      }
      const pause = Math.max(1, Math.min(interval, attempt.expiresAt - now()));
      await sleep(pause);
    }
  };
  return {
    async methods(integration, methodOptions = {}) {
      if (integration.trim() === "") return refused("no integration was named", "Pass the integration's id.");
      const answered = await ask(fetchImpl, endpoint(options, "/api/integration"), { method: "GET" }, methodOptions.signal);
      const read = readData(answered);
      if ("refused" in read) return read.refused;
      if (!Array.isArray(read.data)) {
        return refused("OpenCode answered the integration list with no list", "Check that this is an OpenCode 2.6.7 server, then try again.");
      }
      const found = read.data.find((entry) => plain2(entry) && entry["id"] === integration);
      if (found === void 0) {
        return failure(
          "NEEDS_SIGN_IN",
          `OpenCode lists no integration named ${integration}`,
          "Install or enable the plugin that owns this integration, then sign in again."
        );
      }
      const raw = Array.isArray(found["methods"]) ? found["methods"] : [];
      const methods = raw.map(signInMethod).filter((method) => method !== void 0);
      if (methods.length === 0) {
        return failure(
          "NEEDS_SIGN_IN",
          `${integration} offers no way to sign in`,
          "Update the plugin so that it offers OAuth or a key, then sign in again."
        );
      }
      return { ok: true, value: orderMethods(methods) };
    },
    async start(request) {
      if (request.integration.trim() === "") return refused("no integration was named", "Pass the integration's id.");
      if (request.method.type === "key") {
        const key = request.key?.trim() ?? "";
        if (key === "") return refused("the key is empty", "Paste the key first.");
        const answered2 = await ask(
          fetchImpl,
          endpoint(options, `/api/integration/${encodeURIComponent(request.integration)}/connect/key`),
          {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              key,
              ...request.answer === void 0 ? {} : { answer: request.answer },
              ...request.label === void 0 ? {} : { label: request.label }
            })
          },
          request.signal
        );
        if ("refused" in answered2) return answered2.refused;
        if (answered2.status >= 200 && answered2.status < 300) return { ok: true, value: { status: "complete" } };
        if (answered2.status === 404) {
          return failure(
            "NEEDS_SIGN_IN",
            `OpenCode lists no integration named ${request.integration}`,
            "Install or enable the plugin that owns this integration, then sign in again."
          );
        }
        const said = messageOf(answered2.body);
        return refused(
          said === void 0 ? `OpenCode answered ${answered2.status}` : `OpenCode answered ${answered2.status}: ${said}`,
          "Check the key and the form's answers, then try again."
        );
      }
      if (request.method.type !== "oauth") return refused("that method cannot start a sign-in", "Choose an OAuth or key method.");
      const answered = await ask(
        fetchImpl,
        endpoint(options, `/api/integration/${encodeURIComponent(request.integration)}/connect/oauth`),
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            methodID: request.method.id,
            ...request.answer === void 0 ? {} : { answer: request.answer },
            ...request.label === void 0 ? {} : { label: request.label }
          })
        },
        request.signal
      );
      const read = readData(answered);
      if ("refused" in read) return read.refused;
      const attempt = attemptOf(read.data, request.integration, now());
      if (attempt === void 0) {
        return refused(
          "OpenCode answered with an attempt this client does not understand",
          "Update OpenCode or report this answer."
        );
      }
      return { ok: true, value: { status: "pending", attempt } };
    },
    wait,
    async submit(attempt, code, submitOptions = {}) {
      const value = code.trim();
      if (value === "") return refused("the code is empty", "Paste the code or the address first.");
      if (attempt.mode === "auto" && !attempt.paste) {
        return refused(
          "this sign-in finishes in the browser",
          "Finish it in the browser, then wait for the attempt's status."
        );
      }
      const answered = await ask(
        fetchImpl,
        endpoint(
          options,
          `/api/integration/${encodeURIComponent(attempt.integration)}/connect/oauth/${encodeURIComponent(attempt.attemptID)}/complete`
        ),
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ code: value })
        },
        submitOptions.signal
      );
      if ("refused" in answered) return answered.refused;
      if (answered.status === 404) return failure("expired", "the sign-in attempt expired", "Start the sign-in again.");
      if (answered.status < 200 || answered.status >= 300) {
        const said = messageOf(answered.body);
        return refused(
          said === void 0 ? `OpenCode answered ${answered.status}` : `OpenCode answered ${answered.status}: ${said}`,
          attempt.mode === "auto" ? "Paste the address the browser landed on, then try again." : "Check the code, then try again."
        );
      }
      const status = await statusOf(fetchImpl, options, attempt, submitOptions.signal);
      if (status.status === "refused") {
        if (status.failure.reason === "cancelled") await cancel(attempt, void 0);
        return status.failure;
      }
      if (status.status === "complete") return { ok: true, value: "complete" };
      if (status.status === "failed") return stopped(status);
      if (status.status === "expired") return stopped(status);
      if (status.status === "missing") return attempt.mode === "code" ? { ok: true, value: "complete" } : stopped({ status: "expired" });
      return wait(attempt, submitOptions);
    },
    cancel: (attempt, cancelOptions = {}) => cancel(attempt, cancelOptions.signal)
  };
}

// src/sign-in/fake.ts
var plain3 = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
var ATTEMPT_MS = 10 * 60 * 1e3;
function json(value, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: { "content-type": "application/json" }
  });
}
function envelope(data) {
  return json({ location: { directory: "/" }, data });
}
function methodOf(integration, id) {
  return integration.methods.find((method) => method.type === "oauth" && method.id === id);
}
function fakeOpenCode(options = {}) {
  const integrations = new Map(
    (options.integrations ?? []).map((integration) => [integration.id, integration])
  );
  const held = /* @__PURE__ */ new Map();
  const calls = [];
  let nextAttempt = 0;
  const start = (integration, body) => {
    const methodID = body["methodID"];
    if (typeof methodID !== "string") return json({ message: "A method is required." }, 400);
    const method = methodOf(integration, methodID);
    if (method === void 0) return json({ message: "There is no such method." }, 404);
    const now = Date.now();
    const created = now;
    const expires = now + (method.expiresInMs ?? ATTEMPT_MS);
    const attemptID = `con_${++nextAttempt}`;
    held.set(attemptID, {
      integration: integration.id,
      attemptID,
      methodID,
      mode: method.mode ?? "auto",
      paste: method.paste === true,
      status: "pending",
      url: method.url ?? "https://example.com/sign-in",
      instructions: method.instructions ?? "Sign in in the browser.",
      createdAt: created,
      expiresAt: expires,
      ...method.code === void 0 ? {} : { code: method.code }
    });
    return envelope({
      attemptID,
      url: method.url ?? "https://example.com/sign-in",
      instructions: method.instructions ?? "Sign in in the browser.",
      mode: method.mode ?? "auto",
      ...method.paste === true ? { paste: true } : {},
      time: { created, expires }
    });
  };
  const status = (attempt) => {
    if (attempt.status === "pending" && Date.now() >= attempt.expiresAt) attempt.status = "expired";
    const time = { created: attempt.createdAt, expires: attempt.expiresAt };
    if (attempt.status === "failed") {
      return envelope({ status: attempt.status, message: attempt.message ?? "The sign-in failed.", time });
    }
    return envelope({ status: attempt.status, time });
  };
  const settleWith = (attempt, status2, message) => {
    attempt.status = status2;
    if (message !== void 0) attempt.message = message;
  };
  const complete = (attempt, body) => {
    if (attempt.status !== "pending") return new Response(null, { status: 204 });
    const code = body["code"];
    if (attempt.mode === "code") {
      if (typeof code !== "string" || code === "") {
        return json({ message: "A code is required." }, 400);
      }
      if (attempt.code !== void 0 && code !== attempt.code) {
        return json({ message: "The code is not right." }, 400);
      }
      settleWith(attempt, "complete");
      return new Response(null, { status: 204 });
    }
    if (!attempt.paste) return json({ message: "OAuth attempt already completing" }, 500);
    if (typeof code !== "string" || code === "") return json({ message: "A code is required." }, 400);
    if (attempt.code !== void 0 && code !== attempt.code) {
      return json({ message: "The pasted address is not right." }, 400);
    }
    return new Response(null, { status: 204 });
  };
  const fetchImpl = async (input, init) => {
    const request = input instanceof Request ? input : new Request(input, init);
    const url = new URL(request.url);
    const path = url.pathname;
    const method = request.method;
    const text = await request.text();
    let body = void 0;
    if (text !== "") {
      try {
        body = JSON.parse(text);
      } catch {
        body = text;
      }
    }
    calls.push({ method, path, ...body === void 0 ? {} : { body } });
    const list = /^\/api\/integration$/u.exec(path);
    if (list !== null) {
      if (method !== "GET") return json({ message: "Method not allowed." }, 405);
      return envelope(
        [...integrations.values()].map((integration) => ({
          id: integration.id,
          name: integration.name ?? integration.id,
          methods: integration.methods.map((entry) => {
            const { type } = entry;
            if (type === "oauth") {
              return {
                id: entry.id,
                type,
                label: entry.label ?? entry.id,
                ...entry.form === void 0 ? {} : { form: entry.form }
              };
            }
            if (type === "key") return { type, ...entry.label === void 0 ? {} : { label: entry.label }, ...entry.form === void 0 ? {} : { form: entry.form } };
            if (type === "env") return { type, names: entry.names ?? [] };
            return { id: entry.id ?? type, type, label: entry.label ?? type, ...entry.form === void 0 ? {} : { form: entry.form } };
          }),
          connections: []
        }))
      );
    }
    const one = /^\/api\/integration\/([^/]+)$/u.exec(path);
    if (one !== null) {
      if (method !== "GET") return json({ message: "Method not allowed." }, 405);
      const integration = integrations.get(decodeURIComponent(one[1]));
      if (integration === void 0) return json({ message: "There is no such integration." }, 404);
      return envelope({ id: integration.id, name: integration.name ?? integration.id, methods: integration.methods, connections: [] });
    }
    const key = /^\/api\/integration\/([^/]+)\/connect\/key$/u.exec(path);
    if (key !== null) {
      if (method !== "POST") return json({ message: "Method not allowed." }, 405);
      const integration = integrations.get(decodeURIComponent(key[1]));
      if (integration === void 0) return json({ message: "There is no such integration." }, 404);
      const keyMethod = integration.methods.find((entry) => entry.type === "key");
      if (keyMethod === void 0) return json({ message: "There is no key method." }, 404);
      const value = plain3(body) ? body["key"] : void 0;
      if (typeof value !== "string" || value.trim() === "") return json({ message: "A key is required." }, 400);
      if (keyMethod.key !== void 0 && value !== keyMethod.key) return json({ message: "The key is not right." }, 400);
      return new Response(null, { status: 204 });
    }
    const oauth = /^\/api\/integration\/([^/]+)\/connect\/oauth$/u.exec(path);
    if (oauth !== null) {
      if (method !== "POST") return json({ message: "Method not allowed." }, 405);
      const integration = integrations.get(decodeURIComponent(oauth[1]));
      if (integration === void 0) return json({ message: "There is no such integration." }, 404);
      return start(integration, plain3(body) ? body : {});
    }
    const completePath = /^\/api\/integration\/([^/]+)\/connect\/oauth\/([^/]+)\/complete$/u.exec(path);
    if (completePath !== null) {
      if (method !== "POST") return json({ message: "Method not allowed." }, 405);
      const attempt = held.get(decodeURIComponent(completePath[2]));
      if (attempt === void 0 || attempt.integration !== decodeURIComponent(completePath[1])) {
        return json({ message: "There is no such attempt." }, 404);
      }
      return complete(attempt, plain3(body) ? body : {});
    }
    const attemptPath = /^\/api\/integration\/([^/]+)\/connect\/oauth\/([^/]+)$/u.exec(path);
    if (attemptPath !== null) {
      const integration = decodeURIComponent(attemptPath[1]);
      const attempt = held.get(decodeURIComponent(attemptPath[2]));
      if (attempt === void 0 || attempt.integration !== integration) {
        return json({ message: "There is no such attempt." }, 404);
      }
      if (method === "GET") return status(attempt);
      if (method === "DELETE") {
        held.delete(attempt.attemptID);
        return new Response(null, { status: 204 });
      }
      return json({ message: "Method not allowed." }, 405);
    }
    return json({ message: "There is no such route." }, 404);
  };
  return {
    url: "http://opencode.test",
    fetch: fetchImpl,
    calls,
    add(integration) {
      integrations.set(integration.id, integration);
    },
    remove(integration) {
      integrations.delete(integration);
    },
    settle(settlement) {
      const attempt = held.get(settlement.attemptID);
      if (attempt === void 0 || attempt.integration !== settlement.integration || attempt.status !== "pending") return false;
      if (settlement.status === "failed") settleWith(attempt, "failed", settlement.message);
      else settleWith(attempt, settlement.status);
      return true;
    },
    attempts() {
      return [...held.values()].map((attempt) => ({ ...attempt }));
    }
  };
}

// src/sign-in/types.ts
var SIGN_IN_REASONS = ["NEEDS_SIGN_IN", "expired", "refused", "cancelled"];
export {
  SIGN_IN_REASONS,
  createSignIn,
  deviceCode,
  fakeOpenCode,
  orderMethods,
  signInMethod
};
