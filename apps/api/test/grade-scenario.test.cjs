const assert = require('node:assert/strict');
const { test } = require('node:test');
const { parseGradeScenario } = require('../dist/grades/grade-scenario-input');
const { calculateScenario, scenarioOptions } = require('../dist/grades/grade-scenario');

const course = (id, override = {}) => ({
  recordId: String(id), semester: { semesterId: '1', year: 2024, termCode: '10' },
  courseId: null, courseCode: `C${id}`, courseName: `Course ${id}`, credits: 3,
  categoryLabel: '전공선택', grade: 'C0', gradePoint: 2, gradeValid: true,
  retake: false, status: 'completed', documentType: 'transcript', ...override,
});
const simulate = (rows, body) => calculateScenario(rows, parseGradeScenario({ expectedStudentDataVersion: 1, ...body }));
const code = expected => error => error.getResponse().code === expected;

test('retake replaces rather than adds credits, even when the second grade is lower', () => {
  const rows = [course(1), course(2, { grade: 'A+', gradePoint: 4.5 })];
  const original = structuredClone(rows);
  const higher = simulate(rows, { retakes: [{ recordId: '1', expectedGrade: 'A+' }] });
  assert.equal(higher.before.gpa, 3.25);
  assert.equal(higher.after.gpa, 4.5);
  assert.equal(higher.after.earnedCredits, 6);
  const failed = simulate(rows, { retakes: [{ recordId: '1', expectedGrade: 'F' }] });
  assert.equal(failed.after.gpa, 2.25);
  assert.equal(failed.after.earnedCredits, 3);
  assert.deepEqual(failed.after.gpaBasis, { gpaCredits: 6, gradePoints: 13.5 });
  assert.deepEqual(rows, original);
  assert.throws(() => simulate(rows, { retakes: [{ recordId: '2', expectedGrade: 'A+' }] }), code('ORIGINAL_GRADE_NOT_ELIGIBLE'));
});

test('retake of enrolled course requires explicit same-course link, not double counting', () => {
  const previous = course(1, { grade: 'F0', gradePoint: 0 });
  const enrolled = course(2, { courseCode: previous.courseCode, courseName: previous.courseName,
    semester: { semesterId: '2', year: 2024, termCode: '20' },
    grade: null, gradePoint: null, gradeValid: null, status: 'enrolled', retake: true });
  const rows = [previous, enrolled, course(3, { gradeValid: false })];
  const options = scenarioOptions(rows);
  assert.equal(options.items[0].retake.enrolledRecordId, '2');
  assert.equal(options.items[1].forecast.eligible, false);
  assert.throws(() => simulate(rows, { changes: [{ recordId: '2', expectedGrade: 'A+' }] }), code('RETAKE_REQUIRES_EXPLICIT_REPLACEMENT'));
  assert.throws(() => simulate(rows, { retakes: [{ recordId: '1', expectedGrade: 'A+' }] }), code('RETAKE_LINK_REQUIRED'));
  const result = simulate(rows, { retakes: [{ recordId: '1', enrolledRecordId: '2', expectedGrade: 'A+' }] });
  assert.equal(result.after.earnedCredits, 3);
  assert.equal(result.after.enrolledCredits, 0);
  assert.deepEqual(result.after.gpaBasis, { gpaCredits: 3, gradePoints: 13.5 });
  assert.throws(() => simulate(rows, { retakes: [{ recordId: '3', expectedGrade: 'A+' }] }), code('INVALID_OR_INCOMPLETE_RECORD'));
  const wrongTerm = [previous, { ...enrolled, semester: previous.semester }];
  assert.throws(() => simulate(wrongTerm, { retakes: [{ recordId: '1', enrolledRecordId: '2', expectedGrade: 'A+' }] }), code('AMBIGUOUS_ENROLLED_RETAKE'));
});

test('waivers remove original credits and grade points and enforce known course rules', () => {
  const rows = [course(1), course(2, { grade: 'D0' }), course(3, { grade: 'A+' }),
    course(4, { categoryLabel: '교양필수' }), course(5, { categoryLabel: '교양' })];
  const result = simulate(rows, { waivers: [{ recordId: '1' }, { recordId: '2' }] });
  assert.equal(result.waivedCredits, 6);
  assert.equal(result.after.earnedCredits, 9);
  assert.deepEqual(result.after.gpaBasis, { gpaCredits: 9, gradePoints: 25.5 });
  assert.equal(result.policy.waiver.eligibilityVerified, false);
  assert.throws(() => simulate(rows, { waivers: [{ recordId: '1' }, { recordId: '2' }, { recordId: '3' }] }), code('WAIVER_LIMIT_EXCEEDED'));
  assert.throws(() => simulate(rows, { waivers: [{ recordId: '4' }] }), code('REQUIRED_COURSE'));
  assert.throws(() => simulate(rows, { waivers: [{ recordId: '5' }] }), code('COURSE_ELIGIBILITY_UNKNOWN'));
});

