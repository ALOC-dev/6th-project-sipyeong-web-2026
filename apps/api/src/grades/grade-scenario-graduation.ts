import { ConflictException } from '@nestjs/common';
import type { AcademicTerm } from '../common/academic-term';
import { calculateAcademicProgress } from '../graduation/graduation.calculator';
import type { CourseRecord, GraduationInput } from '../graduation/graduation.types';
import type { GradeRow } from './grade.types';

// Compare the transcript and graduation reads before combining them. The latter
// includes catalog classifications, graduation policy and the student version
// from a single repeatable-read transaction.
export function verifyScenarioSnapshot(version: number, rows: GradeRow[], input: GraduationInput) {
  const records = new Map(input.records.map(record => [String(record.record_id), record]));
  if (input.studentDataVersion !== version || records.size !== rows.length || input.records.length !== rows.length ||
      rows.some(row => {
        const source = records.get(row.recordId);
        return !source || source.course_number_snapshot !== row.courseCode || source.course_name_snapshot !== row.courseName ||
          Number(source.credits) !== row.credits || source.grade !== row.grade || source.grade_valid !== row.gradeValid ||
          source.status !== row.status || source.year !== row.semester.year || source.term_code !== row.semester.termCode ||
          (source.course_id == null ? null : String(source.course_id)) !== row.courseId ||
          (source.category_snapshot ?? null) !== row.categoryLabel;
      })) {
    throw new ConflictException({ code: 'STUDENT_DATA_CHANGED', message: '성적 및 졸업요건 데이터가 변경되었습니다. 다시 조회해 주세요.' });
  }
}

export function graduationWaiverRestriction(input: GraduationInput) {
  const records = new Map(input.records.map(record => [String(record.record_id), record]));
  return (row: GradeRow): string | null => {
    const record = records.get(row.recordId);
    if (record?.category_code === 'major_required' || record?.category_code === 'liberal_required') return 'REQUIRED_COURSE';
    // A complete course-count requirement explicitly requiring every listed
    // course is not an elective choice. Other grouped requirements are assessed
    // in the resulting graduation impact instead of being blanket-blocked.
    if (input.requirements.some(rule => rule.rule_type === 'course_count' && rule.courses.length > 0 &&
      rule.min_count === rule.courses.length && rule.courses.some(course =>
        record?.course_id != null ? course.course_id === record.course_id : course.course_number === row.courseCode))) {
      return 'REQUIRED_COURSE';
    }
    return null;
  };
}

function applyRows(input: GraduationInput, projected: GradeRow[]) {
  const records = new Map(input.records.map(row => [String(row.record_id), row]));
  const result: CourseRecord[] = [];
  let omittedManualAdditions = 0;
  for (const row of projected) {
    if (row.recordId.startsWith('manual:')) {
      // Category and credit amount alone cannot identify a course or a rule.
      omittedManualAdditions++;
      continue;
    }
    const originalId = row.recordId.startsWith('retake:') ? row.recordId.slice(7) : row.recordId;
    const source = records.get(originalId);
    if (!source) throw new ConflictException({ code: 'STUDENT_DATA_CHANGED', message: '졸업요건 데이터와 성적 기록이 일치하지 않습니다.' });
    result.push({ ...source, record_id: row.recordId, grade: row.grade, grade_valid: row.gradeValid,
      grade_point: row.gradePoint === null ? null : String(row.gradePoint), status: row.status });
  }
  return { records: result, omittedManualAdditions };
}

function summary(progress: ReturnType<typeof calculateAcademicProgress>) {
  const { credits, graduation, gpa } = progress;
  return { status: graduation.status, requirementSet: graduation.requirementSet,
    recognizedCredits: credits.recognized, recognition: credits.recognition, earnedCredits: credits.earned,
    projectedCredits: credits.projected, remainingCredits: graduation.remainingCredits,
    progressPercent: graduation.progressPercent, gpa, counts: graduation.counts,
    requirements: graduation.requirements, warnings: graduation.warnings };
}

export function calculateGraduationImpact(input: GraduationInput, term: AcademicTerm, projected: GradeRow[], hasWaivers: boolean,
  withoutWaivers?: GradeRow[]) {
  const applied = applyRows(input, projected);
  const before = summary(calculateAcademicProgress(input, term));
  const after = summary(calculateAcademicProgress({ ...input, records: applied.records }, term));
  const comparable = input.sets.length === 1 && after.requirements.length > 0;
  const changed = before.requirements.flatMap((rule, index) => {
    const next = after.requirements[index];
    return JSON.stringify(rule) === JSON.stringify(next) ? [] : [{ code: rule.code, title: rule.title, before: rule, after: next }];
  });
  const noWaiver = withoutWaivers ? summary(calculateAcademicProgress({ ...input, records: applyRows(input, withoutWaivers).records }, term)) : before;
  const affected = hasWaivers ? noWaiver.requirements.flatMap((rule, index) => {
    const next = after.requirements[index];
    const less = (a: number | null, b: number | null) => a !== null && b !== null && b < a;
    const lost = next.status === 'unmet' && (rule.status === 'met' || rule.status === 'expected' ||
      less(rule.currentValue, next.currentValue) || less(rule.projectedValue, next.projectedValue));
    return lost ? [next.code] : [];
  }) : [];
  // A warning is intentional: this previews possible future plans, not an
  // application or an official confirmation of graduation readiness.
  const waiverCheck = !hasWaivers ? 'NOT_REQUESTED' : affected.length ? 'AT_RISK' :
    !comparable || applied.omittedManualAdditions > 0 || after.status !== 'met' ? 'UNKNOWN' : 'NO_KNOWN_SHORTFALL';
  return { coverage: !comparable ? 'UNAVAILABLE' : applied.omittedManualAdditions > 0 ? 'PARTIAL' : 'EVALUATED',
    simulated: true, officialEligibilityVerified: false, omittedManualAdditions: applied.omittedManualAdditions,
    before, after, changedRequirements: changed, waiverCheck, waiverRiskRuleCodes: affected };
}
