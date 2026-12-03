import type { GradeRow } from './grade.types';
import { categoryFor, selectedCategories } from './grade-category';
import type { CategoryFilter } from './grade-category';
import { gradeScale } from './grade-policy';
import { summarizeGradeTotals } from './grade-calculator';

export function summarizeGrades(rows: GradeRow[], filter: CategoryFilter | null) {
  const byCategory = selectedCategories(filter).map(category => {
    const { earnedCredits, enrolledCredits } = summarizeGradeTotals(rows.filter(row => categoryFor(row.categoryLabel) === category));
    return { category, earnedCredits, enrolledCredits, requiredCredits: null, remainingCredits: null };
  });
  const { missingValidity, gradeUnknown, ...summary } = summarizeGradeTotals(rows);
  const warnings = [];
  if (missingValidity.length) warnings.push({
    code: 'GRADE_VALIDITY_UNKNOWN', message: '성적 유효 여부를 확인할 수 없습니다. 성적표를 다시 올려 주세요.',
    relatedIds: missingValidity,
  });
  if (gradeUnknown.length) warnings.push({
    code: 'GRADE_POLICY_UNKNOWN', message: '집계 규칙이 확인되지 않은 성적이 있습니다.', relatedIds: gradeUnknown,
  });

  return { ...summary, gradeScale, byCategory, warnings };
}

export function filterGrades(rows: GradeRow[], filter: CategoryFilter | null) {
  const selected = selectedCategories(filter);
  return rows.filter(row => selected.includes(categoryFor(row.categoryLabel)));
}
