import { BadRequestException } from '@nestjs/common';
import { categories, type Category } from './grade-category';
import { gradePoints, normalizeGrade } from './grade-policy';

export interface ExpectedGrade { recordId: string; expectedGrade: string }
export interface Retake extends ExpectedGrade { enrolledRecordId?: string }
export interface Addition { credits: number; expectedGrade: string; category: Category }
export interface GradeScenario {
  mode: 'TRANSCRIPT' | 'MANUAL';
  expectedStudentDataVersion?: number;
  changes: ExpectedGrade[];
  retakes: Retake[];
  waivers: { recordId: string }[];
  additions: Addition[];
}

function invalid(message: string): never {
  throw new BadRequestException({ code: 'INVALID_SIMULATION', message });
}

function object(value: unknown, keys: string[]): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      Object.keys(value).some(key => !keys.includes(key))) invalid('시뮬레이션 요청 형식을 확인해 주세요.');
  return value as Record<string, unknown>;
}

function array(value: unknown): unknown[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 100) invalid('각 과목 목록은 최대 100개까지 입력할 수 있습니다.');
  return value;
}

function id(value: unknown): string {
  if (typeof value !== 'string' || !/^[1-9]\d{0,18}$/.test(value) ||
      BigInt(value) > 9223372036854775807n) invalid('과목 기록 ID가 올바르지 않습니다.');
  return value;
}

function grade(value: unknown, numericOnly = false): string {
  if (typeof value !== 'string' || value.length > 8) invalid('예상 성적을 선택해 주세요.');
  const normalized = normalizeGrade(value)!;
  if (!gradePoints.has(normalized) && (numericOnly || !['S', 'U'].includes(normalized))) {
    invalid('지원하지 않는 예상 성적입니다.');
  }
  return normalized === 'F' ? 'F0' : normalized;
}

export function parseGradeScenario(raw: unknown): GradeScenario {
  const body = object(raw, ['mode', 'expectedStudentDataVersion', 'changes', 'retakes', 'waivers', 'additions']);
  const mode = body.mode === undefined ? 'TRANSCRIPT' : body.mode;
  if (mode !== 'TRANSCRIPT' && mode !== 'MANUAL') invalid('계산 모드가 올바르지 않습니다.');
  const version = body.expectedStudentDataVersion;
  if (mode === 'TRANSCRIPT' && (typeof version !== 'number' || !Number.isSafeInteger(version) || version < 0)) {
    invalid('현재 학생 데이터 버전이 필요합니다.');
  }
  if (mode === 'MANUAL' && version !== undefined) invalid('직접 입력 모드에는 학생 데이터 버전을 지정할 수 없습니다.');

  const changes = array(body.changes).map(raw => {
    const item = object(raw, ['recordId', 'expectedGrade']);
    return { recordId: id(item.recordId), expectedGrade: grade(item.expectedGrade) };
  });
  const retakes = array(body.retakes).map(raw => {
    const item = object(raw, ['recordId', 'expectedGrade', 'enrolledRecordId']);
    return { recordId: id(item.recordId), expectedGrade: grade(item.expectedGrade, true),
      ...(item.enrolledRecordId !== undefined && { enrolledRecordId: id(item.enrolledRecordId) }) };
  });
  const waivers = array(body.waivers).map(raw => ({ recordId: id(object(raw, ['recordId']).recordId) }));
  const additions = array(body.additions).map(raw => {
    const item = object(raw, ['credits', 'expectedGrade', 'category']);
    const credits = item.credits;
    if (typeof credits !== 'number' || !Number.isFinite(credits) || credits < 0 || credits > 999.9 ||
        Math.abs(credits * 10 - Math.round(credits * 10)) > 1e-8) invalid('학점은 0~999.9 사이의 소수점 한 자리까지 입력해 주세요.');
    const category = item.category === undefined ? 'UNCLASSIFIED' : categories.find(value => value === item.category);
    if (!category) invalid('유효한 교과구분을 선택해 주세요.');
    return { credits: Math.round(credits * 10) / 10, expectedGrade: grade(item.expectedGrade), category };
  });
  const total = changes.length + retakes.length + waivers.length + additions.length;
  if (total < 1 || total > 100) invalid('시뮬레이션 과목은 1~100개까지 입력할 수 있습니다.');
  if (mode === 'MANUAL' && (changes.length || retakes.length || waivers.length)) {
    invalid('직접 입력 모드에서는 추가 과목만 계산할 수 있습니다.');
  }
  const ids = [...changes.map(item => item.recordId), ...retakes.flatMap(item =>
    item.enrolledRecordId === undefined ? [item.recordId] : [item.recordId, item.enrolledRecordId]), ...waivers.map(item => item.recordId)];
  if (new Set(ids).size !== ids.length) invalid('같은 과목 기록을 여러 번 변경할 수 없습니다.');
  return { mode, expectedStudentDataVersion: version as number | undefined, changes, retakes, waivers, additions };
}
