// Normal upper-tail probability (Abramowitz-Stegun 26.2.17, absolute error < 7.5e-8).
// Calculate the small upper tail directly rather than subtracting two nearly equal values.
export function normalTail(z: number): number {
  if (z === 0) return 0.5;
  const x = Math.abs(z);
  const t = 1 / (1 + 0.2316419 * x);
  const density = Math.exp(-x * x / 2) / Math.sqrt(2 * Math.PI);
  const tail = density * t * (0.319381530 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return z > 0 ? tail : 1 - tail;
}

export function inverseNormalTail(p: number): number {
  let low = -12;
  let high = 12;
  for (let i = 0; i < 80; i++) {
    const middle = (low + high) / 2;
    if (normalTail(middle) > p) low = middle;
    else high = middle;
  }
  return (low + high) / 2;
}

export function statistics(scores: readonly number[]) {
  // A complete disclosed score sheet is the population, not a sample.
  const descending = [...scores].sort((a, b) => b - a);
  const enrollment = descending.length;
  const base = descending[0];
  const mean = base + descending.reduce((sum, x) => sum + (x - base), 0) / enrollment;
  const standardDeviation = Math.sqrt(descending.reduce((sum, x) => sum + (x - mean) ** 2, 0) / enrollment);
  const median = (descending[Math.floor((enrollment - 1) / 2)] + descending[Math.floor(enrollment / 2)]) / 2;
  return { enrollment, mean, standardDeviation, median, min: descending[enrollment - 1], max: descending[0], descending };
}

export function scoreDistribution(scores: readonly number[], maxScore: number, myScore: number) {
  const { descending, enrollment, mean, median, standardDeviation, min, max } = statistics(scores);
  const higherCount = descending.filter(score => score > myScore).length;
  const tiedCount = descending.filter(score => score === myScore).length;
  const rank = higherCount + 1;
  const higher = descending[higherCount - 1] ?? null;
  const lower = descending[higherCount + tiedCount] ?? null;
  const width = maxScore / 10;
  const histogram = Array.from({ length: 10 }, (_, i) => ({ from: maxScore * i / 10, to: maxScore * (i + 1) / 10,
    includesUpperBound: i === 9, count: 0 }));
  for (const score of descending) {
    const index = histogram.findIndex(bin => score < bin.to || bin.includesUpperBound);
    histogram[index].count++;
  }
  // Scale the density to expected count per histogram bin, so both series share a y-axis.
  const normalCurve = standardDeviation > 0 ? Array.from({ length: 101 }, (_, i) => {
    const x = maxScore * i / 100;
    const z = (x - mean) / standardDeviation;
    return { score: x, expectedCount: Math.exp(-z * z / 2) / Math.sqrt(2 * Math.PI) * (width / standardDeviation) * enrollment };
  }).filter(point => Number.isFinite(point.expectedCount)) : [];
  let currentRank = 1;
  const rankedScores = descending.map((score, i) => {
    if (i > 0 && descending[i - 1] !== score) currentRank = i + 1;
    return { position: i + 1, rank: currentRank, score, matchesMyScore: score === myScore };
  });
  return { stats: { enrollment, mean, median, standardDeviation, min, max, maxScore, deviationType: 'POPULATION' as const },
    rank, higherCount, tiedCount, topPercent: rank / enrollment * 100,
    neighbors: { higherScore: higher, higherGap: higher === null ? null : higher - myScore,
      lowerScore: lower, lowerGap: lower === null ? null : myScore - lower },
    histogram, normalCurve, rankedScores, myScore };
}
