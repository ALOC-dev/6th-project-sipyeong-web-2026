const { test } = require('node:test');
const assert = require('node:assert/strict');
const { PGlite } = require('@electric-sql/pglite');
const { readFile } = require('node:fs/promises');
const { matchCourse, matchCourses } = require('../dist/academics/course-matcher');

test('batch matching preserves exact, course-only, ambiguous and unmatched results in one query', async (t) => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`CREATE TABLE semesters(semester_id int, year int, term_code text);
    CREATE TABLE courses(course_id int, course_number text);
    CREATE TABLE course_sections(course_id int, section_id int, semester_id int, section_number text, course_name_snapshot text);
    CREATE TABLE academic_imports(user_id text, document_type text, committed_at timestamptz, import_id int, status text);
    CREATE TABLE auth_sessions(user_id text);
    INSERT INTO semesters VALUES (1,2026,'20');
    INSERT INTO courses VALUES (1,'EXACT'),(2,'OTHER');
    INSERT INTO course_sections VALUES (1,1,1,'01','Shared'),(2,2,1,'01','Shared');`);
  await db.exec(await readFile('prisma/migrations/013_server_query_indexes/migration.sql', 'utf8'));
  const fixtures = [
    { courseNumber: 'EXACT', sectionNumber: '01', courseName: 'Shared' },
    { courseNumber: 'EXACT', sectionNumber: null, courseName: 'Shared' },
    { courseNumber: 'MISSING', sectionNumber: '01', courseName: 'Shared' },
    { courseNumber: 'MISSING', sectionNumber: null, courseName: 'Unique' },
  ];
  const records = Array.from({ length: 100 }, (_, i) => ({ ...fixtures[i % 4], year: 2026, termCode: '20' }));
  let calls = 0;
  const client = { query: (...args) => { calls++; return db.query(...args); } };
  const original = [];
  for (const row of records) original.push(await matchCourse(client, 1, row));
  const previousCalls = calls;
  calls = 0;
  const batch = await matchCourses(client, records);
  assert.deepEqual(batch.map(({ courseId, sectionId, status }) => ({ courseId, sectionId, status })), original);
  assert.equal(calls, 1);
  assert.equal(previousCalls, 150);
  t.diagnostic(`100-course matching round trips: ${previousCalls} -> ${calls}; latency is not a production benchmark`);
});
