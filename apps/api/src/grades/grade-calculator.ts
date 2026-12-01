import type { GradeRow } from './grade.types';
import { gradePoints, normalizeGrade } from './grade-policy';

export function summarizeGradeTotals(rows: readonly Pick<GradeRow, 'recordId' | 'credits' | 'grade' | 'gradeValid' | 'status'>[]) {
  let earned = 0;
  let enrolled = 0;
  let gpaCredits = 0;
  let weightedPoints = 0;
  let earnedUnknown = false;
  let gpaUnknown = false;
  const missingValidity: string[] = [];
  const gradeUnknown: string[] = [];

  for (const row of rows) {
    const credits = Math.round(row.credits * 10);
    if (row.status === 'enrolled') {
      enrolled += credits;
      continue;
    }
    if (row.status === 'withdrawn' || row.gradeValid === false || credits === 0) continue;
    const grade = normalizeGrade(row.grade);
    const points = grade === null ? undefined : gradePoints.get(grade);
    if (grade === 'U' || grade === 'W') continue;
    if (row.gradeValid === null) {
      missingValidity.push(row.recordId);
      earnedUnknown ||= grade === 'S' || points === undefined || points > 0;
      gpaUnknown ||= grade !== 'S';
      continue;
    }
    if (grade === 'S') {
      earned += credits;
    } else if (points !== undefined) {
      if (points > 0) earned += credits;
      gpaCredits += credits;
      weightedPoints += points * credits;
    } else {
      gradeUnknown.push(row.recordId);
      earnedUnknown = true;
      gpaUnknown = true;
    }
  }

  return {
    earnedCredits: earnedUnknown ? null : earned / 10,
    enrolledCredits: enrolled / 10,
    gpa: gpaUnknown || gpaCredits === 0 ? null : Math.round(weightedPoints * 10 / gpaCredits) / 100,
    gpaBasis: gpaUnknown ? null : { gpaCredits: gpaCredits / 10, gradePoints: weightedPoints / 100 },
    missingValidity, gradeUnknown,
  };
}

