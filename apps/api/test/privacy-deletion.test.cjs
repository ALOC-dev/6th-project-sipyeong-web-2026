const { test } = require('node:test');
const assert = require('node:assert/strict');
const { PGlite } = require('@electric-sql/pglite');
const { readFile, readdir } = require('node:fs/promises');
const { NestFactory } = require('@nestjs/core');
const { AppModule } = require('../dist/app.module');
const { AuthStore } = require('../dist/auth/auth.store');
const { AcademicsStore } = require('../dist/academics/academics.store');
const { cleanup } = require('../scripts/cleanup-personal-data.cjs');

test('privacy deletion enforces CSRF, isolates accounts and blocks pre-deletion uploads', async (t) => {
  process.env.DATABASE_URL = 'postgresql://test@localhost/test';
  process.env.WEB_ORIGIN = 'https://sipyeong.example';
  const db = new PGlite();
  t.after(() => db.close());
  for (const migration of (await readdir('prisma/migrations')).sort()) {
    if (migration === 'migration_lock.toml') continue;
    await db.exec(await readFile(`prisma/migrations/${migration}/migration.sql`, 'utf8'));
  }
  const query = db.query.bind(db);
  const app = await NestFactory.create(AppModule, { logger: false });
  t.after(() => app.close());
  const auth = app.get(AuthStore), academics = app.get(AcademicsStore);
  for (const store of [auth, academics]) {
    if (!store.database.ended) await store.database.end();
    store.database = { query, connect: async () => ({ query, release() {} }), end: async () => {} };
  }
  const token = await auth.createSession('privacy-user', '');
  const session = await auth.session(token);
  const otherToken = await auth.createSession('other-user', '');
  const other = await auth.session(otherToken);
  for (const user of [session.userId, other.userId]) {
    await query('INSERT INTO student_profiles(user_id,department_id,admission_year) VALUES ($1,34,2023)', [user]);
  }
  await db.exec("INSERT INTO semesters(year,term_code) VALUES (2026,'20') ON CONFLICT DO NOTHING");
  const record = { year: 2026, termCode: '20', courseNumber: 'COURSE', courseName: 'Test',
    sectionNumber: null, category: null, credits: 3, grade: 'A0', gradePoint: 4,
    status: 'completed', gradeValid: true, retake: false, retakeReference: null,
    source: { documentType: 'transcript', row: 2, sheet: 'secret student name' } };
  const docs = [{ type: 'transcript', name: 'secret student.xlsx', hash: 'a'.repeat(64), records: [record] }];
  await academics.save(session.userId, docs);
  await academics.save(other.userId, docs);
  const version = await academics.uploadVersion(session.userId);
  app.setGlobalPrefix('api');
  await app.listen(0, '127.0.0.1');
  const base = await app.getUrl();
  const headers = { Cookie: `sipyeong_session=${token}`, Origin: process.env.WEB_ORIGIN, 'X-CSRF-Token': session.csrfToken };
  assert.equal((await fetch(base + '/api/users/me/academic-data', { method: 'DELETE', headers: { Cookie: headers.Cookie } })).status, 403);
  assert.equal((await fetch(base + '/api/users/me/academic-data', { method: 'DELETE', headers })).status, 200);
  for (const table of ['student_profiles', 'student_language_scores', 'student_course_records', 'academic_imports']) {
    assert.equal((await query(`SELECT count(*)::int AS n FROM ${table} WHERE user_id=$1`, [session.userId])).rows[0].n, 0);
  }
  assert.ok(await auth.session(token));
  await assert.rejects(academics.save(session.userId, docs, version), error => error.getStatus() === 409);
  assert.equal((await query('SELECT count(*)::int AS n FROM student_course_records WHERE user_id=$1', [other.userId])).rows[0].n, 1);
  await query('INSERT INTO student_profiles(user_id,department_id,admission_year) VALUES ($1,34,2023)', [session.userId]);
  await academics.save(session.userId, docs);
  const deleted = await fetch(base + '/api/users/me/personal-data', { method: 'DELETE', headers });
  assert.equal(deleted.status, 200);
  assert.equal((await deleted.json()).data.kakaoConnection, 'manage-separately');
  assert.equal(await auth.session(token), undefined);
  for (const table of ['student_profiles', 'student_course_records', 'academic_imports']) {
    assert.equal((await query(`SELECT count(*)::int AS n FROM ${table} WHERE user_id=$1`, [session.userId])).rows[0].n, 0);
  }
  assert.ok(await auth.session(otherToken));
  await assert.rejects(academics.save(session.userId, docs, version), error => error.getStatus() === 401);
  assert.equal((await query('SELECT count(*)::int AS n FROM app_users WHERE id=$1', [session.userId])).rows[0].n, 0);

  await db.exec(`INSERT INTO oauth_attempts VALUES ('expired','verifier','/',now()-interval '1 day');
    INSERT INTO auth_sessions(token_hash,user_id,csrf_token,expires_at)
    SELECT 'expired-session',id,'csrf',now()-interval '1 day' FROM app_users LIMIT 1;
    UPDATE academic_imports SET created_at=now()-interval '40 days';
    INSERT INTO academic_imports(user_id,batch_id,document_type,file_name,file_hash,parser_version,status,created_at)
    SELECT id,gen_random_uuid(),'transcript','transcript.xlsx',repeat('a',64),'1','failed',now()-interval '40 days' FROM app_users LIMIT 1;`);
  const dry = await cleanup({ query });
  assert.deepEqual(dry, { oauth_attempts: 1, auth_sessions: 1, academic_imports: 1 });
  await cleanup({ query }, true);
  assert.deepEqual(await cleanup({ query }), { oauth_attempts: 0, auth_sessions: 0, academic_imports: 0 });
  assert.equal((await query('SELECT count(*)::int AS n FROM academic_imports')).rows[0].n, 1);
});
