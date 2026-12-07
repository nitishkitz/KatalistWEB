import {test} from 'node:test'; import assert from 'node:assert/strict'; import {PGlite} from '@electric-sql/pglite'; import {readFile} from 'node:fs/promises';
test('private conversation RLS, compare-and-swap revisions and retention deletion run in Postgres',async()=>{
 const db=new PGlite();
 try {
 await db.exec("create role authenticated; create role anon; create schema auth; create table public.profiles(id uuid primary key); create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$; grant usage on schema auth to authenticated; grant execute on function auth.uid() to authenticated; insert into profiles values ('00000000-0000-4000-8000-000000000001'),('00000000-0000-4000-8000-000000000002');");
 await db.exec(await readFile(new URL('../../supabase/migrations/20261016120000_coey_conversation_drafts.sql',import.meta.url),'utf8'));
 await db.exec("set role authenticated; set request.jwt.claim.sub='00000000-0000-4000-8000-000000000001';");
 const id='00000000-0000-4000-8000-000000000010';
 const first=await db.query("select public.coey_save_conversation($1,'work',0,$2::jsonb) result",[id,JSON.stringify({messages:[],drafts:[]})]);
 assert.equal(first.rows[0].result.revision,1);
 await assert.rejects(db.query("select public.coey_save_conversation($1,'work',0,'{}'::jsonb)",[id]),/revision/i);
 await db.exec("set request.jwt.claim.sub='00000000-0000-4000-8000-000000000002';");
 assert.equal((await db.query('select * from public.coey_conversations')).rows.length,0);
 await assert.rejects(db.query("select public.coey_save_conversation($1,'work',1,'{}'::jsonb)",[id]));
 await db.exec("set request.jwt.claim.sub='00000000-0000-4000-8000-000000000001';");
 assert.equal((await db.query('select * from public.coey_conversations')).rows.length,1);
 await db.query('delete from public.coey_conversations where id=$1',[id]);assert.equal((await db.query('select * from public.coey_conversations')).rows.length,0);
 }finally{await db.close();}
});
