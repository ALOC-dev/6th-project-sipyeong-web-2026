import { UnprocessableEntityException } from '@nestjs/common';
import { categoryFor, type Category } from './grade-category';
import type { GradeScenario } from './grade-scenario-input';
import { gradePoints, normalizeGrade } from './grade-policy';
import { filterGrades, summarizeGrades } from './grade-summary';
import { presentRecord } from './grade-presenter';
import type { GradeRow } from './grade.types';

export const scenarioPolicy = {
  version: 'uos-grade-scenario-v2',
  retakeMaximumOriginalGrade: 'C+',
  retakeSource: 'https://rule.uos.ac.kr/lmxsrv/law/lawFullContent.srv?SEQ=24&SEQ_HISTORY=2070',
  waiver: {
    status: 'ANNOUNCED' as const, effectiveFrom: { year: 2027, termCode: '10' },
    maximumCredits: 6, maximumApplications: 1, minimumCompletedSemesters: 7,
    eligibilityVerified: false,
    sourceUrls: ['https://press.uos.ac.kr/news/articleView.html?idxno=14853', 'https://press.uos.ac.kr/news/articleView.html?idxno=14767'],
  },
};

const categoryLabels: Record<Category, string | null> = {
  MAJOR_REQUIRED: '전공필수', MAJOR_ELECTIVE: '전공선택', GENERAL: '교양', OTHER: '기타', UNCLASSIFIED: null,
};

const gradeOf = (row: GradeRow) => normalizeGrade(row.grade) ?? '';
const labelOf = (row: GradeRow) => row.categoryLabel?.normalize('NFKC').replace(/\s+/g, '') ?? '';
const sameCourse = (a: GradeRow, b: GradeRow) => a.courseCode === b.courseCode &&
  a.courseName === b.courseName && a.credits === b.credits;
const activeCompleted = (row: GradeRow) => row.status === 'completed' && row.gradeValid !== false && gradeOf(row) !== 'W';
const cancelledTranscript = (row: GradeRow, rows: GradeRow[]) => rows.some(other =>
  other.courseCode === row.courseCode && other.documentType === 'transcript' && gradeOf(other) === 'W');
const termOrder = new Map([['10', 1], ['SUMMER', 2], ['20', 3], ['WINTER', 4]]);
function laterTerm(previous: GradeRow, next: GradeRow) {
  const before = termOrder.get(previous.semester.termCode);
  const after = termOrder.get(next.semester.termCode);
  return before !== undefined && after !== undefined && next.semester.year * 4 + after > previous.semester.year * 4 + before;
}

function retakeReason(row: GradeRow, rows: GradeRow[]): string | null {
  // W on a completed transcript may be an official credit cancellation. Do not
  // conflate a withdrawn enrollment with a cancelled earned credit.
  if (cancelledTranscript(row, rows)) {
    return 'CANCELLED_COURSE_RETAKE_UNVERIFIED';
  }
  if (!activeCompleted(row) || row.gradeValid !== true || row.credits <= 0) return 'INVALID_OR_INCOMPLETE_RECORD';
  const points = gradePoints.get(gradeOf(row));
  if (points === undefined || points > 25) return 'ORIGINAL_GRADE_NOT_ELIGIBLE';
  if (rows.some(other => other.recordId !== row.recordId && activeCompleted(other) && other.courseCode === row.courseCode)) {
    return 'AMBIGUOUS_PRIOR_RECORD';
  }
  const enrolled = rows.filter(other => other.status === 'enrolled' && other.courseCode === row.courseCode);
  if (enrolled.length > 1 || enrolled.some(other => !sameCourse(row, other) || !laterTerm(row, other))) return 'AMBIGUOUS_ENROLLED_RETAKE';
  return null;
}

export type WaiverRestriction = (row: GradeRow) => string | null;

