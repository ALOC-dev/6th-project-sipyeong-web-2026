import { BadRequestException } from '@nestjs/common';

export const DEFAULT_STD_RATIO = 0.2528;
export const MAX_SCORES = 1000;
export const RELATIVE_GROUPS = { A: [25, 35, 30], B: [35, 45, 40], C: [15, 25, 20], DF: [5, 15, 10] } as const;
type GradeGroup = keyof typeof RELATIVE_GROUPS;
export type CourseType = 'regular' | 'teacher' | 'graduate';
export type ScoreInput = { score: number; maxScore: number };
export type ScoreSheet = { scores: number[]; maxScore: number };
export type MidtermInput =
  | { method: 'RANK'; rank: number; enrollment: number }
  | { method: 'MEAN' | 'MEDIAN'; myScore: number; maxScore: number; center: number; standardDeviation?: number; enrollment?: number }
  | ({ method: 'SCORES'; myScore: number } & ScoreSheet);
export type ForecastInput = {
  weights: Record<'attendance' | 'assignment' | 'midterm' | 'final', number>;
  attendance?: ScoreInput;
  assignment?: ScoreInput;
  courseType: CourseType;
  gradeRatios: Record<GradeGroup, number>;
  aPlusShare: number;
  bPlusShare: number;
  finalMaxScore?: number;
  previousFinal?: ScoreSheet;
};
export type PredictionInput = { mode: 'BASIC' | 'PRECISE'; midterm: MidtermInput; forecast?: ForecastInput };

function invalid(message: string): never {
  throw new BadRequestException({ code: 'INVALID_PREDICTION', message });
}

function object(value: unknown, keys: string[]): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(key => !keys.includes(key))) {
    invalid('학점 예측 요청 형식을 확인해 주세요.');
  }
  return value as Record<string, unknown>;
}

function numeric(value: unknown, minimum: number, maximum: number, name: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < minimum || value > maximum) {
    invalid(`${name}은 ${minimum}~${maximum} 사이의 숫자로 입력해 주세요.`);
  }
  return value;
}
function integer(value: unknown, min: number, max: number, name: string): number {
  const n = numeric(value, min, max, name);
  if (!Number.isInteger(n)) invalid(`${name}은 정수로 입력해 주세요.`);
  return n;
}
function maxScore(value: unknown): number {
  return numeric(value, 0.01, 10000, '만점');
}
function score(value: unknown, maximum: number, name = '점수'): number {
  return numeric(value, 0, maximum, name);
}

// Accept only score values; do not silently extract scores from tables containing names or IDs.
function scores(value: unknown, maximum: number): number[] {
  let values: unknown[];
  if (typeof value === 'string') {
    if (value.length > 20000 || !value.trim()) invalid('점수표는 숫자만 최대 1,000개 입력해 주세요.');
    const tokens = value.trim().split(/[\s,]+/);
    if (tokens.some(token => !/^\d+(?:\.\d+)?$/.test(token))) invalid('점수 열만 복사해 주세요. 이름·학번·제목은 입력할 수 없습니다.');
    values = tokens.map(Number);
  } else if (Array.isArray(value)) values = value;
  else invalid('점수 목록을 입력해 주세요.');
  if (values.length < 2 || values.length > MAX_SCORES) invalid('점수는 2~1,000개 입력해 주세요.');
  return values.map(value => score(value, maximum));
}

function scoreSheet(raw: unknown): ScoreSheet {
  const obj = object(raw, ['scores', 'maxScore']);
  const maximum = maxScore(obj.maxScore);
  return { scores: scores(obj.scores, maximum), maxScore: maximum };
}

function assessment(raw: unknown, label: string): ScoreInput {
  const obj = object(raw, ['score', 'maxScore']);
  const maximum = maxScore(obj.maxScore);
  return { score: score(obj.score, maximum, label), maxScore: maximum };
}

