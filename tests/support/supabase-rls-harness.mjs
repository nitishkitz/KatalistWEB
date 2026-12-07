// Shared backend (RLS / RPC / storage) test harness.
//
// USAGE
//   import { createHarness } from "../../support/supabase-rls-harness.mjs";
//   const h = await createHarness();                 // fresh in-memory DB with every supabase/migrations file applied
//   const asha = await h.createUser("Asha", { phone: "+919000000101" });   // -> { id, actorId, name, email, phone }
//   await h.asUser(asha.id, (s) => s.one("select (create_list('L','work',null,null)).id"));
//   await h.asAnon((s) => s.query("select * from public.things"));        // role anon, no JWT
//   await h.asService((s) => s.query("select run_daily_maintenance()"));  // role service_role (BYPASSRLS)
//   await h.asAdmin((s) => s.query("update ..."));                       // postgres superuser, for seeding only
//   const r = await h.probe({ user: asha.id }, (s) => s.run("delete from lists")); // ALWAYS rolled back
//   //   r = { ok: true, result } or { ok: false, error }
//   const a = await h.storage.access({ user: bob.id }, "list-chat", `${listId}/${asha.id}/x.pdf`, { owner: asha.id });
//   //   a = { read, insert, update, delete } booleans, every probe rolled back
//   await h.close();
//
// Session object `s` (passed to every callback):
//   s.query(sql, params) -> rows[]      s.one(sql, params) -> first row | undefined
//   s.value(sql, params) -> first column of the first row   s.run(sql, params) -> { rows, affectedRows }
//   s.exec(sql) -> multi-statement, no params
//
// What it adds on top of tests/support/supabase-replay.mjs (whose SHIM it reuses):
//   * Hosted Supabase default privileges BEFORE the migrations run (ALL on new public tables, sequences and
//     functions to anon/authenticated/service_role; ALL on storage.objects/buckets), so the migrations'
//     own REVOKE/GRANT statements produce the same final ACLs as the hosted project.
//   * auth.uid()/auth.role()/auth.jwt() read BOTH `request.jwt.claim.sub|role` and the `request.jwt.claims`
//     JSON (PostgREST sets both); with no claims they return NULL, as hosted does.
//   * auth.users.instance_id, and a realtime.messages table + realtime.topic() (reads `realtime.topic`),
//     so the call-room policies (20261013210000) are created instead of silently skipped.
//   * A per-machine cache: the migrated database is dumped once to os.tmpdir() (key = hash of shim +
//     every migration file) and later test files load the dump instead of replaying 131 files.
//     Set KATALIST_RLS_CACHE=off to always replay.
//
// Rules: callbacks must not nest (asUser inside asAdmin, etc.); calls are serialised per harness.
// Never point this at a hosted database: it is in-memory PGlite only.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { SHIM, migrationFiles } from "./supabase-replay.mjs";

const migrationsDir = new URL("../../supabase/migrations/", import.meta.url);

export const HOSTED_SHIM = `
ALTER TABLE auth.users ADD COLUMN IF NOT EXISTS instance_id uuid;
ALTER TABLE auth.users ADD COLUMN IF NOT EXISTS confirmed_at timestamptz;
CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $f$
  SELECT coalesce(
    nullif(current_setting('request.jwt.claim.sub', true), ''),
    (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')
  )::uuid $f$;
CREATE OR REPLACE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $f$
  SELECT coalesce(
    nullif(current_setting('request.jwt.claim.role', true), ''),
    (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role')
  ) $f$;
CREATE OR REPLACE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $f$
  SELECT coalesce(
    nullif(current_setting('request.jwt.claims', true), '')::jsonb,
    jsonb_build_object('sub', auth.uid(), 'role', auth.role(), 'session_id', nullif(current_setting('request.jwt.claim.session_id', true), ''))
  ) $f$;
GRANT EXECUTE ON FUNCTION auth.uid(), auth.role(), auth.jwt(), auth.email() TO anon, authenticated, service_role;
-- Realtime authorization table (hosted shape, reduced) so call-room policies get created.
CREATE TABLE IF NOT EXISTS realtime.messages (
  id bigserial PRIMARY KEY, topic text NOT NULL, extension text NOT NULL DEFAULT 'broadcast',
  payload jsonb, event text, private boolean DEFAULT true, inserted_at timestamptz DEFAULT now());
ALTER TABLE realtime.messages ENABLE ROW LEVEL SECURITY;
CREATE OR REPLACE FUNCTION realtime.topic() RETURNS text LANGUAGE sql STABLE AS $f$ SELECT nullif(current_setting('realtime.topic', true), '') $f$;
GRANT USAGE ON SCHEMA realtime TO anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE ON realtime.messages TO anon, authenticated;
GRANT ALL ON realtime.messages TO service_role;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA realtime TO anon, authenticated, service_role;
-- Hosted storage grants (RLS is the gate).
GRANT ALL ON storage.objects, storage.buckets TO anon, authenticated, service_role;
-- Hosted default privileges for objects the migrations create (as postgres) in public.
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON FUNCTIONS TO anon, authenticated, service_role;
`;