function waiverReason(row: GradeRow, restrict?: WaiverRestriction): string | null {
  if (!activeCompleted(row) || row.gradeValid !== true || row.credits <= 0) return 'INVALID_OR_INCOMPLETE_RECORD';
  const category = categoryFor(row.categoryLabel);
  const label = labelOf(row);
  if (category === 'MAJOR_REQUIRED' || ['교양필수', '교필', '기초교양'].includes(label)) return 'REQUIRED_COURSE';
  if (/캡스톤|종합설계|capstone/i.test(row.courseName.normalize('NFKC').replace(/\s+/g, ''))) return 'SPECIAL_COURSE';
  const restriction = restrict?.(row);
  if (restriction) return restriction;
  if (category !== 'MAJOR_ELECTIVE' && !['교양선택', '교선', '일반선택', '일선', '자유선택'].includes(label)) {
    return 'COURSE_ELIGIBILITY_UNKNOWN';
  }
  if (gradeOf(row) !== 'S' && (gradePoints.get(gradeOf(row)) ?? 0) <= 0) return 'EARNED_CREDIT_REQUIRED';
  return null;
}

function enrollmentReason(row: GradeRow, rows: GradeRow[]): string | null {
  if (row.status !== 'enrolled') return 'NOT_ENROLLED';
  if (cancelledTranscript(row, rows)) return 'CANCELLED_COURSE_RETAKE_UNVERIFIED';
  if (row.retake === true || rows.some(other => activeCompleted(other) && other.courseCode === row.courseCode)) {
    return 'RETAKE_REQUIRES_EXPLICIT_REPLACEMENT';
  }
  return null;
}

export function scenarioOptions(rows: GradeRow[], restrict?: WaiverRestriction) {
  return {
    policy: scenarioPolicy,
    items: rows.filter(row => row.status !== 'withdrawn').map(row => {
      const retake = retakeReason(row, rows);
      const waiver = waiverReason(row, restrict);
      const forecast = enrollmentReason(row, rows);
      return {
        ...presentRecord(row), semester: row.semester,
        retake: { eligible: retake === null, reason: retake,
          enrolledRecordId: retake === null ? rows.find(other => other.status === 'enrolled' && sameCourse(row, other))?.recordId ?? null : null },
        // Even potentially eligible courses require an official application check.
        waiver: { potentiallyEligible: waiver === null, reason: waiver },
        forecast: { eligible: forecast === null, reason: forecast },
      };
    }),
  };
}

function fail(code: string, message: string): never {
  throw new UnprocessableEntityException({ code, message });
}

function totals(rows: GradeRow[]) {
  const summary = summarizeGrades(rows, null);
  const major = summarizeGrades(filterGrades(rows, 'MAJOR'), 'MAJOR');
  return { ...summary, majorGpa: major.gpa, majorGpaBasis: major.gpaBasis,
    majorEarnedCredits: major.earnedCredits };
}

function completed(row: GradeRow, grade: string): GradeRow {
  return { ...row, grade, gradePoint: gradePoints.has(grade) ? gradePoints.get(grade)! / 10 : null,
    gradeValid: true, status: 'completed' };
}

function delta(before: number | null, after: number | null, precision: number): number | null {
  if (before === null || after === null) return null;
  const factor = 10 ** precision;
  return Math.round((after - before) * factor) / factor;
}