function parseMidterm(mode: PredictionInput['mode'], raw: unknown): MidtermInput {
  if (mode === 'PRECISE') {
    const obj = object(raw, ['scores', 'myScore', 'maxScore']);
    const maximum = maxScore(obj.maxScore);
    const own = score(obj.myScore, maximum, '본인 점수');
    const list = scores(obj.scores, maximum);
    if (!list.includes(own)) invalid('점수표에는 본인 점수가 포함되어 있어야 합니다.');
    return { method: 'SCORES', maxScore: maximum, scores: list, myScore: own };
  }
  const body = object(raw, ['method', 'rank', 'enrollment', 'myScore', 'maxScore', 'center', 'standardDeviation']);
  if (body.method === 'RANK') {
    const obj = object(raw, ['method', 'rank', 'enrollment']);
    const enrollment = integer(obj.enrollment, 1, 10000, '수강 인원');
    return { method: 'RANK', enrollment, rank: integer(obj.rank, 1, enrollment, '등수') };
  }
  if (body.method !== 'MEAN' && body.method !== 'MEDIAN') invalid('등수·평균·중앙값 중 하나를 선택해 주세요.');
  const obj = object(raw, ['method', 'myScore', 'maxScore', 'center', 'standardDeviation', 'enrollment']);
  const maximum = maxScore(obj.maxScore);
  const standardDeviation = obj.standardDeviation === undefined ? undefined : numeric(obj.standardDeviation, 0, maximum, '표준편차');
  if (standardDeviation === 0) invalid('표준편차가 0이면 정규분포로 추정할 수 없습니다. 등수 또는 정밀 모드를 이용해 주세요.');
  return { method: body.method, maxScore: maximum, myScore: score(obj.myScore, maximum, '본인 점수'),
    center: score(obj.center, maximum, '평균·중앙값'), standardDeviation,
    enrollment: obj.enrollment === undefined ? undefined : integer(obj.enrollment, 1, 10000, '수강 인원') };
}

function parseForecast(raw: unknown, mode: PredictionInput['mode']): ForecastInput {
  const obj = object(raw, ['weights', 'attendance', 'assignment', 'courseType', 'gradeRatios', 'aPlusShare', 'bPlusShare', 'finalMaxScore', 'previousFinal']);
  const rawWeights = object(obj.weights, ['attendance', 'assignment', 'midterm', 'final']);
  const weights = { attendance: numeric(rawWeights.attendance, 0, 100, '출석 반영 비율'),
    assignment: numeric(rawWeights.assignment, 0, 100, '과제 반영 비율'), midterm: numeric(rawWeights.midterm, 0, 100, '중간 반영 비율'),
    final: numeric(rawWeights.final, 0, 100, '기말 반영 비율') };
  if (Math.abs(Object.values(weights).reduce((sum, n) => sum + n, 0) - 100) > 1e-8 || weights.final <= 0) {
    invalid('평가 비율 합계는 100%이어야 하며 기말 반영 비율은 0보다 커야 합니다.');
  }
  const courseType = obj.courseType === undefined ? 'regular' : obj.courseType;
  if (courseType !== 'regular' && courseType !== 'teacher' && courseType !== 'graduate') invalid('강좌 유형이 올바르지 않습니다.');
  const rawRatios = obj.gradeRatios === undefined ? null : object(obj.gradeRatios, Object.keys(RELATIVE_GROUPS));
  const gradeRatios = Object.fromEntries(Object.entries(RELATIVE_GROUPS).map(([group, [min, max, base]]) =>
    [group, rawRatios ? numeric(rawRatios[group], min, max, `${group} 등급 비율`) : base])) as ForecastInput['gradeRatios'];
  if (Math.abs(Object.values(gradeRatios).reduce((sum, n) => sum + n, 0) - 100) > 1e-8) invalid('등급 묶음 비율 합계는 100%이어야 합니다.');
  if (obj.previousFinal !== undefined && mode !== 'PRECISE') invalid('이전 기말 점수표는 정밀 모드에서만 입력할 수 있습니다.');
  return { weights, courseType, gradeRatios,
    aPlusShare: obj.aPlusShare === undefined ? 50 : numeric(obj.aPlusShare, 0, 100, 'A+ 세부 비중'),
    bPlusShare: obj.bPlusShare === undefined ? 50 : numeric(obj.bPlusShare, 0, 100, 'B+ 세부 비중'),
    attendance: obj.attendance === undefined ? undefined : assessment(obj.attendance, '출석 점수'),
    assignment: obj.assignment === undefined ? undefined : assessment(obj.assignment, '과제 점수'),
    finalMaxScore: obj.finalMaxScore === undefined ? undefined : maxScore(obj.finalMaxScore),
    previousFinal: obj.previousFinal === undefined ? undefined : scoreSheet(obj.previousFinal),
  };
}

export function parseGradePrediction(raw: unknown): PredictionInput {
  const body = object(raw, ['mode', 'midterm', 'forecast']);
  if (body.mode !== 'BASIC' && body.mode !== 'PRECISE') invalid('기본 또는 정밀 모드를 선택해 주세요.');
  return { mode: body.mode, midterm: parseMidterm(body.mode, body.midterm),
    forecast: body.forecast === undefined ? undefined : parseForecast(body.forecast, body.mode) };
}
