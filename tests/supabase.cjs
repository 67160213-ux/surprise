const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { PGlite } = require('@electric-sql/pglite');

const schema = readFileSync(join(__dirname, '..', 'supabase', 'schema.sql'), 'utf8');
const userA = '10000000-0000-4000-8000-000000000001';
const userB = '20000000-0000-4000-8000-000000000002';
const submissionA = '30000000-0000-4000-8000-000000000003';
const submissionB = '40000000-0000-4000-8000-000000000004';

async function failsWith(client, sql, params, code) {
  await assert.rejects(client.query(sql, params), error => error.code === code,
    `expected SQLSTATE ${code} for ${sql}`);
}

async function main() {
  const db = new PGlite();
  try {
    await db.exec(`
      CREATE ROLE anon NOLOGIN;
      CREATE ROLE authenticated NOLOGIN;
      CREATE SCHEMA auth;
      CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE
      AS $$ SELECT NULLIF(pg_catalog.current_setting('request.jwt.claim.sub', true), '')::uuid $$;
      CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE
      AS $$ SELECT COALESCE(NULLIF(pg_catalog.current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
    `);
    await db.exec(schema);

    const grants = await db.query(`
      SELECT
        has_function_privilege('anon', 'public.surprise_create_letter(text,text)', 'EXECUTE') AS anon_create,
        has_function_privilege('authenticated', 'public.surprise_create_letter(text,text)', 'EXECUTE') AS auth_create,
        has_function_privilege('anon', 'public.surprise_list_letters()', 'EXECUTE') AS anon_list,
        has_function_privilege('authenticated', 'public.surprise_list_letters()', 'EXECUTE') AS auth_list,
        has_function_privilege('anon', 'public.surprise_reply_to_letter(uuid,text,uuid)', 'EXECUTE') AS anon_reply,
        has_function_privilege('authenticated', 'public.surprise_reply_to_letter(uuid,text,uuid)', 'EXECUTE') AS auth_reply,
        has_schema_privilege('anon', 'surprise_private', 'USAGE') AS anon_schema,
        has_schema_privilege('authenticated', 'surprise_private', 'USAGE') AS auth_schema,
        has_table_privilege('anon', 'surprise_private.letters', 'SELECT') AS anon_select,
        has_table_privilege('authenticated', 'surprise_private.letters', 'SELECT') AS auth_select
    `);
    assert.deepEqual(Object.values(grants.rows[0]), [false, true, false, true, true, true, false, false, false, false]);

    await db.exec('SET ROLE authenticated;');
    await failsWith(db, 'SELECT public.surprise_create_letter($1, $2)', ['A', 'note'], '42501');
    await db.exec(`SELECT pg_catalog.set_config('request.jwt.claim.sub', '${userA}', false);`);
    await db.exec(`SELECT pg_catalog.set_config('request.jwt.claims', '{"sub":"${userA}","is_anonymous":false}', false);`);
    await failsWith(db, 'SELECT * FROM surprise_private.letters', [], '42501');
    await failsWith(db, 'SELECT public.surprise_create_letter($1, $2)', [' \t\n ', 'note'], '22023');
    await failsWith(db, 'SELECT public.surprise_create_letter($1, $2)', ['A'.repeat(41), 'note'], '22023');
    await failsWith(db, 'SELECT public.surprise_create_letter($1, $2)', ['A', ' '.repeat(241)], '22023');
    const createdA = await db.query('SELECT public.surprise_create_letter($1, $2) AS invite', ['  A name  ', '  private note  ']);
    const inviteA = createdA.rows[0].invite;
    assert.match(inviteA, /^[0-9a-f-]{36}$/i);
    await db.exec(`SELECT pg_catalog.set_config('request.jwt.claim.sub', '${userB}', false);`);
    await db.exec(`SELECT pg_catalog.set_config('request.jwt.claims', '{"sub":"${userB}","is_anonymous":false}', false);`);
    const createdB = await db.query('SELECT public.surprise_create_letter($1, $2) AS invite', ['B name', 'B note']);
    const inviteB = createdB.rows[0].invite;
    assert.notEqual(inviteA, inviteB);
    const listB = await db.query('SELECT * FROM public.surprise_list_letters()');
    assert.deepEqual(listB.rows.map(row => row.invite), [inviteB]);
    await db.exec(`SELECT pg_catalog.set_config('request.jwt.claim.sub', '${userA}', false);`);
    await db.exec(`SELECT pg_catalog.set_config('request.jwt.claims', '{"sub":"${userA}","is_anonymous":true}', false);`);
    await failsWith(db, 'SELECT public.surprise_create_letter($1, $2)', ['Anonymous', 'blocked'], '42501');
    assert.deepEqual((await db.query('SELECT * FROM public.surprise_list_letters()')).rows, []);
    await db.exec(`SELECT pg_catalog.set_config('request.jwt.claims', '{"sub":"${userA}","is_anonymous":false}', false);`);
    const listA = await db.query('SELECT * FROM public.surprise_list_letters()');
    assert.deepEqual(listA.rows.map(row => row.invite), [inviteA]);
    assert.equal(listA.rows[0].recipient_name, 'A name');
    assert.equal(listA.rows[0].reply, null);
    await failsWith(db, 'SELECT public.surprise_reply_to_letter($1, $2, $3)', [inviteA, '\t \n', submissionA], '22023');
    await failsWith(db, 'SELECT public.surprise_reply_to_letter($1, $2, $3)', [inviteA, 'x'.repeat(241), submissionA], '22023');
    await db.exec('RESET ROLE; SET ROLE anon;');
    await failsWith(db, 'SELECT * FROM public.surprise_list_letters()', [], '42501');
    await failsWith(db, 'SELECT public.surprise_create_letter($1, $2)', ['A', 'note'], '42501');
    await failsWith(db, 'SELECT * FROM surprise_private.letters', [], '42501');
    await failsWith(db, 'SELECT public.surprise_reply_to_letter($1, $2, $3)', ['50000000-0000-4000-8000-000000000005', 'reply', submissionA], 'P0002');
    const receipt = await db.query('SELECT public.surprise_reply_to_letter($1, $2, $3) AS note', [inviteA, '  recipient reply  ', submissionA]);
    assert.equal(receipt.rows[0].note, 'private note');
    const retry = await db.query('SELECT public.surprise_reply_to_letter($1, $2, $3) AS note', [inviteA, 'recipient reply', submissionA]);
    assert.equal(retry.rows[0].note, 'private note');
    await failsWith(db, 'SELECT public.surprise_reply_to_letter($1, $2, $3)', [inviteA, 'recipient reply', submissionB], 'P0002');
    await failsWith(db, 'SELECT public.surprise_reply_to_letter($1, $2, $3)', [inviteA, 'other reply', submissionA], 'P0002');
    await db.exec('RESET ROLE;');
    const privateRows = await db.query('SELECT reply, replied_at FROM surprise_private.letters WHERE invite = $1', [inviteA]);
    assert.equal(privateRows.rows[0].reply, 'recipient reply');
    assert.ok(privateRows.rows[0].replied_at);

    console.log('PASS: grants, isolation, validation, atomic single reply, receipt, and idempotent retry');
  } finally {
    await db.close();
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