export function runScenario(rows: GradeRow[], input: GradeScenario, restrict?: WaiverRestriction) {
  const original = new Map(rows.map(row => [row.recordId, row]));
  const projected = new Map(original);
  const get = (id: string): GradeRow => original.get(id) ?? fail('INVALID_RECORD', '선택한 본인 과목 기록을 확인해 주세요.');
  const warnings: { code: string; message: string; relatedIds: string[] }[] = [];
  let waivedUnits = 0;

  for (const item of input.changes) {
    const row = get(item.recordId);
    const reason = enrollmentReason(row, rows);
    if (reason) fail(reason, '수강 중인 일반 과목만 예상 성적을 지정할 수 있습니다. 재수강은 기존 과목을 연결해 주세요.');
    projected.set(row.recordId, completed(row, item.expectedGrade));
  }

  for (const item of input.retakes) {
    const row = get(item.recordId);
    const reason = retakeReason(row, rows);
    if (reason) fail(reason, '유효한 C+ 이하 성적의 동일 과목만 재수강 시뮬레이션에 사용할 수 있습니다.');
    const enrolled = rows.find(other => other.status === 'enrolled' && sameCourse(row, other));
    if (item.enrolledRecordId !== enrolled?.recordId) {
      fail('RETAKE_LINK_REQUIRED', '이미 수강 중인 동일 과목이 있다면 해당 기록을 재수강에 연결해 주세요.');
    }
    // A retake replaces the old result even if the new result is lower or F0.
    projected.set(row.recordId, { ...row, gradeValid: false });
    const target = enrolled ?? { ...row, recordId: `retake:${row.recordId}`, retake: true };
    projected.set(target.recordId, completed(target, item.expectedGrade));
  }

  for (const item of input.waivers) {
    const row = get(item.recordId);
    const reason = waiverReason(row, restrict);
    if (reason) fail(reason, '학점포기 시뮬레이션 대상 교과목인지 확인해 주세요.');
    if (rows.some(other => other.status === 'enrolled' && other.courseCode === row.courseCode)) {
      fail('WAIVER_RETAKE_CONFLICT', '동일 과목의 수강 중 기록이 있어 학점포기와 함께 계산할 수 없습니다.');
    }
    waivedUnits += Math.round(row.credits * 10);
    projected.set(row.recordId, { ...row, grade: 'W', gradeValid: false, status: 'withdrawn', gradePoint: null });
  }
  if (waivedUnits > scenarioPolicy.waiver.maximumCredits * 10) fail('WAIVER_LIMIT_EXCEEDED', '학점포기는 최대 6학점까지 시뮬레이션할 수 있습니다.');
  if (input.waivers.length) warnings.push({ code: 'WAIVER_POLICY_UNVERIFIED',
    message: '2027학년도 시행 예정 기준의 가상 계산입니다. 7학기 수료·재학 여부·기존 신청 이력·장학금 지원 과목·졸업 가능 여부 등 실제 신청 자격은 대학에서 확인해야 합니다.',
    relatedIds: input.waivers.map(item => item.recordId) });
  if (input.retakes.length) warnings.push({ code: 'RETAKE_SIMULATION_ONLY',
    message: '동일 과목 재수강 기준으로 계산했습니다. 지정 대체과목은 대학 확인이 필요합니다.',
    relatedIds: input.retakes.map(item => item.recordId) });

  input.additions.forEach((item, index) => {
    const recordId = `manual:${index + 1}`;
    projected.set(recordId, completed({ recordId, semester: { semesterId: 'manual', year: 0, termCode: 'MANUAL' },
      courseId: null, courseName: '', courseCode: '', categoryLabel: categoryLabels[item.category], credits: item.credits,
      grade: null, gradeValid: null, gradePoint: null, retake: null, status: 'enrolled', documentType: 'transcript',
    }, item.expectedGrade));
  });

  const before = totals(rows);
  const after = totals([...projected.values()]);
  return { projectedRows: [...projected.values()], result: { mode: input.mode, policy: scenarioPolicy, before, after, waivedCredits: waivedUnits / 10,
    delta: { gpa: delta(before.gpa, after.gpa, 2), majorGpa: delta(before.majorGpa, after.majorGpa, 2),
      earnedCredits: delta(before.earnedCredits, after.earnedCredits, 1),
      majorEarnedCredits: delta(before.majorEarnedCredits, after.majorEarnedCredits, 1) },
    warnings: [...after.warnings, ...warnings],
  } };
}

export function calculateScenario(rows: GradeRow[], input: GradeScenario, restrict?: WaiverRestriction) {
  return runScenario(rows, input, restrict).result;
}
