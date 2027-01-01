import { DEFAULT_STD_RATIO, type ForecastInput, type MidtermInput, type PredictionInput } from './grade-prediction-input';
import { inverseNormalTail, normalTail, scoreDistribution, statistics } from './grade-prediction-statistics';

type Warning = { code: string; message: string };
type Position = {
  method: MidtermInput['method']; enrollment: number | null; topPercent: number; rank: number | null;
  rankType: 'OBSERVED' | 'ESTIMATED' | 'UNAVAILABLE'; higherCount: number | null; tiedCount: number | null;
  mean: number | null; standardDeviation: number | null; deviationSource: 'PROVIDED' | 'DEFAULT' | 'POPULATION' | null;
  meanSource: 'MEAN' | 'MEDIAN_AS_MEAN' | 'POPULATION' | null; maxScore: number | null; myScore: number | null; zScore: number | null;
};
type ScoreModel = { kind: 'EMPIRICAL_PREVIOUS_FINAL'; maxScore: number; previousMaxScore: number; scores: number[]; mean: number; standardDeviation: number;
  midtermMeanAtFinalScale: number | null; midtermDeviationAtFinalScale: number | null }
  | { kind: 'NORMAL_MIDTERM_PROXY'; maxScore: number; mean: number; standardDeviation: number }
  | { kind: 'UNAVAILABLE'; maxScore: number | null };

function locate(midterm: MidtermInput, warnings: Warning[]): { position: Position; distribution: ReturnType<typeof scoreDistribution> | null } {
  if (midterm.method === 'RANK') return { position: { method: 'RANK', enrollment: midterm.enrollment,
    topPercent: midterm.rank / midterm.enrollment * 100, rank: midterm.rank, rankType: 'OBSERVED', higherCount: midterm.rank - 1,
    tiedCount: null, mean: null, standardDeviation: null, deviationSource: null, meanSource: null, maxScore: null, myScore: null, zScore: null }, distribution: null };
  if (midterm.method === 'SCORES') {
    const distribution = scoreDistribution(midterm.scores, midterm.maxScore, midterm.myScore);
    const { stats } = distribution;
    if (stats.standardDeviation === 0) warnings.push({ code: 'ZERO_VARIANCE', message: '모든 점수가 같아 정규분포 곡선을 그릴 수 없습니다. 실제 공동 등수만 표시합니다.' });
    return { distribution, position: { method: 'SCORES', enrollment: stats.enrollment, topPercent: distribution.topPercent,
      rank: distribution.rank, rankType: 'OBSERVED', higherCount: distribution.higherCount, tiedCount: distribution.tiedCount,
      mean: stats.mean, standardDeviation: stats.standardDeviation, deviationSource: 'POPULATION', meanSource: 'POPULATION',
      maxScore: midterm.maxScore, myScore: midterm.myScore, zScore: stats.standardDeviation > 0 ? (midterm.myScore - stats.mean) / stats.standardDeviation : null } };
  }
  const standardDeviation = midterm.standardDeviation ?? midterm.maxScore * DEFAULT_STD_RATIO;
  if (midterm.standardDeviation === undefined) warnings.push({ code: 'DEFAULT_STD_ASSUMPTION', message: '표준편차가 공개되지 않아 수집한 3개 시험의 만점 대비 표준편차 평균인 25.28%를 가정했습니다.' });
  if (midterm.method === 'MEDIAN') warnings.push({ code: 'MEDIAN_AS_MEAN', message: '중앙값을 평균으로 간주했습니다. 비대칭 분포에서는 오차가 발생할 수 있습니다.' });
  warnings.push({ code: 'NORMAL_DISTRIBUTION_ASSUMPTION', message: '시험 점수가 정규분포를 따른다고 가정한 위치 추정이며 실제 등수가 아닙니다.' });
  const z = (midterm.myScore - midterm.center) / standardDeviation;
  const top = normalTail(z);
  return { distribution: null, position: { method: midterm.method, enrollment: midterm.enrollment ?? null, topPercent: top * 100,
    rank: midterm.enrollment === undefined ? null : Math.min(midterm.enrollment, Math.floor(top * midterm.enrollment) + 1),
    rankType: midterm.enrollment === undefined ? 'UNAVAILABLE' : 'ESTIMATED', higherCount: null, tiedCount: null,
    mean: midterm.center, standardDeviation, deviationSource: midterm.standardDeviation === undefined ? 'DEFAULT' : 'PROVIDED',
    meanSource: midterm.method === 'MEDIAN' ? 'MEDIAN_AS_MEAN' : 'MEAN', maxScore: midterm.maxScore, myScore: midterm.myScore,
    zScore: Number.isFinite(z) ? z : null } };
}

