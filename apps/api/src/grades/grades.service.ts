import {
  BadRequestException, ConflictException, Injectable, NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { categories } from './grade-category';
import { filterGrades, summarizeGrades } from './grade-summary';
import { policyVersion } from './grade-policy';
import { presentRecord } from './grade-presenter';
import type { CategoryFilter } from './grade-category';
import type { GradeRow, SemesterRow } from './grade.types';
import { currentSubmissionTerm } from '../common/academic-term';
import { GradesStore } from './grades.store';
import { parseGradeScenario } from './grade-scenario-input';
import { calculateScenario, runScenario, scenarioOptions } from './grade-scenario';
import { GraduationService } from '../graduation/graduation.service';
import { calculateGraduationImpact, graduationWaiverRestriction, verifyScenarioSnapshot } from './grade-scenario-graduation';
import { parseGradePrediction } from './grade-prediction-input';
import { predictGrade } from './grade-prediction';

function categoryFilter(value: unknown): CategoryFilter | null {
  if (value === undefined) return null;
  if (value === 'MAJOR') return value;
  const category = categories.find(item => item === value);
  if (!category) throw new BadRequestException({ code: 'INVALID_QUERY', message: '올바른 교과구분을 선택해 주세요.' });
  return category;
}

function basis(studentDataVersion: number) {
  return { studentDataVersion, policyVersion, catalogVersion: 'UNAVAILABLE' };
}

function envelope<T>(data: T, nextCursor?: string | null) {
  return { data, meta: { requestId: randomUUID(), ...(nextCursor !== undefined && { nextCursor }) } };
}

const semesterNames = new Map([
  ['10', { term: 'FIRST', label: '1학기' }],
  ['20', { term: 'SECOND', label: '2학기' }],
  ['SUMMER', { term: 'SUMMER', label: '여름계절수업' }],
  ['WINTER', { term: 'WINTER', label: '겨울계절수업' }],
]);

function semesterView(row: SemesterRow) {
  const { term, label } = semesterNames.get(row.termCode) ?? { term: null, label: row.termCode };
  return { ...row, term, name: row.year + '학년도 ' + label, isCurrent: false };
}

function pagination(rawLimit: unknown, rawCursor: unknown) {
  const limit = rawLimit === undefined ? 20 :
    typeof rawLimit === 'string' && /^\d{1,3}$/.test(rawLimit) ? Number(rawLimit) : NaN;
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
    throw new BadRequestException({ code: 'INVALID_QUERY', message: '조회 개수는 1~100 사이여야 합니다.' });
  }
  let cursor: [scope: string, offset: number] | null = null;
  if (rawCursor !== undefined) {
    if (typeof rawCursor !== 'string' || !/^[A-Za-z0-9_-]{1,1024}$/.test(rawCursor)) {
      throw new BadRequestException({ code: 'INVALID_QUERY', message: '페이지 커서가 올바르지 않습니다.' });
    }
    let saved: unknown;
    try {
      saved = JSON.parse(Buffer.from(rawCursor, 'base64url').toString('utf8'));
    } catch {
      throw new BadRequestException({ code: 'INVALID_QUERY', message: '페이지 커서가 올바르지 않습니다.' });
    }
    if (!Array.isArray(saved) || saved.length !== 2 || typeof saved[0] !== 'string' ||
        !Number.isSafeInteger(saved[1]) || saved[1] < 1) {
      throw new BadRequestException({ code: 'INVALID_QUERY', message: '페이지 커서가 올바르지 않습니다.' });
    }
    cursor = [saved[0], saved[1]];
  }
  return { limit, cursor };
}

function paginate<T>(items: T[], { limit, cursor }: ReturnType<typeof pagination>, scope: string) {
  if (cursor && (cursor[0] !== scope || cursor[1] >= items.length)) {
    throw new ConflictException({ code: 'CURSOR_STALE', message: '조회 조건이 변경되었습니다. 다시 조회해 주세요.' });
  }
  const offset = cursor?.[1] ?? 0;
  const next = offset + limit;
  const nextCursor = next < items.length ? Buffer.from(JSON.stringify([scope, next])).toString('base64url') : null;
  return { items: items.slice(offset, next), nextCursor };
}

@Injectable()
export class GradesService {
  constructor(private readonly store: GradesStore, private readonly graduation: GraduationService) {}

  prediction(raw: unknown) {
    // Pure, request-scoped computation. Do not store or log pasted class scores.
    return envelope(predictGrade(parseGradePrediction(raw)));
  }

  async simulationOptions(userId: string) {
    const snapshot = await this.store.read(userId, null);
    const graduation = await this.graduation.load(userId);
    verifyScenarioSnapshot(snapshot.studentDataVersion, snapshot.rows, graduation);
    return envelope({ basis: basis(snapshot.studentDataVersion), ...scenarioOptions(snapshot.rows, graduationWaiverRestriction(graduation)) });
  }

