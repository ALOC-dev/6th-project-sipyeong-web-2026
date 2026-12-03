import type { GradeRow } from './grade.types';
import { normalizeGrade } from './grade-policy';
import { categoryFor } from './grade-category';

export function presentRecord(row: GradeRow) {
  const grade = normalizeGrade(row.grade);
  let status: 'ENROLLED' | 'WITHDRAWN' | 'FAILED' | 'COMPLETED' = 'COMPLETED';
  if (row.status === 'enrolled') status = 'ENROLLED';
  if (row.status === 'withdrawn' || (row.status === 'completed' && grade === 'W')) status = 'WITHDRAWN';
  if (row.status === 'completed' && (grade === 'F0' || grade === 'F' || grade === 'U')) status = 'FAILED';
  return {
    recordId: row.recordId, courseId: row.courseId, courseCode: row.courseCode,
    courseName: row.courseName, semesterId: row.semester.semesterId, credits: row.credits,
    category: categoryFor(row.categoryLabel), grade: status === 'WITHDRAWN' ? null : row.grade,
    gradePoint: row.gradePoint, gradeValid: row.gradeValid, status,
    source: row.documentType === 'transcript' ? 'TRANSCRIPT' : 'TIMETABLE',
  };
}