function cacheKey() {
  const hash = createHash("sha256").update(SHIM).update(HOSTED_SHIM);
  for (const file of migrationFiles()) hash.update(file).update(readFileSync(new URL(file, migrationsDir)));
  return hash.digest("hex").slice(0, 20);
}

async function replayAll() {
  const db = new PGlite({ extensions: { pgcrypto } });
  await db.exec(SHIM);
  await db.exec(HOSTED_SHIM);
  for (const file of migrationFiles()) {
    const sql = readFileSync(new URL(file, migrationsDir), "utf8").replace(/^CREATE EXTENSION IF NOT EXISTS (pg_net|pg_cron)\b.*$/gm, "");
    try {
      await db.exec(sql);
    } catch (error) {
      await db.close();
      throw new Error(`supabase-rls-harness: ${file}: ${error.message}`);
    }
  }
  return db;
}

let snapshotPromise = null;
/** One migrated snapshot per process (and per machine via the tmpdir cache). */
async function snapshot() {
  if (!snapshotPromise) {
    snapshotPromise = (async () => {
      const useCache = process.env.KATALIST_RLS_CACHE !== "off";
      const path = join(tmpdir(), `katalist-rls-harness-${cacheKey()}.tar`);
      if (useCache && existsSync(path)) {
        try {
          return new Blob([readFileSync(path)]);
        } catch {
          /* fall through to a fresh replay */
        }
      }
      const db = await replayAll();
      const blob = await db.dumpDataDir("none");
      await db.close();
      if (useCache) {
        const tmp = `${path}.${process.pid}.${Date.now()}.tmp`;
        try {
          writeFileSync(tmp, Buffer.from(await blob.arrayBuffer()));
          renameSync(tmp, path);
        } catch {
          /* cache is best-effort */
        }
      }
      return blob;
    })();
  }
  return snapshotPromise;
}

function sessionFor(db) {
  return {
    query: async (sql, params = []) => (await db.query(sql, params)).rows,
    one: async (sql, params = []) => (await db.query(sql, params)).rows[0],
    value: async (sql, params = []) => {
      const res = await db.query(sql, params, { rowMode: "array" });
      return res.rows[0]?.[0];
    },
    run: async (sql, params = []) => {
      const res = await db.query(sql, params);
      return { rows: res.rows, affectedRows: res.affectedRows ?? 0 };
    },
    exec: (sql) => db.exec(sql),
  };
}

/** actor: { user: uuid } | "anon" | "service" | "admin" -> { role, sub, claimRole } */
function resolveActor(actor) {
  if (actor === "anon") return { role: "anon", sub: "", claimRole: "anon" };
  if (actor === "service") return { role: "service_role", sub: "", claimRole: "service_role" };
  if (actor === "admin") return { role: null, sub: "", claimRole: "" };
  if (actor && typeof actor === "object" && actor.user) return { role: actor.role ?? "authenticated", sub: actor.user, claimRole: actor.role ?? "authenticated" };
  throw new Error(`supabase-rls-harness: unknown actor ${JSON.stringify(actor)}`);
}

async function applyActor(db, actor, local) {
  const { role, sub, claimRole } = resolveActor(actor);
  const claims = role ? JSON.stringify(sub ? { sub, role: claimRole } : { role: claimRole }) : "";
  await db.query(
    "SELECT set_config('request.jwt.claim.sub', $1, $4), set_config('request.jwt.claim.role', $2, $4), set_config('request.jwt.claims', $3, $4)",
    [sub, claimRole, claims, local],
  );
  if (role) await db.exec(`SET ${local ? "LOCAL " : ""}ROLE ${role}`);
}

async function clearActor(db) {
  await db.exec("RESET ROLE");
  await db.query(
    "SELECT set_config('request.jwt.claim.sub', '', false), set_config('request.jwt.claim.role', '', false), set_config('request.jwt.claims', '', false), set_config('realtime.topic', '', false)",
  );
}

