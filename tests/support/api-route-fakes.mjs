import { mock } from "node:test";
import path from "node:path";
import { pathToFileURL } from "node:url";

/**
 * Scripted collaborators for calling `src/routes/api/**` handlers in process (catalogue 05, section B).
 *
 * One fake replaces `@supabase/supabase-js`, so the real `requireUser`, `requireAssistantUser`,
 * code-activity `authenticate`, `getSupabaseAdmin` and the lazy `supabaseAdmin` proxy all run unchanged
 * against it. Every query, RPC, storage call and auth call is recorded in `world.log`, so a test can
 * assert that nothing touched the backend. Nothing here opens a socket.
 */
export const root = path.resolve(import.meta.dirname, "..", "..");
export const href = (p) => pathToFileURL(path.join(root, p)).href;

export const SERVICE_KEY = "service-role-test-key";
export const ANON_KEY = "anon-test-key";
export const GOOD_TOKEN = "good-token";
export const OTHER_TOKEN = "other-token";
export const USER_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
export const OTHER_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

const FILTERS = ["eq", "neq", "is", "in", "gt", "gte", "lt", "lte", "ilike", "like", "filter", "match", "not", "or", "contains", "order", "range", "limit"];

export function createWorld() {
  const world = {
    users: { [GOOD_TOKEN]: USER_ID, [OTHER_TOKEN]: OTHER_ID },
    log: [],
    pushes: [],
    /** (ctx) => {data, error}; ctx = { role, token, table, op, filters, payload, single } */
    query: () => ({ data: null, error: null }),
    /** (ctx) => {data, error}; ctx = { role, token, name, args } */
    rpc: () => ({ data: null, error: null }),
    /** (ctx) => {data, error}; ctx = { role, bucket, method, args } */
    storage: () => ({ data: null, error: null }),
    createUser: () => ({ data: { user: { id: "created-user" } }, error: null }),
    generateLink: () => ({ data: { properties: { hashed_token: "hash" } }, error: null }),
    pushResult: (tokens) => ({ sent: tokens.length, attempted: tokens.length }),
    reset() {
      this.log = [];
      this.pushes = [];
      this.query = () => ({ data: null, error: null });
      this.rpc = () => ({ data: null, error: null });
      this.storage = () => ({ data: null, error: null });
      this.createUser = () => ({ data: { user: { id: "created-user" } }, error: null });
      this.generateLink = () => ({ data: { properties: { hashed_token: "hash" } }, error: null });
      this.pushResult = (tokens) => ({ sent: tokens.length, attempted: tokens.length });
    },
    /** Backend operations other than verifying the session. */
    dataCalls() {
      return this.log.filter((e) => e.kind !== "getUser");
    },
  };
  return world;
}

function makeClient(world, role, token) {
  const from = (table) => {
    const ctx = { role, token, table, op: "select", filters: [], payload: undefined, columns: undefined, single: false };
    const run = async () => {
      world.log.push({ kind: "query", ...ctx, filters: [...ctx.filters] });
      return (await world.query(ctx)) ?? { data: null, error: null };
    };
    const b = {};
    for (const m of FILTERS) b[m] = (...args) => (ctx.filters.push([m, ...args]), b);
    b.select = (cols) => {
      if (ctx.op === "select") ctx.columns = cols;
      else ctx.returning = cols;
      return b;
    };
    for (const op of ["insert", "update", "upsert"]) b[op] = (payload) => ((ctx.op = op), (ctx.payload = payload), b);
    b.delete = () => ((ctx.op = "delete"), b);
    b.maybeSingle = () => ((ctx.single = "maybe"), run());
    b.single = () => ((ctx.single = "single"), run());
    b.then = (resolve, reject) => run().then(resolve, reject);
    return b;
  };
  return {
    from,
    rpc: (name, args) => {
      world.log.push({ kind: "rpc", role, token, name, args });
      return Promise.resolve(world.rpc({ role, token, name, args })).then((r) => r ?? { data: null, error: null });
    },
    auth: {
      getUser: async (t) => {
        const presented = t ?? token;
        world.log.push({ kind: "getUser", role, token: presented });
        const id = world.users[presented];
        return id ? { data: { user: { id } }, error: null } : { data: { user: null }, error: { message: "invalid JWT" } };
      },
      admin: {
        createUser: async (input) => {
          world.log.push({ kind: "createUser", role, input });
          return world.createUser(input);
        },
        generateLink: async (input) => {
          world.log.push({ kind: "generateLink", role, input });
          return world.generateLink(input);
        },
      },
    },
    storage: {
      from: (bucket) =>
        new Proxy(
          {},
          {
            get: (_t, method) => async (...args) => {
              world.log.push({ kind: "storage", role, bucket, method, args });
              return (await world.storage({ role, bucket, method, args })) ?? { data: null, error: null };
            },
          },
        ),
    },
  };
}

