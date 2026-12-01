// UOS academic rules, article 46, and the official grades table.
export const gradePoints = new Map([
  ['A+', 45], ['A0', 40], ['B+', 35], ['B0', 30], ['C+', 25], ['C0', 20],
  ['D+', 15], ['D0', 10], ['F0', 0], ['F', 0],
]);

export const policyVersion = 'uos-basic-grades-v1';
export const gradeScale = 4.5;

export function normalizeGrade(grade: string | null) {
  return grade?.normalize('NFKC').trim().toUpperCase() ?? null;
}