/** Fresh in-memory database with all migrations applied (loaded from the per-process snapshot). */
export async function createHarness() {
  const blob = await snapshot();
  const db = new PGlite({ loadDataDir: blob, extensions: { pgcrypto } });
  await db.waitReady;
  const session = sessionFor(db);
  let chain = Promise.resolve();
  const serial = (fn) => {
    const next = chain.then(fn, fn);
    chain = next.catch(() => undefined);
    return next;
  };
  let userCounter = 0;

  const as = (actor, fn) =>
    serial(async () => {
      await clearActor(db);
      await applyActor(db, actor, false);
      try {
        return await fn(session);
      } finally {
        await clearActor(db);
      }
    });

  /** Runs fn as actor inside a transaction that is always rolled back. Never throws for SQL errors. */
  const probe = (actor, fn, { seed } = {}) =>
    serial(async () => {
      await clearActor(db);
      await db.exec("BEGIN");
      try {
        if (seed) await seed(session); // runs as postgres inside the same rolled-back transaction
        await applyActor(db, actor, true);
        try {
          return { ok: true, result: await fn(session) };
        } catch (error) {
          return { ok: false, error };
        }
      } finally {
        await db.exec("ROLLBACK");
        await clearActor(db);
      }
    });

  const harness = {
    db,
    asUser: (userId, fn) => as({ user: userId }, fn),
    asAnon: (fn) => as("anon", fn),
    asService: (fn) => as("service", fn),
    asAdmin: (fn) => as("admin", fn),
    as,
    probe,

    /** Creates an auth user; the signup trigger creates profile + actor. */
    async createUser(name, { phone = null, email, id } = {}) {
      userCounter += 1;
      const userId = id ?? randomUuid();
      const mail = email === undefined ? `${name.toLowerCase().replace(/[^a-z0-9]+/g, ".")}.${userCounter}@example.test` : email;
      const authPhone = phone ? phone.replace(/^\+/, "") : null;
      return as("admin", async (s) => {
        await s.query(
          "INSERT INTO auth.users (id, email, phone, raw_user_meta_data, aud, role) VALUES ($1, $2, $3, $4, 'authenticated', 'authenticated')",
          [userId, mail, authPhone, JSON.stringify({ display_name: name, full_name: name })],
        );
        const actorId = await s.value("SELECT id FROM public.actors WHERE profile_id = $1 AND kind = 'user'", [userId]);
        return { id: userId, actorId, name, email: mail, phone };
      });
    },

    storage: {
      /** Inserts an object row as postgres (persists). `metadata` mirrors what the Storage API stamps, e.g. { size, mimetype }. */
      putObject: (bucket, path, { owner = null, metadata = null } = {}) =>
        as("admin", (s) =>
          metadata
            ? s.one("INSERT INTO storage.objects (bucket_id, name, owner, metadata) VALUES ($1, $2, $3, $4::jsonb) RETURNING *", [bucket, path, owner, JSON.stringify(metadata)])
            : s.one("INSERT INTO storage.objects (bucket_id, name, owner) VALUES ($1, $2, $3) RETURNING *", [bucket, path, owner]),
        ),
      /**
       * What `actor` may do with `bucket/path`. read/update/delete are probed against a seeded object owned by
       * `owner` (default: the actor's user id); insert uses owner = actor (what the Storage API stamps).
       */
      async access(actor, bucket, path, { owner } = {}) {
        const actorUser = typeof actor === "object" ? actor.user : null;
        const seedOwner = owner === undefined ? actorUser : owner;
        const seed = (s) => s.query("INSERT INTO storage.objects (bucket_id, name, owner) VALUES ($1, $2, $3)", [bucket, path, seedOwner]);
        const read = await probe(actor, async (s) => (await s.query("SELECT 1 FROM storage.objects WHERE bucket_id = $1 AND name = $2", [bucket, path])).length > 0, { seed });
        const insert = await probe(actor, (s) => s.run("INSERT INTO storage.objects (bucket_id, name, owner) VALUES ($1, $2, $3)", [bucket, path, actorUser]));
        const update = await probe(actor, (s) => s.run("UPDATE storage.objects SET metadata = '{}'::jsonb WHERE bucket_id = $1 AND name = $2", [bucket, path]), { seed });
        const del = await probe(actor, (s) => s.run("DELETE FROM storage.objects WHERE bucket_id = $1 AND name = $2", [bucket, path]), { seed });
        return {
          read: read.ok && read.result === true,
          insert: insert.ok,
          update: update.ok && update.result.affectedRows > 0,
          delete: del.ok && del.result.affectedRows > 0,
        };
      },
    },

    close: () => db.close(),
  };
  return harness;
}

export function randomUuid() {
  return globalThis.crypto.randomUUID();
}
