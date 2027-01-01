const assert = require('node:assert/strict');
const { test } = require('node:test');
const { parseGradePrediction } = require('../dist/grades/grade-prediction-input');
const { predictGrade } = require('../dist/grades/grade-prediction');
const { normalTail, inverseNormalTail, statistics } = require('../dist/grades/grade-prediction-statistics');

const predict = body => predictGrade(parseGradePrediction(body));
const approx = (actual, expected, tolerance = 1e-5) => assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} != ${expected}`);
const weights = { attendance: 0, assignment: 0, midterm: 50, final: 50 };
// Synthetic test scores: only the disclosed headcount/tie example is reproduced; these are not the user's actual score sheet.
const scores = [100, 96, 90, 88, 85, 83, 80, 75, 71, 70, 70, 69, 65, 60, 55, 50, 45, 40, 35, 0];
const precise = { mode: 'PRECISE', midterm: { scores, myScore: 70, maxScore: 100 } };
const basic = { mode: 'BASIC', midterm: { method: 'MEAN', center: 66.4, myScore: 70, maxScore: 100, enrollment: 20 } };

test('normal upper tail and inverse are accurate and symmetric', () => {
  approx(normalTail(0), 0.5);
  approx(normalTail(1.96), 0.025, 5e-6);
  approx(normalTail(-1.96), 0.975, 5e-6);
  approx(inverseNormalTail(0.025), 1.96, 0.001);
  assert.ok(normalTail(10) < 1e-20);
});

test('published illustrative means and deviations yield the requested top percentages', () => {
  for (const [standardDeviation, expected] of [[10, 35.9], [19.17, 42.6], [30, 45.2]]) {
    const result = predict({ ...basic, midterm: { ...basic.midterm, standardDeviation } });
    approx(result.position.topPercent, expected, 0.06);
    assert.equal(result.position.deviationSource, 'PROVIDED');
    assert.equal(result.position.rankType, 'ESTIMATED');
    assert.ok(result.warnings.some(w => w.code === 'NORMAL_DISTRIBUTION_ASSUMPTION'));
  }
});

test('rank is used directly; missing standard deviation scales by exam maximum; median is explicitly an assumption', () => {
  const rank = predict({ mode: 'BASIC', midterm: { method: 'RANK', rank: 10, enrollment: 20 } });
  assert.equal(rank.position.topPercent, 50);
  assert.equal(rank.position.rankType, 'OBSERVED');
  assert.equal(rank.position.tiedCount, null);
  const median = predict({ mode: 'BASIC', midterm: { method: 'MEDIAN', center: 30, myScore: 35, maxScore: 50 } });
  approx(median.position.standardDeviation, 12.64);
  assert.equal(median.position.meanSource, 'MEDIAN_AS_MEAN');
  assert.equal(median.position.rank, null);
  assert.ok(median.warnings.some(w => w.code === 'DEFAULT_STD_ASSUMPTION'));
  assert.ok(median.warnings.some(w => w.code === 'MEDIAN_AS_MEAN'));
});

test('precise mode returns competition ranks, population statistics, histogram, and sorted anonymous scores', () => {
  const result = predict({ ...precise, midterm: { ...precise.midterm, scores: scores.join('\r\n') } });
  assert.equal(result.position.enrollment, 20);
  assert.equal(result.position.rank, 10);
  assert.equal(result.position.higherCount, 9);
  assert.equal(result.position.tiedCount, 2);
  assert.equal(result.position.topPercent, 50);
  assert.equal(result.position.rankType, 'OBSERVED');
  assert.equal(result.distribution.stats.deviationType, 'POPULATION');
  assert.deepEqual(result.distribution.neighbors, { higherScore: 71, higherGap: 1, lowerScore: 69, lowerGap: 1 });
  assert.equal(result.distribution.histogram.reduce((sum, x) => sum + x.count, 0), 20);
  assert.equal(result.distribution.histogram[9].count, 3);
  assert.equal(result.distribution.histogram[0].count, 1);
  assert.equal(result.distribution.normalCurve.length, 101);
  assert.equal(result.distribution.rankedScores[9].rank, 10);
  assert.equal(result.distribution.rankedScores[10].rank, 10);
  assert.equal(result.distribution.rankedScores[11].rank, 12);
  assert.deepEqual(statistics([0, 10]).standardDeviation, 5);
  assert.equal(result.persisted, false);
});

test('zero-variance distributions remain valid precise ranks with no fitted curve', () => {
  const result = predict({ mode: 'PRECISE', midterm: { scores: [0.1, 0.1, 0.1], maxScore: 1, myScore: 0.1 } });
  assert.equal(result.position.rank, 1);
  assert.equal(result.position.tiedCount, 3);
  assert.equal(result.position.standardDeviation, 0);
  assert.deepEqual(result.distribution.normalCurve, []);
  assert.deepEqual(result.distribution.neighbors, { higherScore: null, higherGap: null, lowerScore: null, lowerGap: null });
  assert.ok(result.warnings.some(w => w.code === 'ZERO_VARIANCE'));
  const bins = predict({ mode: 'PRECISE', midterm: { scores: [0, 0.3, 1], maxScore: 1, myScore: 0.3 } });
  assert.equal(bins.distribution.histogram[3].count, 1);
});

test('final forecast uses historical empirical quantiles and rescales scores to the target exam maximum', () => {
  const result = predict({ ...precise, forecast: { weights, finalMaxScore: 50,
    previousFinal: { maxScore: 100, scores: [100, 90, 80, 70, 60, 50, 40, 30, 20, 10] } } });
  const goals = Object.fromEntries(result.forecast.goals.map(goal => [goal.grade, goal]));
  assert.equal(result.forecast.calculation.midtermTopPercent, 50);
  assert.equal(result.forecast.scoreModel.kind, 'EMPIRICAL_PREVIOUS_FINAL');
  assert.equal(goals['A+'].status, 'UNREACHABLE');
  assert.equal(goals.A0.requiredRank, 2);
  assert.equal(goals.A0.requiredScore, 50);
  assert.equal(goals['B+'].requiredRank, 10);
  assert.equal(goals['B+'].requiredScore, 30);
  assert.equal(goals.B0.requiredRank, 18);
  assert.equal(goals.B0.requiredScore, 10);
  assert.ok(result.warnings.some(w => w.code === 'UNVALIDATED_FORECAST_MODEL'));
  assert.ok(result.warnings.some(w => w.code === 'HISTORICAL_FINAL_ASSUMPTION'));
});

test('normal score proxy, unavailable distributions, and relative policy exclusions are distinct', () => {
  const forecast = predict({ ...basic, midterm: { ...basic.midterm, standardDeviation: 19.17 }, forecast: { weights } });
  assert.equal(forecast.forecast.scoreModel.kind, 'NORMAL_MIDTERM_PROXY');
  assert.ok(forecast.forecast.goals.some(goal => goal.scoreStatus === 'ESTIMATED' && goal.requiredScore > 0));
  const rank = predict({ mode: 'BASIC', midterm: { method: 'RANK', rank: 1, enrollment: 20 }, forecast: { weights } });
  assert.equal(rank.forecast.scoreModel.kind, 'UNAVAILABLE');
  assert.equal(rank.forecast.goals.find(goal => goal.grade === 'A0').requiredScore, null);
  const excluded = predict({ mode: 'BASIC', midterm: { method: 'RANK', rank: 1, enrollment: 15 }, forecast: { weights } });
  assert.equal(excluded.forecast.status, 'EXCLUDED');
  assert.deepEqual(excluded.forecast.goals, []);
  const noEnrollment = predict({ ...basic, midterm: { ...basic.midterm, enrollment: undefined }, forecast: { weights } });
  assert.equal(noEnrollment.forecast.status, 'ENROLLMENT_REQUIRED');
});

test('attendance and assignment proportions preserve the existing percentile proxy and disclose assumptions', () => {
  const result = predict({ mode: 'BASIC', midterm: { method: 'RANK', rank: 5, enrollment: 20 }, forecast: {
    weights: { attendance: 10, assignment: 20, midterm: 30, final: 40 },
    attendance: { score: 9, maxScore: 10 }, assignment: { score: 18, maxScore: 20 },
  } });
  assert.equal(result.forecast.calculation.attendanceTopPercent, 10);
  assert.equal(result.forecast.calculation.assignmentTopPercent, 20);
  approx(result.forecast.calculation.weightedKnownTopPercent, 12.5);
  assert.equal(result.forecast.goals.find(goal => goal.grade === 'A0').requiredRank, 8);
});

test('malformed scores, excessive input, invalid range and weights are rejected without calculations', () => {
  const invalid = error => error.getResponse().code === 'INVALID_PREDICTION';
  for (const request of [null, {}, { ...precise, midterm: { ...precise.midterm, scores: '이름 점수\n김 70' } },
    { ...precise, midterm: { ...precise.midterm, scores: [1, 2] } },
    { ...precise, midterm: { ...precise.midterm, scores: [70, 101] } },
    { ...precise, midterm: { ...precise.midterm, scores: Array(1001).fill(70) } },
    { ...basic, midterm: { ...basic.midterm, standardDeviation: 0 } },
    { ...basic, midterm: { ...basic.midterm, myScore: 101 } },
    { mode: 'BASIC', midterm: { method: 'RANK', rank: 21, enrollment: 20 } },
    { ...precise, forecast: { weights: { ...weights, final: 0 } } },
    { ...precise, forecast: { weights, previousFinal: { maxScore: 100, scores: ['70', 90] } } },
    { ...basic, forecast: { weights, previousFinal: { maxScore: 100, scores } } },
    { ...precise, forecast: { weights, gradeRatios: { A: 30, B: 35, C: 20, DF: 10 } } },
  ]) assert.throws(() => parseGradePrediction(request), invalid);
});
