const assert = require('node:assert/strict');
const { readFile, readdir } = require('node:fs/promises');
const { test } = require('node:test');
const { PGlite } = require('@electric-sql/pglite');
const { NestFactory } = require('@nestjs/core');
const { AppModule } = require('../dist/app.module');
const { AcademicsStore } = require('../dist/academics/academics.store');
const { AuthStore } = require('../dist/auth/auth.store');
const { GradesStore } = require('../dist/grades/grades.store');
const { GraduationStore } = require('../dist/graduation/graduation.store');

test('grades persist validity and aggregate all matching records for the signed-in account', async (t) => {
  process.env.DATABASE_URL = 'postgresql://test@localhost/test';
  process.env.WEB_ORIGIN = 'http://localhost:3001';
  const database = new PGlite();
  const migrations = 'prisma/migrations';
  const migrationDirs = (await readdir(migrations, { withFileTypes: true })).filter(entry => entry.isDirectory());
  for (const { name } of migrationDirs.sort((a, b) => a.name.localeCompare(b.name))) {
    await database.exec(await readFile(migrations + '/' + name + '/migration.sql', 'utf8'));
  }
  const { rows: semesters } = await database.query(
    "SELECT semester_id::text, year, term_code FROM semesters WHERE year IN (2024, 2025)",
  );
  const semester = (year, termCode) => semesters.find(row => row.year === year && row.term_code === termCode).semester_id;
  const spring = 'semesters/' + semester(2024, '10');

  const app = await NestFactory.create(AppModule, { logger: false });
  t.after(async () => {
    await app.close();
    await database.close();
  });
  const query = database.query.bind(database);
  const db = { query, end: async () => {}, connect: async () => ({ query, release: () => {} }) };
  for (const store of [AuthStore, AcademicsStore, GradesStore, GraduationStore]) {
    const provider = app.get(store);
    if (!provider.database.ended) await provider.database.end();
    provider.database = db;
  }
  const auth = app.get(AuthStore);
  const academics = app.get(AcademicsStore);
  const token = await auth.createSession('7654321', '');
  const otherToken = await auth.createSession('7654322', '');
  const { userId } = await auth.session(token);
  const { userId: otherId } = await auth.session(otherToken);

  const row = (courseNumber, category, credits, grade, gradePoint, gradeValid, termCode = '10') => ({
    year: 2024, termCode, courseNumber, courseName: courseNumber, sectionNumber: null, category,
    credits, grade, gradePoint, gradeValid, status: 'completed', retake: null, retakeReference: null,
    source: { documentType: 'transcript', row: 2 },
  });
  const transcript = (records) => ({ type: 'transcript', name: 'test.xlsx', hash: 'a'.repeat(64), records });
  const general = row('C-GENERAL', '교양선택', 1, 'B0', 3, true, '20');
  const transcriptRows = [
    row('A-MAJOR', '전공필수', 3, 'A+', 4.5, true),
    row('B-FAIL', '전공선택', 2, 'F0', 0, true),
    general,
    row('D-PASS', '교양필수', 1, 'S', null, true),
    row('E-INVALID', '전공선택', 3, 'A+', 4.5, false),
    row('F-U', '미분류', 1, 'U', null, true, '20'),
  ];
  await academics.save(userId, [transcript(transcriptRows), {
    type: 'enrollment_confirmation', name: 'test.pdf', hash: 'b'.repeat(64),
    records: [{
      ...row('G-ENROLLED', null, 2, null, null, null, '20'), status: 'enrolled',
      source: { documentType: 'enrollment_confirmation', row: 2 },
    }],
  }]);
  await academics.save(otherId, [transcript([row('PRIVATE', '교양선택', 3, 'D0', 1, true)])]);

  app.setGlobalPrefix('api');
  await app.listen(0, '127.0.0.1');
  const base = (await app.getUrl()) + '/api/grades/';
  const get = (route, session = token) => fetch(base + route, {
    headers: session === null ? {} : { Cookie: 'sipyeong_session=' + session },
  });

  assert.equal((await get('summary', null)).status, 401);
  assert.equal((await get('summary?category=invented')).status, 400);
  assert.equal((await get('semesters/9999')).status, 404);
  const gradeStore = app.get(GradesStore);
  const readGrades = gradeStore.read.bind(gradeStore);
  let gradeReads = 0;
  gradeStore.read = (...args) => { gradeReads++; return readGrades(...args); };
  for (const path of ['semesters', spring, 'semesters/9999']) {
    for (const query of ['limit=0', 'limit=101', 'limit=1.5', 'cursor=not-a-cursor', 'cursor=']) {
      const response = await get(path + '?' + query);
      assert.equal(response.status, 400, path + '?' + query);
      assert.equal((await response.json()).error.code, 'INVALID_QUERY');
    }
  }
  assert.equal(gradeReads, 0, 'invalid pagination must not read student records');
  gradeStore.read = readGrades;
  const empty = (await (await get('semesters/' + semester(2025, '10'))).json()).data;
  assert.deepEqual(empty.items, []);
  assert.equal(empty.summary.earnedCredits, 0);
  assert.equal(empty.summary.gpa, null);

  const summary = (await (await get('summary')).json()).data;
  assert.equal(summary.earnedCredits, 5);
  assert.equal(summary.enrolledCredits, 2);
  assert.equal(summary.gpa, 2.75);
  assert.deepEqual(summary.gpaBasis, { gpaCredits: 6, gradePoints: 16.5 });
  assert.ok(["10", "20"].includes(summary.currentTerm.termCode));
  assert.equal(summary.requiredCredits, null);
  assert.equal(summary.byCategory.find(item => item.category === 'UNCLASSIFIED').enrolledCredits, 2);
  const major = (await (await get('summary?category=MAJOR')).json()).data;
  assert.equal(major.earnedCredits, 3);
  assert.equal(major.gpa, 2.7);
  assert.equal(major.byCategory.length, 2);

  // Synthetic low thresholds exercise graduation changes independently of the
  // real department curriculum; never insert these fixtures in production.
  await database.query('INSERT INTO student_profiles(user_id,department_id,admission_year) VALUES ($1,34,2024)', [userId]);
  const { rows: [requirementSet] } = await database.query(
    "INSERT INTO graduation_requirement_sets(department_id,admission_year_from,source_ref) VALUES (34,2024,'simulation test') RETURNING requirement_set_id");
  await database.query("INSERT INTO graduation_requirements(requirement_set_id,rule_code,rule_type,title,min_credits) VALUES ($1,'test_total','total_credits','테스트 총 학점',7)", [requirementSet.requirement_set_id]);

  const optionsResponse = await get('simulations/options');
  assert.equal(optionsResponse.status, 200, await optionsResponse.clone().text());
  assert.equal(optionsResponse.headers.get('cache-control'), 'private, no-store');
  const options = (await optionsResponse.json()).data;
  assert.equal(options.basis.studentDataVersion, summary.basis.studentDataVersion);
  const find = code => options.items.find(item => item.courseCode === code);
  assert.equal(find('A-MAJOR').retake.eligible, false);
  assert.equal(find('A-MAJOR').waiver.reason, 'REQUIRED_COURSE');
  assert.equal(find('B-FAIL').retake.eligible, true);
  assert.equal(find('C-GENERAL').waiver.potentiallyEligible, true);
  const csrfToken = (await auth.session(token)).csrfToken;
  const post = (body, session = token, csrf = csrfToken) => fetch(base + 'simulations', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Origin: process.env.WEB_ORIGIN,
      ...(session && { Cookie: 'sipyeong_session=' + session }), 'X-CSRF-Token': csrf }, body: JSON.stringify(body),
  });
  const scenario = { expectedStudentDataVersion: options.basis.studentDataVersion,
    retakes: [{ recordId: find('B-FAIL').recordId, expectedGrade: 'A+' }],
    waivers: [{ recordId: find('C-GENERAL').recordId }],
    additions: [{ credits: 3, expectedGrade: 'B0', category: 'GENERAL' }] };
  assert.equal((await post(scenario, null)).status, 401);
  assert.equal((await post(scenario, token, 'wrong')).status, 403);
  assert.equal((await post({ ...scenario, expectedStudentDataVersion: scenario.expectedStudentDataVersion + 1 })).status, 409);
  const projection = await post(scenario);
  assert.equal(projection.status, 200);
  assert.equal(projection.headers.get('cache-control'), 'private, no-store');
  const simulated = (await projection.json()).data;
  assert.equal(simulated.before.gpa, 2.75);
  assert.equal(simulated.after.gpa, 3.94);
  assert.equal(simulated.after.earnedCredits, 9);
  assert.deepEqual(simulated.after.gpaBasis, { gpaCredits: 8, gradePoints: 31.5 });
  assert.equal(simulated.after.majorGpa, 4.5);
  assert.equal(simulated.waivedCredits, 1);
  assert.ok(simulated.warnings.some(w => w.code === 'WAIVER_POLICY_UNVERIFIED'));
  const impact = simulated.graduationImpact;
  assert.equal(impact.coverage, 'PARTIAL');
  assert.equal(impact.omittedManualAdditions, 1);
  assert.equal(impact.before.recognizedCredits, 5);
  assert.equal(impact.after.recognizedCredits, 6);
  assert.equal(impact.after.remainingCredits, 1);
  assert.equal(impact.waiverCheck, 'AT_RISK');
  assert.deepEqual(impact.waiverRiskRuleCodes, ['test_total']);
  assert.equal(impact.officialEligibilityVerified, false);
  assert.ok(simulated.warnings.some(w => w.code === 'WAIVER_GRADUATION_RISK'));
  assert.ok(simulated.warnings.some(w => w.code === 'MANUAL_ADDITIONS_EXCLUDED_FROM_GRADUATION'));
  const unchanged = (await (await get('summary')).json()).data;
  assert.deepEqual(unchanged, summary, 'simulation must not mutate records or version');
  const otherOptions = (await (await get('simulations/options', otherToken)).json()).data;
  const privateRecord = otherOptions.items.find(item => item.courseCode === 'PRIVATE');
  const foreign = await post({ expectedStudentDataVersion: scenario.expectedStudentDataVersion,
    retakes: [{ recordId: privateRecord.recordId, expectedGrade: 'A+' }] });
  assert.equal(foreign.status, 422);
  const manual = await post({ mode: 'MANUAL', additions: [{ credits: 3, expectedGrade: 'A0' }, { credits: 1, expectedGrade: 'F0' }] });
  assert.equal(manual.status, 200);
  const manualData = (await manual.json()).data;
  assert.equal(manualData.after.gpa, 3);
  assert.equal(manualData.graduationImpact, null);

  const prediction = (body, session = token, csrf = csrfToken) => fetch(base + 'predictions', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Origin: process.env.WEB_ORIGIN,
      ...(session && { Cookie: 'sipyeong_session=' + session }), 'X-CSRF-Token': csrf }, body: JSON.stringify(body),
  });
  const predictionBody = { mode: 'PRECISE', midterm: { maxScore: 100, myScore: 70, scores: [95, 80, 70, 70, 60] } };
  assert.equal((await prediction(predictionBody, null)).status, 401);
  assert.equal((await prediction(predictionBody, token, 'wrong')).status, 403);
  // Calculation should not query or write student course records.
  gradeStore.read = () => { throw new Error('prediction must not load academic records'); };
  try {
    const predictionResponse = await prediction(predictionBody);
    assert.equal(predictionResponse.status, 200);
    assert.equal(predictionResponse.headers.get('cache-control'), 'private, no-store');
    const predictionData = (await predictionResponse.json()).data;
    assert.equal(predictionData.position.rank, 3);
    assert.equal(predictionData.position.tiedCount, 2);
    assert.equal(predictionData.persisted, false);
    assert.equal((await prediction({ mode: 'PRECISE', midterm: { ...predictionBody.midterm, scores: 'name 70' } })).status, 400);
  } finally {
    gradeStore.read = readGrades;
  }
  assert.deepEqual((await (await get('summary')).json()).data, summary);

  // Exercise the actual frontend shared HTTP client against this Nest/PGlite
  // server; emulate the browser's same-origin cookie and Origin headers.
  const ts = require('typescript');
  const oldLoader = require.extensions['.ts'];
  require.extensions['.ts'] = (module, file) => module._compile(ts.transpileModule(
    require('node:fs').readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2023 } },
  ).outputText, file);
  let frontend;
  try { frontend = require('../../web/app/api-client.ts'); }
  finally { if (oldLoader) require.extensions['.ts'] = oldLoader; else delete require.extensions['.ts']; }
  const realFetch = global.fetch;
  const origin = await app.getUrl();
  global.fetch = (path, options) => {
    const headers = new Headers(options?.headers);
    headers.set('Cookie', 'sipyeong_session=' + token);
    headers.set('Origin', process.env.WEB_ORIGIN);
    return realFetch(new URL(path, origin), { ...options, headers });
  };
  try {
    const { data: frontendOptions } = await frontend.api('grades/simulations/options');
    assert.equal(frontendOptions.basis.studentDataVersion, scenario.expectedStudentDataVersion);
    const { data: frontendResult } = await frontend.change('grades/simulations', 'POST', scenario);
    assert.equal(frontendResult.graduationImpact.waiverCheck, 'AT_RISK');
    await assert.rejects(frontend.change('grades/simulations', 'POST', { ...scenario,
      expectedStudentDataVersion: scenario.expectedStudentDataVersion + 1 }), frontend.isStale);
    const { data: frontendPrediction } = await frontend.change('grades/predictions', 'POST', predictionBody);
    assert.equal(frontendPrediction.position.rank, 3);
    assert.equal(frontendPrediction.position.rankType, 'OBSERVED');
  } finally { global.fetch = realFetch; }

  const latest = (await (await get('semesters')).json()).data.items;
  assert.deepEqual(latest.map(item => item.semester.semesterId), [semester(2024, '20'), semester(2024, '10')]);
  const response = await get(spring + '?limit=1');
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  const first = await response.json();
  assert.equal(first.data.items[0].courseCode, 'A-MAJOR');
  assert.equal(first.data.items[0].courseId, null);
  assert.equal(first.data.summary.earnedCredits, 4);
  assert.equal(first.data.summary.gpa, 2.7);
  const cursor = first.meta.nextCursor;
  const next = (await (await get(spring + '?limit=1&cursor=' + cursor)).json()).data;
  assert.equal(next.items[0].status, 'FAILED');
  assert.equal(next.summary.earnedCredits, first.data.summary.earnedCredits);
  assert.equal((await get(spring + '?cursor=' + cursor, otherToken)).status, 409);
  assert.equal((await get(spring + '?category=MAJOR&cursor=' + cursor)).status, 409);
  const invalid = (await (await get(spring)).json()).data.items.find(item => item.courseCode === 'E-INVALID');
  assert.equal(invalid.gradeValid, false);
  const other = (await (await get(spring, otherToken)).json()).data;
  assert.deepEqual(other.items.map(item => item.courseCode), ['PRIVATE']);
  assert.equal(other.summary.earnedCredits, 3);
  assert.equal(other.summary.gpa, 1);

  await academics.save(userId, [transcript(transcriptRows.map(row =>
    row.courseNumber === general.courseNumber ? { ...row, gradeValid: null } : row))]);
  const incomplete = (await (await get('summary')).json()).data;
  assert.equal(incomplete.earnedCredits, null);
  assert.equal(incomplete.gpa, null);
  assert.equal(incomplete.gpaBasis, null);
  assert.equal(incomplete.enrolledCredits, 2);
  assert.ok(incomplete.warnings.some(warning => warning.code === 'GRADE_VALIDITY_UNKNOWN'));
  assert.equal((await get(spring + '?cursor=' + cursor)).status, 409);
  await academics.save(userId, [transcript(transcriptRows)]);
  const restored = (await (await get('summary')).json()).data;
  assert.equal(restored.earnedCredits, 5);
  assert.equal(restored.gpa, 2.75);

  await academics.save(userId, [transcript([
    ...transcriptRows,
    row('SEASON-S', '교양선택', 1, 'A0', 4, true, 'SUMMER'),
    row('SEASON-W', '교양선택', 1, 'A0', 4, true, 'WINTER'),
  ])]);
  const withSeasons = (await (await get('semesters')).json()).data.items;
  assert.deepEqual(withSeasons.map(item => item.semester.name), [
    '2024학년도 겨울계절수업', '2024학년도 2학기',
    '2024학년도 여름계절수업', '2024학년도 1학기',
  ]);
});