test('capstone courses and a recorded cancellation are conservatively restricted', () => {
  const capstone = course(1, { courseName: '캡스톤 디자인' });
  const cancelled = course(2, { grade: 'W', gradeValid: false, status: 'withdrawn' });
  const enrolled = course(3, { courseCode: cancelled.courseCode, courseName: cancelled.courseName,
    status: 'enrolled', grade: null, gradeValid: null });
  const rows = [capstone, cancelled, enrolled];
  assert.equal(scenarioOptions(rows).items[0].waiver.reason, 'SPECIAL_COURSE');
  assert.equal(scenarioOptions(rows).items[1].forecast.reason, 'CANCELLED_COURSE_RETAKE_UNVERIFIED');
  assert.throws(() => simulate(rows, { waivers: [{ recordId: '1' }] }), code('SPECIAL_COURSE'));
  assert.throws(() => simulate(rows, { changes: [{ recordId: '3', expectedGrade: 'A+' }] }), code('CANCELLED_COURSE_RETAKE_UNVERIFIED'));
});

test('precise manual calculation weights decimal credits, includes F0 and excludes S/U from GPA', () => {
  const result = calculateScenario([], parseGradeScenario({ mode: 'MANUAL', additions: [
    { credits: 2.5, expectedGrade: 'A+', category: 'MAJOR_REQUIRED' },
    { credits: 1.5, expectedGrade: 'B0', category: 'GENERAL' },
    { credits: 1, expectedGrade: 'F0', category: 'MAJOR_ELECTIVE' },
    { credits: 2, expectedGrade: 'S' }, { credits: 1, expectedGrade: 'U' },
  ] }));
  assert.equal(result.after.earnedCredits, 6);
  assert.equal(result.after.gpa, 3.15);
  assert.deepEqual(result.after.gpaBasis, { gpaCredits: 5, gradePoints: 15.75 });
  assert.equal(result.after.majorGpa, 3.21);
  const passOnly = calculateScenario([], parseGradeScenario({ mode: 'MANUAL', additions: [{ credits: 1, expectedGrade: 'S' }] }));
  assert.equal(passOnly.after.gpa, null);
  assert.equal(passOnly.after.earnedCredits, 1);
});

test('unknown validity propagates null; partial forecasts leave untouched enrollments intact', () => {
  const rows = [course(1, { gradeValid: null }), course(2, { status: 'enrolled', grade: null, gradeValid: null }),
    course(3, { status: 'enrolled', grade: null, gradeValid: null })];
  const result = simulate(rows, { changes: [{ recordId: '2', expectedGrade: 'A0' }] });
  assert.equal(result.after.gpa, null);
  assert.equal(result.after.earnedCredits, null);
  assert.equal(result.after.enrolledCredits, 3);
  assert.equal(result.delta.gpa, null);
  assert.ok(result.warnings.some(w => w.code === 'GRADE_VALIDITY_UNKNOWN'));
});

test('request parser rejects malformed, duplicate, oversized, and incompatible operations', () => {
  const grade = { recordId: '1', expectedGrade: 'A+' };
  for (const body of [null, {}, { mode: 'WRONG' }, { changes: [grade] },
    { expectedStudentDataVersion: 1, changes: [grade, grade] },
    { expectedStudentDataVersion: 1, changes: [grade], waivers: [{ recordId: '1' }] },
    { expectedStudentDataVersion: 1, changes: [{ ...grade, recordId: '9223372036854775808' }] },
    { expectedStudentDataVersion: 1, retakes: [{ ...grade, expectedGrade: 'S' }] },
    { expectedStudentDataVersion: 1, changes: [{ ...grade, expectedGrade: 'X' }] },
    { mode: 'MANUAL', changes: [grade] }, { mode: 'MANUAL', additions: [{ credits: 3.33, expectedGrade: 'A+' }] },
    { mode: 'MANUAL', additions: [{ credits: 3, expectedGrade: 'A+', category: 'NOPE' }] },
    { mode: 'MANUAL', additions: Array(101).fill({ credits: 3, expectedGrade: 'A+' }) },
  ]) assert.throws(() => parseGradeScenario(body), code('INVALID_SIMULATION'));
});
