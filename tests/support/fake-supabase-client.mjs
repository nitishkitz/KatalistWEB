// A small chainable stand-in for a Supabase JS client, for route tests.
//
// const db = fakeSupabase({
//   tables: { things: ({ op, filters }) => ({ data: [...] }) },
//   rpc: { nudge_thing: (args) => ({ data: {} }) },
//   auth: { getUser: (token) => ({ data: { user: { id } } }) },
// });
//
// Every query records { table, op, columns, filters, values } in db.calls, and
// every rpc records { fn, args } in db.rpcCalls. A table handler receives that
// record and returns { data, error }. `.maybeSingle()` and `.single()` unwrap
// the first row. Unknown tables or functions return { data: null }.

export function fakeSupabase({ tables = {}, rpc = {}, auth = {}, storage } = {}) {
  const calls = [];
  const rpcCalls = [];
  function builder(table) {
    const record = { table, op: "select", columns: undefined, filters: [], values: undefined, single: false };
    calls.push(record);
    const resolve = async () => {
      const handler = tables[table];
      const result = handler ? await handler(record) : { data: null };
      if (record.single && Array.isArray(result?.data)) return { ...result, data: result.data[0] ?? null };
      return result ?? { data: null };
    };
    const chain = {
      select(columns) { if (record.op === "select") record.columns = columns; else record.returning = columns; return chain; },
      insert(values) { record.op = "insert"; record.values = values; return chain; },
      update(values) { record.op = "update"; record.values = values; return chain; },
      upsert(values) { record.op = "upsert"; record.values = values; return chain; },
      delete() { record.op = "delete"; return chain; },
      maybeSingle() { record.single = true; return resolve(); },
      single() { record.single = true; return resolve(); },
      then(onFulfilled, onRejected) { return resolve().then(onFulfilled, onRejected); },
    };
    for (const name of ["eq", "neq", "in", "is", "gt", "gte", "lt", "lte", "like", "ilike", "or", "not", "contains", "order", "range", "limit", "filter", "match"]) {
      chain[name] = (...args) => { record.filters.push([name, ...args]); return chain; };
    }
    return chain;
  }
  return {
    calls,
    rpcCalls,
    from: (table) => builder(table),
    async rpc(fn, args) {
      rpcCalls.push({ fn, args });
      const handler = rpc[fn];
      return handler ? await handler(args) : { data: null, error: null };
    },
    auth: {
      async getUser(token) {
        return auth.getUser ? auth.getUser(token) : { data: { user: null }, error: { message: "invalid" } };
      },
    },
    storage,
  };
}

/** Finds the value of the first `eq` filter on `column` in a recorded query. */
export function eqValue(record, column) {
  const hit = record.filters.find(([name, col]) => name === "eq" && col === column);
  return hit ? hit[2] : undefined;
}

/** Finds the list given to the first `in` filter on `column`. */
export function inValue(record, column) {
  const hit = record.filters.find(([name, col]) => name === "in" && col === column);
  return hit ? hit[2] : undefined;
}
