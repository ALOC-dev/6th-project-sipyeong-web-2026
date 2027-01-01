# 학점 예측기 — 정규분포 기반 위치 추정 및 실제 점수 분포

2027-01-01 기획 기준. 기존 GPA 시뮬레이션(`/api/grades/simulations`)과 별도 기능이다. 기본/정밀 모드 및 기말 목표 계산을 하나의 API에서 처리한다. 이 백엔드 작업은 화면 디자인을 변경하지 않으며, FE는 응답의 그래프 데이터를 활용한다.

## API

`POST /api/grades/predictions` — HTTP 200, `data/meta` 응답, 로그인 세션 및 `X-CSRF-Token`/웹 Origin 필요. FE에서는 기존 `change('grades/predictions', 'POST', body)` 사용. 입력 점수는 저장·로그 기록하지 않고 요청 내에서만 계산하며 `Cache-Control: private, no-store` 반환. 점수표에는 이름, 학번, 이메일 등 학생 식별자를 포함하지 않는다.

### 기본 모드 — 등수·평균·중앙값 중 선택

```json
{
  "mode": "BASIC",
  "midterm": {
    "method": "MEAN",
    "maxScore": 100,
    "myScore": 70,
    "center": 66.4,
    "standardDeviation": 19.17,
    "enrollment": 20
  }
}
```

| method | 필수 입력 | 선택 입력 | 계산 |
| --- | --- | --- | --- |
| `RANK` | `rank`, `enrollment` | 없음 | 상위 비율 = 등수 / 인원 × 100, 관측 등수 그대로 반환 |
| `MEAN` | `maxScore`, `myScore`, `center` (평균) | `standardDeviation`, `enrollment` | 정규분포 오른쪽 면적으로 추정 |
| `MEDIAN` | `maxScore`, `myScore`, `center` (중앙값) | `standardDeviation`, `enrollment` | 중앙값을 평균으로 간주하고 정규분포 추정 |

정규분포 모델은 `z = (myScore - center) / standardDeviation`, `topPercent = (1 - Φ(z)) × 100`을 사용한다. 예시 결과는 약 42.6%이다. 표준편차를 생략하면 `maxScore × 0.2528` (사용자가 수집한 3개 시험의 만점 대비 표준편차 비율 평균; 임시 가정)을 적용한다. 추정 등수는 인원이 제공된 경우 `min(N, floor(N × topPercent/100) + 1)`로 반환한다. 인원이 없다면 위치 백분율만 반환한다. 제공 표준편차가 0이면 정규분포가 성립하지 않으므로 등수/정밀 모드를 사용하도록 400 응답한다.

`data.position` 필드: `method`, `enrollment`, `topPercent`, `rank`, `rankType` (`OBSERVED`/`ESTIMATED`/`UNAVAILABLE`), `higherCount`, `tiedCount`, `mean`, `standardDeviation`, `deviationSource` (`PROVIDED`/`DEFAULT`/`POPULATION`/null), `meanSource` (`MEAN`/`MEDIAN_AS_MEAN`/`POPULATION`/null), `maxScore`, `myScore`, `zScore`.

기본 모드에서는 `distribution: null`. 등수 입력 시 평균/표준편차/공동 등수는 알 수 없으므로 해당 값은 null이다. 정규분포 비율은 실제 동점자를 반영하지 못하는 모형 추정치다. FE 계산 기준 카드에서 `warnings` 및 `deviationSource`, `meanSource`를 노출한다.

### 정밀 모드 — 실제 점수표

```json
{
  "mode": "PRECISE",
  "midterm": {
    "scores": "100\n96\n90\n88\n85\n83\n80\n75\n71\n70\n70\n69\n65\n60\n55\n50\n45\n40\n35\n0",
    "myScore": 70,
    "maxScore": 100
  }
}
```

위 점수표는 사용자가 준 공동 등수 예시를 검증하기 위한 **가상 데이터**이며 실제 학생 점수표가 아니다. `scores`는 숫자 배열 또는 줄바꿈/공백/쉼표로 구분된 점수만 입력할 수 있다. 본인 점수가 포함된 2~1,000개 점수, 만점 0.01~10,000 범위, 모든 점수는 0 이상 만점 이하다. 식별자·헤더를 포함한 데이터는 거절한다. 사용자는 실제 응시자 점수 열 전체를 제공해야 한다(누락·타인 점수 여부는 서버가 검증할 수 없음).

- 평균, 중앙값, 모집단 표준편차(분모 N), 최솟값·최댓값 및 인원 계산.
- 공동 등수 = 1 + 본인 점수보다 높은 학생 수. 동점 수는 본인 포함. 실제 상위 비율 = 공동 등수 / N × 100. 예시에서는 20명 중 공동 10등(9명 높음, 2명 동점), 상위 50%.
- `distribution.stats`: `enrollment`, `mean`, `median`, `standardDeviation`, `min`, `max`, `maxScore`, `deviationType: 'POPULATION'`.
- `distribution.histogram`: 만점 범위 [0, maxScore]를 10등분. `from`, `to`, `count`, `includesUpperBound`(마지막 구간만 상한 포함). 점수 경계의 중복 계산 없음.
- `distribution.normalCurve`: 101개의 `{ score, expectedCount }` 좌표. 정규 밀도에 인원수 × 구간 너비를 곱하여 실제 인원 막대와 동일한 y축 스케일을 사용한다. 점수 범위 밖 정규분포 면적은 재정규화하지 않으므로 점선 곡선은 근사 표현이다. 표준편차가 0이면 곡선을 생략하고 `ZERO_VARIANCE` 경고를 반환한다.
- `distribution.rankedScores`: 내림차순 `{ position, rank, score, matchesMyScore }` 배열. 동점자는 같은 등수를 표시하며 다음 등수는 건너뛴다. `matchesMyScore`는 본인과 같은 점수를 의미하며 특정 동점자를 본인으로 확정하지 않는다.
- `distribution.neighbors`: 본인 점수보다 엄격히 높은/낮은 가장 가까운 점수(`higherScore`, `lowerScore`)와 차이(`higherGap`, `lowerGap`). 최고/최저점이면 없는 방향은 null. `distribution.myScore`는 세로선 위치.

