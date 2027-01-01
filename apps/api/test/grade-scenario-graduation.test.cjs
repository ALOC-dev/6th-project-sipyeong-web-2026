const assert = require('node:assert/strict');
const { test } = require('node:test');
const { runScenario, scenarioOptions } = require('../dist/grades/grade-scenario');
const { parseGradeScenario } = require('../dist/grades/grade-scenario-input');
const { calculateGraduationImpact, graduationWaiverRestriction, verifyScenarioSnapshot } = require('../dist/grades/grade-scenario-graduation');

const term = { year: 2026, termCode: '20' };
const course = (id, credits, categoryLabel, grade = 'C0') => ({ recordId: String(id), courseId: String(id),
  courseCode: `C${id}`, courseName: `Course ${id}`, credits, categoryLabel, grade, gradeValid: true,
  gradePoint: grade === 'C0' ? 2 : 4, semester: { semesterId: '1', year: 2025, termCode: '20' },
  documentType: 'transcript', status: 'completed', retake: false });
const rule = (code, fields) => ({ requirement_id: 1, rule_code: code, title: code,
  category_code: null, min_credits: null, min_count: null, min_gpa: null, min_volunteer_hours: null,
  volunteer_course_alternative: false, courses: [], options: [], ...fields });
const source = (row, categoryCode) => ({ record_id: row.recordId, course_id: Number(row.courseId), course_number_snapshot: row.courseCode,
  course_name_snapshot: row.courseName, credits: String(row.credits), grade: row.grade, grade_point: String(row.gradePoint),
  grade_valid: row.gradeValid, year: row.semester.year, term_code: row.semester.termCode, status: row.status,
  category_snapshot: row.categoryLabel, category_code: categoryCode });
const input = (records, requirements) => ({ studentDataVersion: 5, profile: null, records, languages: [], sets: [{}], requirements,
  creditPolicy: { max_liberal_credits: '48', source_url: 'https://www.uos.ac.kr' } });
const scenario = (rows, body, data) => runScenario(rows, parseGradeScenario({ expectedStudentDataVersion: 5, ...body }), graduationWaiverRestriction(data));

test('waiving excess liberal credits can improve GPA without lowering recognized credits', () => {
  const rows = [course(1, 48, '교양선택', 'A0'), course(2, 3, '교양선택'), course(3, 82, '전공선택', 'A0')];
  const data = input(rows.map(row => source(row, row.recordId === '3' ? 'major_elective' : 'liberal_elective')),
    [rule('total', { rule_type: 'total_credits', min_credits: '130' })]);
  verifyScenarioSnapshot(5, rows, data);
  const { projectedRows, result } = scenario(rows, { waivers: [{ recordId: '2' }] }, data);
  const impact = calculateGraduationImpact(data, term, projectedRows, true, rows);
  assert.equal(result.delta.earnedCredits, -3);
  assert.equal(impact.before.recognizedCredits, 130);
  assert.equal(impact.after.recognizedCredits, 130);
  assert.equal(impact.before.recognition.liberalExcess, 3);
  assert.equal(impact.after.recognition.liberalExcess, 0);
  assert.equal(impact.waiverCheck, 'NO_KNOWN_SHORTFALL');
  assert.equal(impact.officialEligibilityVerified, false);
  assert.equal(data.records[1].grade, 'C0');
});

test('retake failure removes a completed specific course and can lower GPA below requirement', () => {
  const rows = [course(1, 3, '전공필수'), course(2, 3, '전공선택')];
  const data = input(rows.map(row => source(row, row.recordId === '1' ? 'major_required' : 'major_elective')),
    [rule('mandatory', { rule_type: 'course_count', min_count: 1, courses: [{ course_id: 1, course_number: 'C1', course_name: 'Course 1' }] }),
      rule('gpa', { rule_type: 'minimum_gpa', min_gpa: '2.0' })]);
  const { projectedRows } = scenario(rows, { retakes: [{ recordId: '1', expectedGrade: 'F0' }] }, data);
  const impact = calculateGraduationImpact(data, term, projectedRows, false);
  assert.equal(impact.before.status, 'met');
  assert.equal(impact.after.status, 'unmet');
  assert.equal(impact.after.earnedCredits, 3);
  assert.equal(impact.after.gpa.overall, 1);
  assert.equal(impact.changedRequirements.length, 2);
  assert.equal(impact.waiverCheck, 'NOT_REQUESTED');
});

test('catalog classification restrictions and snapshot mismatch are enforced conservatively', () => {
  const rows = [course(1, 3, '전공선택'), course(2, 3, '전공선택')];
  const data = input([source(rows[0], 'major_required'), source(rows[1], 'major_elective')],
    [rule('mandatory', { rule_type: 'course_count', min_count: 1, courses: [{ course_id: 2, course_number: 'C2', course_name: 'Course 2' }] })]);
  assert.deepEqual(scenarioOptions(rows, graduationWaiverRestriction(data)).items.map(item => item.waiver.reason), ['REQUIRED_COURSE', 'REQUIRED_COURSE']);
  assert.throws(() => verifyScenarioSnapshot(6, rows, data), error => error.getResponse().code === 'STUDENT_DATA_CHANGED');
  assert.throws(() => verifyScenarioSnapshot(5, [{ ...rows[0], grade: 'A+' }, rows[1]], data), error => error.getResponse().code === 'STUDENT_DATA_CHANGED');
  const missing = { ...data, sets: [], requirements: [] };
  const result = calculateGraduationImpact(missing, term, rows, true, rows);
  assert.equal(result.coverage, 'UNAVAILABLE');
  assert.equal(result.waiverCheck, 'UNKNOWN');
});