  async simulation(userId: string, raw: unknown) {
    const input = parseGradeScenario(raw);
    if (input.mode === 'MANUAL') return envelope({ basis: null, ...calculateScenario([], input), graduationImpact: null });
    const snapshot = await this.store.read(userId, null);
    if (snapshot.studentDataVersion !== input.expectedStudentDataVersion) {
      throw new ConflictException({ code: 'STUDENT_DATA_CHANGED', message: '성적 데이터가 변경되었습니다. 다시 조회해 주세요.' });
    }
    const graduation = await this.graduation.load(userId);
    verifyScenarioSnapshot(snapshot.studentDataVersion, snapshot.rows, graduation);
    const restrict = graduationWaiverRestriction(graduation);
    const { result, projectedRows } = runScenario(snapshot.rows, input, restrict);
    const withoutWaivers = input.waivers.length ? runScenario(snapshot.rows, { ...input, waivers: [] }, restrict).projectedRows : undefined;
    const graduationImpact = calculateGraduationImpact(graduation, currentSubmissionTerm(), projectedRows, input.waivers.length > 0, withoutWaivers);
    if (graduationImpact.waiverCheck === 'AT_RISK') result.warnings.push({ code: 'WAIVER_GRADUATION_RISK',
      message: '학점취소로 충족한 졸업요건을 놓치거나 부족분이 늘어납니다. 실제 신청이 제한될 수 있습니다.', relatedIds: input.waivers.map(item => item.recordId) });
    if (graduationImpact.omittedManualAdditions > 0) result.warnings.push({ code: 'MANUAL_ADDITIONS_EXCLUDED_FROM_GRADUATION',
      message: '과목 식별 정보가 없는 직접 추가 과목은 졸업요건 계산에서 제외했습니다.', relatedIds: [] });
    return envelope({ basis: basis(snapshot.studentDataVersion), ...result, graduationImpact });
  }

  async summary(userId: string, queryCategory: unknown) {
    const filter = categoryFilter(queryCategory);
    const snapshot = await this.store.read(userId, null);
    const result = summarizeGrades(filterGrades(snapshot.rows, filter), filter);
    return envelope({
      basis: basis(snapshot.studentDataVersion), filter: { category: filter }, currentTerm: currentSubmissionTerm(),
      ...result, requiredCredits: null, remainingCredits: null, creditProgressPercent: null,
      warnings: [...result.warnings, {
        code: 'REQUIREMENT_CREDITS_UNAVAILABLE', message: '졸업 기준학점은 아직 반영되지 않았습니다.', relatedIds: [],
      }],
    });
  }

  async semesters(
    userId: string,
    queryCategory: unknown,
    limit: unknown,
    cursor: unknown,
  ) {
    const filter = categoryFilter(queryCategory);
    const paging = pagination(limit, cursor);
    const snapshot = await this.store.read(userId, null);
    const bySemester = new Map<string, GradeRow[]>();
    for (const row of filterGrades(snapshot.rows, filter)) {
      const key = row.semester.semesterId;
      const current = bySemester.get(key);
      if (current) current.push(row);
      else bySemester.set(key, [row]);
    }
    const scope = JSON.stringify([userId, basis(snapshot.studentDataVersion), null, filter]);
    const page = paginate([...bySemester.values()], paging, scope);
    const items = page.items.map(rows => ({ semester: semesterView(rows[0].semester), ...summarizeGrades(rows, filter) }));
    return envelope({ items, basis: basis(snapshot.studentDataVersion) }, page.nextCursor);
  }

  async semester(
    userId: string,
    semesterId: string,
    queryCategory: unknown,
    limit: unknown,
    cursor: unknown,
  ) {
    if (!/^[1-9]\d{0,9}$/.test(semesterId) || Number(semesterId) > 2147483647) {
      throw new BadRequestException({ code: 'INVALID_QUERY', message: '학기 ID가 올바르지 않습니다.' });
    }
    const filter = categoryFilter(queryCategory);
    const paging = pagination(limit, cursor);
    const snapshot = await this.store.read(userId, semesterId);
    if (!snapshot.semester) throw new NotFoundException('존재하지 않는 학기입니다.');
    const rows = filterGrades(snapshot.rows, filter);
    const gradeBasis = basis(snapshot.studentDataVersion);
    const scope = JSON.stringify([userId, gradeBasis, semesterId, filter]);
    const page = paginate(rows, paging, scope);
    const { warnings, ...summary } = summarizeGrades(rows, filter);
    return envelope({
      semester: semesterView(snapshot.semester), summary, items: page.items.map(presentRecord), basis: gradeBasis, warnings,
    }, page.nextCursor);
  }
}
