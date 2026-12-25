const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFile, readdir } = require('node:fs/promises');
const { PGlite } = require('@electric-sql/pglite');
const { calculateAcademicProgress } = require('../dist/graduation/graduation.calculator');
const { GraduationStore } = require('../dist/graduation/graduation.store');
const { DatabaseService } = require('../dist/database/database.service');

const term = { year: 2026, termCode: '20' };
const rule = {
  requirement_id: 1, rule_code: 'gpa', rule_type: 'minimum_gpa', title: '평점평균 2.00 이상',
  min_gpa: '2.00', min_credits: null, min_count: null, category_code: null,
  min_volunteer_hours: null, volunteer_course_alternative: false, courses: [], options: [],
};
function record(id, grade, credits, overrides = {}) {
  return {
    record_id: String(id), course_id: id, course_number_snapshot: String(id),
    course_name_snapshot: '과목', credits: String(credits), grade, grade_point: null,
    grade_valid: true, status: 'completed', year: 2025, term_code: '20',
    category_code: 'major_elective', ...overrides,
  };
}
function evaluate(records, requirement = rule) {
  return calculateAcademicProgress({
    profile: null, sets: [{ requirement_set_id: 1 }], languages: [],
    records, requirements: [requirement],
  }, term);
}

test('a GPA displayed as 2.00 fails when its exact value is below 2.00', () => {
  const result = evaluate([record(1, 'C0', 50), record(2, 'F0', 0.1)]);
  const requirement = result.graduation.requirements[0];
  assert.equal(result.gpa.overall, 2);
  assert.equal(requirement.currentValue, 2);
  assert.equal(requirement.requiredValue, 2);
  assert.equal(requirement.unit, 'gpa');
  assert.equal(requirement.status, 'unmet');
  assert.equal(requirement.remaining, null);
  assert.equal(result.graduation.status, 'unmet');
});

test('minimum GPA includes equality, fractional credits and excludes non-GPA records', () => {
  const exact = evaluate([
    record(1, 'C0', 0.1), record(2, 'C0', 0.2),
    record(3, 'S', 3), record(4, 'U', 3), record(5, 'W', 3),
    record(6, 'F0', 3, { grade_valid: false }),
    record(7, null, 3, { status: 'enrolled' }),
  ]);
  assert.equal(exact.graduation.requirements[0].status, 'met');
  assert.equal(evaluate([record(1, 'C+', 3)]).graduation.requirements[0].status, 'met');
  assert.equal(evaluate([record(1, 'F0', 3)], { ...rule, min_gpa: '0.00' })
    .graduation.requirements[0].status, 'met');
});

test('no GPA credits, unverified grades and unsupported grades stay unknown', () => {
  for (const records of [
    [], [record(1, 'S', 3)], [record(1, 'C0', 3, { grade_valid: null })],
    [record(1, 'UNKNOWN', 3)],
  ]) {
    const requirement = evaluate(records).graduation.requirements[0];
    assert.equal(requirement.status, 'unknown');
    assert.equal(requirement.currentValue, null);
    assert.equal(requirement.pendingReason, 'gpa_unavailable');
  }
});

test('minimum GPA migration converts the known manual rule and validates rule fields', async t => {
  const db = new PGlite();
  t.after(() => db.close());
  const root = 'prisma/migrations';
  const dirs = (await readdir(root, { withFileTypes: true })).filter(entry => entry.isDirectory())
    .map(entry => entry.name).sort();
  for (const dir of dirs.filter(dir => !dir.startsWith('014_'))) {
    await db.exec(await readFile(root + '/' + dir + '/migration.sql', 'utf8'));
  }
  const { rows: [user] } = await db.query("INSERT INTO app_users(kakao_id) VALUES ('gpa-test') RETURNING id");
  await db.query('INSERT INTO student_profiles(user_id,department_id,admission_year) VALUES ($1,34,2023)', [user.id]);
  await db.exec(`
    INSERT INTO graduation_requirement_sets(department_id,admission_year_from,source_ref)
      VALUES (34,2023,'fixture');
    INSERT INTO graduation_requirements(requirement_set_id,rule_code,rule_type,title,description)
      VALUES (1,'gpa','manual','평점평균 2.0 이상','기존 수동 평점요건');
  `);
  await db.exec(await readFile(root + '/014_minimum_gpa_requirement/migration.sql', 'utf8'));
  const store = new GraduationStore(new DatabaseService());
  await store.database.end();
  store.database = { query: db.query.bind(db), connect: async () => ({ query: db.query.bind(db), release() {} }) };
  const loaded = (await store.load(user.id)).requirements[0];
  assert.equal(loaded.rule_type, 'minimum_gpa');
  assert.equal(loaded.min_gpa, '2.00');
  for (const statement of [
    'UPDATE graduation_requirements SET min_gpa = NULL',
    'UPDATE graduation_requirements SET min_gpa = -0.01',
    'UPDATE graduation_requirements SET min_gpa = 4.51',
    'UPDATE graduation_requirements SET min_count = 1',
    "UPDATE graduation_requirements SET rule_type = 'total_credits', min_credits = 130",
  ]) {
    await assert.rejects(db.exec(statement));
  }
});