### 기말 목표 예측 (선택)

기본/정밀 요청에 `forecast`를 추가하면 목표 A+, A0, B+, B0의 필요 기말 등수/점수를 반환한다.

```json
{
  "mode": "BASIC",
  "midterm": { "method": "MEAN", "maxScore": 100, "myScore": 70, "center": 66.4, "enrollment": 20 },
  "forecast": {
    "weights": { "attendance": 10, "assignment": 20, "midterm": 30, "final": 40 },
    "attendance": { "score": 10, "maxScore": 10 },
    "assignment": { "score": 18, "maxScore": 20 },
    "courseType": "regular",
    "finalMaxScore": 100,
    "gradeRatios": { "A": 30, "B": 40, "C": 20, "DF": 10 },
    "aPlusShare": 50,
    "bPlusShare": 50
  }
}
```

평가 비율 합계 100%, 기말 반영 비율은 0보다 커야 한다. 출석/과제 점수는 선택(기존 플래너와 동일하게 출석 100%, 과제 80% 가정; 적용 시 경고). 등급 묶음 비율과 세부 배분은 기존 FE `relative-policy.ts` 기준을 유지(A 25~35%, B 35~45%, C 15~25%, D/F 5~15%; 합계 100%, 기본 30/40/20/10, +/0 기본 50:50 가정). 교직/대학원 및 15명 이하 강좌는 상대평가 목표 계산에서 제외한다. 수강 인원을 모르면 위치 결과는 반환하되 목표 계산 상태는 `ENROLLMENT_REQUIRED`이다.

기존 FE 계산 방식과 호환되는 **상위 비율 가중합 추정**을 사용한다. 출석 상위 비율 대리값 = 100 − 득점률, 과제 대리값 = (100 − 득점률) × 2 (5~95 범위 제한). 이는 실제 출석/과제 등수가 아니며 경험적으로 검증되지 않은 기존 가정이다. `known`은 출석·과제·중간 상위 비율에 각각 반영 비율을 곱해 합한 값이다. 목표 등급 상위 cutoff에 대해 `requiredFinalTop = (cutoff - known) / finalWeight`로 필요한 상위 비율을 계산, 등수는 `floor(requiredFinalTop × N / 100)` (finalWeight는 0~1로 환산)로 변환한다. 1등으로도 불가능하면 `UNREACHABLE`, 모든 등수 허용이면 `ANY`, 그 외 `RANK`.

점수 추정은 순위만으로 확정할 수 없으므로 분포에 따라 구분한다.

| 모델 | 필요한 데이터 | 계산 |
| --- | --- | --- |
| `EMPIRICAL_PREVIOUS_FINAL` | 정밀 모드 `forecast.previousFinal: { maxScore, scores }` | 이전 기말 점수 내림차순에서 요구 등수 비율에 해당하는 점수 선택, 현재 기말 만점으로 환산. 동점은 경쟁 등수 기준. 표본이 작아 원하는 비율보다 거친 경우 `LOW_HISTORICAL_RESOLUTION`. |
| `NORMAL_MIDTERM_PROXY` | 중간 평균·표준편차 있음, 이전 기말 자료 없음 | 중간 분포를 기말 만점으로 비례 환산, 역정규분포로 필요 점수 추정. 만점 초과 시 `ABOVE_MAX` 상태와 null 반환. |
| `UNAVAILABLE` | 등수만 알고 점수 분포 없음 등 | 필요 점수를 추측하지 않고 null, 필요 등수만 반환. |

`forecast.finalMaxScore`를 생략하면 이전 기말 만점 또는 중간 만점을 사용한다. 점수 분포가 없는 경우에는 점수 결과가 null이다. 이전 기말 자료 사용 시 기말 만점에 환산된 중간·이전 기말의 평균과 표준편차를 함께 반환하여 비교할 수 있다. 서로 다른 학생 집단이라 난이도만의 차이인지 확정할 수는 없다.

`data.forecast`: `status`, `policy`, `calculation`, `scoreModel`, `goals`(각 `grade`, `cutoff`, `status`, `requiredRank`, `requiredTopPercent`, `requiredScore`, `scoreStatus`, `historicalRank`; 가능한 목표에는 `rawTopLimit` 포함). 실제 등수·점수·평점 확보 가능성을 보장하는 값이 아니다. `data.warnings`의 `UNVALIDATED_FORECAST_MODEL`, 분포 가정, 세부 등급 비율 가정, 기본 입력값 적용 메시지를 노출한다.

## 검증 및 후속 과제

- 단위 테스트: 제시한 정규분포 수치(35.9%, 42.6%, 45.2%), 표준편차 임시값, 중앙값 가정, 공동 등수, 10개 구간, 동점·모든 학생 동일 점수, 역정규분포, 이전 기말 점수의 경험적 분위수, 비율 및 오류 검증.
- HTTP 통합 테스트: 로그인·CSRF·캐시 금지·잘못된 점수 입력 및 성적기록 조회/변경 없이 계산하는지 확인.
- 실제 기말 예측 정확도는 검증되지 않았다. 동일 학생의 중간·기말 점수가 익명으로 연결된 데이터가 확보되면 상관관계/등수 오차에 기반하여 모형을 재평가한다. 현재 결과는 시뮬레이션이다.