/** Installs the Supabase, Firebase and router mocks. Call before importing any route module. */
export function installRouteMocks(world, { fcm = true, router = true } = {}) {
  mock.module("@supabase/supabase-js", {
    namedExports: {
      createClient: (_url, key, opts) => {
        const auth = opts?.global?.headers?.Authorization;
        const token = typeof auth === "string" ? auth.replace(/^Bearer /, "") : undefined;
        return makeClient(world, key === SERVICE_KEY ? "admin" : "user", token);
      },
    },
  });
  if (router) mock.module("@tanstack/react-router", { namedExports: { createFileRoute: () => (config) => config } });
  if (fcm) {
    const record = (detailed) => async (tokens, notification, data) => {
      world.pushes.push({ tokens: [...tokens], notification, data });
      const r = world.pushResult(tokens);
      return detailed ? r : r.sent;
    };
    mock.module("@/lib/fcm.server", { namedExports: { sendPush: record(false), sendPushDetailed: record(true) } });
  }
}

const ENV_KEYS = new Set();
const saved = new Map();
/** Sets (or deletes, for undefined) environment variables; `restoreEnv` puts every touched key back. */
export function setEnv(patch) {
  for (const [k, v] of Object.entries(patch)) {
    if (!ENV_KEYS.has(k)) {
      ENV_KEYS.add(k);
      saved.set(k, process.env[k]);
    }
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
}
export function restoreEnv() {
  for (const k of ENV_KEYS) {
    const v = saved.get(k);
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
}

export const BASE_ENV = {
  SUPABASE_URL: "https://project.example.test",
  SUPABASE_PUBLISHABLE_KEY: ANON_KEY,
  SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY,
  VITE_SUPABASE_URL: undefined,
  VITE_SUPABASE_PUBLISHABLE_KEY: undefined,
};

/** True when `row` satisfies the recorded eq / is(null) / in filters of a query (others are ignored). */
export function matches(row, filters) {
  return filters.every(([op, col, val]) => {
    if (op === "eq") return row[col] === val;
    if (op === "is") return (row[col] ?? null) === val;
    if (op === "in") return val.includes(row[col]);
    return true;
  });
}

export const bearer = (token = GOOD_TOKEN) => ({ authorization: `Bearer ${token}` });

/** Builds a Request; `body` objects are JSON-encoded, strings are sent as-is. */
export function req(url, { method = "POST", body, headers = {} } = {}) {
  const init = { method, headers: { ...headers } };
  if (body !== undefined) {
    init.body = typeof body === "string" ? body : JSON.stringify(body);
    init.headers["content-type"] ??= "application/json";
  }
  return new Request(url.startsWith("http") ? url : `https://app.example.test${url}`, init);
}

/** Calls a route module's handler: `call(Route, "POST", request)`. */
export async function call(Route, method, request) {
  const handler = Route.server.handlers[method];
  if (!handler) throw new Error(`no ${method} handler`);
  return handler({ request });
}

export async function bodyText(response) {
  return response.clone().text();
}