function scoreModel(position: Position, input: ForecastInput, warnings: Warning[]): ScoreModel {
  if (input.previousFinal) {
    const stats = statistics(input.previousFinal.scores);
    const maxScore = input.finalMaxScore ?? input.previousFinal.maxScore;
    const scale = maxScore / input.previousFinal.maxScore;
    warnings.push({ code: 'HISTORICAL_FINAL_ASSUMPTION', message: '이전 학기 기말 점수 분포를 이번 기말의 대리 분포로 사용합니다. 난이도와 수강생 구성이 달라질 수 있습니다.' });
    return { kind: 'EMPIRICAL_PREVIOUS_FINAL', maxScore, previousMaxScore: input.previousFinal.maxScore,
      scores: stats.descending, mean: stats.mean * scale, standardDeviation: stats.standardDeviation * scale,
      midtermMeanAtFinalScale: position.mean === null || position.maxScore === null ? null : position.mean / position.maxScore * maxScore,
      midtermDeviationAtFinalScale: position.standardDeviation === null || position.maxScore === null ? null : position.standardDeviation / position.maxScore * maxScore };
  }
  const maxScore = input.finalMaxScore ?? position.maxScore;
  if (maxScore !== null && position.maxScore !== null && position.mean !== null && position.standardDeviation !== null && position.standardDeviation > 0) {
    const scale = maxScore / position.maxScore;
    warnings.push({ code: 'MIDTERM_AS_FINAL_DISTRIBUTION', message: '기말 점수 분포가 없어서 중간고사 평균과 표준편차를 기말 만점에 비례 환산했습니다. 기말 난이도가 다르면 점수 추정이 달라집니다.' });
    return { kind: 'NORMAL_MIDTERM_PROXY', maxScore, mean: position.mean * scale, standardDeviation: position.standardDeviation * scale };
  }
  warnings.push({ code: 'FINAL_SCORE_DISTRIBUTION_UNAVAILABLE', message: '시험 점수 분포가 없어 필요한 기말 등수만 추정할 수 있습니다.' });
  return { kind: 'UNAVAILABLE', maxScore };
}

function requiredScore(model: ScoreModel, topFraction: number) {
  if (model.kind === 'UNAVAILABLE') return { score: null, status: 'UNAVAILABLE' as const, historicalRank: null };
  if (topFraction >= 1) return { score: 0, status: 'ANY_SCORE' as const, historicalRank: null };
  if (model.kind === 'EMPIRICAL_PREVIOUS_FINAL') {
    const historicalRank = Math.max(1, Math.floor(topFraction * model.scores.length + 1e-9));
    return { score: model.scores[historicalRank - 1] / model.previousMaxScore * model.maxScore,
      status: historicalRank === 1 && topFraction < 1 / model.scores.length ? 'LOW_HISTORICAL_RESOLUTION' as const : 'ESTIMATED' as const,
      historicalRank };
  }
  const score = model.mean + model.standardDeviation * inverseNormalTail(topFraction);
  if (score > model.maxScore) return { score: null, status: 'ABOVE_MAX' as const, historicalRank: null };
  if (score <= 0) return { score: 0, status: 'ANY_SCORE' as const, historicalRank: null };
  return { score, status: 'ESTIMATED' as const, historicalRank: null };
}

