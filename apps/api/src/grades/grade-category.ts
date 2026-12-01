export const categories = ['MAJOR_REQUIRED', 'MAJOR_ELECTIVE', 'GENERAL', 'OTHER', 'UNCLASSIFIED'] as const;
export type Category = typeof categories[number];
export type CategoryFilter = Category | 'MAJOR';

const labels = new Map<string, Category>([
  ['전공필수', 'MAJOR_REQUIRED'], ['전필', 'MAJOR_REQUIRED'],
  ['전공선택', 'MAJOR_ELECTIVE'], ['전선', 'MAJOR_ELECTIVE'],
  ['교양', 'GENERAL'], ['교양필수', 'GENERAL'], ['교필', 'GENERAL'],
  ['교양선택', 'GENERAL'], ['교선', 'GENERAL'], ['기초교양', 'GENERAL'],
  ['일반선택', 'OTHER'], ['일선', 'OTHER'], ['자유선택', 'OTHER'],
  ['교직', 'OTHER'], ['ROTC', 'OTHER'], ['기타', 'OTHER'], ['기타(교직,ROTC)', 'OTHER'],
]);

export function categoryFor(label: string | null): Category {
  const normalized = label?.normalize('NFKC').replace(/\s+/g, '').toUpperCase() ?? '';
  return labels.get(normalized) ?? 'UNCLASSIFIED';
}

export function selectedCategories(filter: CategoryFilter | null): readonly Category[] {
  if (filter === 'MAJOR') return ['MAJOR_REQUIRED', 'MAJOR_ELECTIVE'];
  return filter === null ? categories : [filter];
}

