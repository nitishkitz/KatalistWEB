/**
 * A shared, in-memory stand-in for the Catch Up server side, so a test can
 * run two independent clients ("devices") of the same person against one
 * backend. It models only what the web client touches:
 *
 *  - `rpc("list_catchup_moments")` returns the person's moments that have
 *    no receipt yet (the SQL hides surfaced moments the same way);
 *  - `rpc("surface_catchup_moment", { p_moment_key })` stores one receipt
 *    per (profile, moment key) and ignores an empty key -- the same
 *    "insert ... on conflict do nothing" contract that
 *    tests/unit/backend/court-catchup.test.mjs (CUP-003) asserts against
 *    the real SQL;
 *  - `from("actors")` and `from("things")` for the client's follow-up reads.
 *
 * Every call is recorded in `calls`, so a test can tell which device asked
 * for what. Test code only; nothing here is used by the app.
 */
export function createCatchupReceiptsFake({ profileId, actorId, moments = [], things = [] }) {
  const receipts = new Map(); // `${profileId}|${momentKey}` -> { profileId, momentKey, at }
  const calls = [];
  let device = "unknown";

  function visibleRows() {
    return moments.filter((row) => !receipts.has(`${profileId}|${row.moment_key}`));
  }

  function result(produce) {
    const node = {
      abortSignal: () => node,
      then: (resolve, reject) => Promise.resolve().then(produce).then(resolve, reject),
    };
    return node;
  }

  const supabase = {
    rpc(name, args = {}) {
      calls.push({ device, name, args });
      if (name === "list_catchup_moments") {
        return result(() => ({ data: visibleRows().map((row) => ({ ...row })), error: null }));
      }
      if (name === "surface_catchup_moment") {
        return result(() => {
          const key = args.p_moment_key;
          if (key) {
            const id = `${profileId}|${key}`;
            if (!receipts.has(id)) receipts.set(id, { profileId, momentKey: key, at: Date.now() });
          }
          return { data: null, error: null };
        });
      }
      return result(() => ({ data: null, error: { message: `unexpected rpc ${name}` } }));
    },
    from(table) {
      calls.push({ device, name: `from:${table}` });
      const filters = {};
      const node = {
        select: () => node,
        eq: (column, value) => {
          filters[column] = value;
          return node;
        },
        in: (column, values) => {
          filters[column] = values;
          return node;
        },
        is: () => node,
        abortSignal: () => node,
        maybeSingle: () =>
          Promise.resolve(
            table === "actors" && filters.profile_id === profileId
              ? { data: { id: actorId }, error: null }
              : { data: null, error: null },
          ),
        then: (resolve, reject) =>
          Promise.resolve()
            .then(() => {
              if (table !== "things") return { data: [], error: null };
              const ids = new Set(filters.id ?? []);
              return { data: things.filter((t) => ids.has(t.id)).map((t) => ({ ...t })), error: null };
            })
            .then(resolve, reject),
      };
      return node;
    },
  };

  return {
    supabase,
    calls,
    /** Tag the calls that follow with the device making them. */
    as(name) {
      device = name;
    },
    receipts: () => [...receipts.values()],
    surfaceCalls: (name) =>
      calls.filter((c) => c.name === "surface_catchup_moment" && (name === undefined || c.device === name)),
  };
}