function forecast(position: Position, input: ForecastInput, warnings: Warning[]) {
  const { gradeRatios, aPlusShare, bPlusShare, courseType, weights } = input;
  const cutoffs = { 'A+': gradeRatios.A * aPlusShare / 100, A0: gradeRatios.A,
    'B+': gradeRatios.A + gradeRatios.B * bPlusShare / 100, B0: gradeRatios.A + gradeRatios.B };
  const policy = { courseType, gradeRatios, aPlusShare, bPlusShare, cutoffs, assumedPlusSplit: true };
  if (position.enrollment === null) return { status: 'ENROLLMENT_REQUIRED' as const, policy, goals: [], calculation: null, scoreModel: null };
  if (courseType !== 'regular' || position.enrollment <= 15) {
    warnings.push({ code: 'RELATIVE_POLICY_EXCLUDED', message: '15명 이하 강좌·교직과목·대학원 강좌에는 기존 프로젝트의 상대평가 기준을 적용하지 않습니다.' });
    return { status: 'EXCLUDED' as const, policy, goals: [], calculation: null, scoreModel: null };
  }

  const attendancePercent = input.attendance ? input.attendance.score / input.attendance.maxScore * 100 : 100;
  const assignmentPercent = input.assignment ? input.assignment.score / input.assignment.maxScore * 100 : 80;
  // Keep the existing predictor's attendance/assignment percentile proxies. They are not observed percentiles.
  const attendanceTopPercent = 100 - attendancePercent;
  const assignmentTopPercent = Math.min(95, Math.max(5, (100 - assignmentPercent) * 2));
  const known = (attendanceTopPercent * weights.attendance + assignmentTopPercent * weights.assignment + position.topPercent * weights.midterm) / 100;
  if (!input.attendance && weights.attendance > 0) warnings.push({ code: 'DEFAULT_ATTENDANCE', message: '출석 점수 미입력으로 득점률 100%를 가정했습니다.' });
  if (!input.assignment && weights.assignment > 0) warnings.push({ code: 'DEFAULT_ASSIGNMENT', message: '과제 점수 미입력으로 득점률 80%를 가정했습니다.' });
  warnings.push({ code: 'UNVALIDATED_FORECAST_MODEL', message: '평가 비율로 상위 비율을 가중합한 추정치이며, 실제 총점 등수·성적을 보장하지 않습니다. 중간·기말 상관관계는 아직 검증되지 않았습니다.' });
  warnings.push({ code: 'RELATIVE_GRADE_SPLIT_ASSUMPTION', message: 'A+/A0 및 B+/B0 세부 비율은 사용자 설정 또는 기본 50:50 가정으로, 공식 세부 배분을 뜻하지 않습니다.' });
  const model = scoreModel(position, input, warnings);
  const enrollment = position.enrollment;
  const goals = Object.entries(cutoffs).map(([grade, cutoff]) => {
    const topLimit = (cutoff - known) / (weights.final / 100);
    const maximumRank = Math.floor(topLimit * enrollment / 100 + 1e-9);
    if (topLimit <= 0 || maximumRank < 1) return { grade, cutoff, status: 'UNREACHABLE' as const, requiredTopPercent: null,
      requiredRank: null, requiredScore: null, scoreStatus: 'UNREACHABLE' as const, historicalRank: null };
    const rank = Math.min(enrollment, maximumRank);
    const required = requiredScore(model, rank / enrollment);
    return { grade, cutoff, status: rank === enrollment ? 'ANY' as const : 'RANK' as const,
      requiredTopPercent: rank / enrollment * 100, rawTopLimit: topLimit, requiredRank: rank, requiredScore: required.score,
      scoreStatus: required.status, historicalRank: required.historicalRank };
  });
  return { status: 'ESTIMATED' as const, policy, goals,
    calculation: { method: 'WEIGHTED_PERCENTILE_PROXY', weights, attendancePercent, assignmentPercent, attendanceTopPercent,
      assignmentTopPercent, midtermTopPercent: position.topPercent, weightedKnownTopPercent: known },
    scoreModel: model.kind === 'UNAVAILABLE' ? model : model.kind === 'EMPIRICAL_PREVIOUS_FINAL' ?
      { kind: model.kind, maxScore: model.maxScore, previousMaxScore: model.previousMaxScore, historicalEnrollment: model.scores.length,
        mean: model.mean, standardDeviation: model.standardDeviation, midtermMeanAtFinalScale: model.midtermMeanAtFinalScale,
        midtermDeviationAtFinalScale: model.midtermDeviationAtFinalScale } : model };
}

export function predictGrade(input: PredictionInput) {
  const warnings: Warning[] = [];
  const { position, distribution } = locate(input.midterm, warnings);
  const target = input.forecast ? forecast(position, input.forecast, warnings) : null;
  return { mode: input.mode, modelVersion: 'uos-grade-prediction-v1', defaultStandardDeviationRatio: DEFAULT_STD_RATIO,
    position, distribution, forecast: target, warnings, persisted: false };
}
