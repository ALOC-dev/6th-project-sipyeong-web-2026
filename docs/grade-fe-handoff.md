# 재수강·학점취소 / 학점 예측기 FE 연동 인계

2027-01-01 기준: API 구현 및 로컬 테스트 범위. FE 페이지 디자인·컴포넌트 구현은 담당자가 진행한다.

## 연결 방식

기존 `apps/web/app/api-client.ts`의 `api`와 `change`를 사용한다. `change`는 세션에서 CSRF 토큰을 얻고 POST JSON을 전송한다. 학점 예측기 점수표는 점수 열만 붙여넣게 안내하고 이름/학번/이메일 등 식별자를 입력받지 않는다.

```ts
const { data: options } = await api<SimulationOptions>("grades/simulations/options", { signal });
const { data: scenario } = await change<SimulationResult>("grades/simulations", "POST", {
  mode: "TRANSCRIPT",
  expectedStudentDataVersion: options.basis.studentDataVersion,
  retakes: [{ recordId: selected.recordId, ...(selected.retake.enrolledRecordId && { enrolledRecordId: selected.retake.enrolledRecordId }), expectedGrade: "A+" }],
});
const { data: prediction } = await change<PredictionResult>("grades/predictions", "POST", {
  mode: "BASIC", midterm: { method: "MEAN", maxScore: 100, center: 66.4, myScore: 70, standardDeviation: 19.17, enrollment: 20 },
});
```

예시의 타입명은 FE에서 정의할 응답 타입이며 필드 계약은 아래 문서 참조. 이미 있는 `api-client`의 공통 오류 처리 사용. 409 `STUDENT_DATA_CHANGED`에서 옵션 다시 조회 후 사용자가 선택한 과목을 확인하고 재계산한다.

| 화면 | API | 표시 기준 |
| --- | --- | --- |
| 재수강/학점취소 | `GET grades/simulations/options`, `POST grades/simulations` | 이전/이후 취득학점, GPA, 전공 GPA, 졸업 인정학점과 남은 학점, 변경 요건. `waiverCheck=AT_RISK` 또는 경고 표시. 신청 완료로 표시하지 않음 |
| GPA 정밀 계산 | `POST grades/simulations` | `MANUAL` 또는 `TRANSCRIPT`; `gpaBasis`로 계산 기준 표시. 직접 입력 과목의 졸업요건 미반영 안내 |
| 예측기 기본 | `POST grades/predictions` | `position.topPercent`, `rank`, `rankType`, `meanSource`, `deviationSource`, `warnings`. 실제 등수와 추정값을 시각적으로 구분 |
| 예측기 정밀 | 같은 API, `mode=PRECISE` | `distribution`의 실제 히스토그램/정규곡선/내 점수/등수별 데이터, 공동 등수, 인접 점수 차이. 곡선이 없으면 실제 데이터만 표시 |
| 기말 목표 | 같은 요청에 `forecast` 추가 | 목표 학점별 `requiredRank`, `requiredScore`, `status`, `scoreStatus`; null 또는 UNREACHABLE을 0점으로 표시하지 않음. `UNVALIDATED_FORECAST_MODEL`과 다른 가정 경고 안내 |

상세 요청/응답과 경고 코드: [재수강·학점취소 및 GPA](grades-query.md), [학점 예측기](grade-predictions.md).

## 연동 체크리스트

- [ ] 실제 로그인 세션에서 옵션 → 시나리오 요청, 계정 데이터 변화 없음 확인
- [ ] 필수과목/캡스톤 후보 제외, 6학점 한도·졸업요건 위험 표시, 409 재조회 처리
- [ ] 기본 모드 66.4/19.17/70 예시가 상위 42.6%로 표시되는지 확인
- [ ] 정밀 모드 20명 중 70점 공동 10등 결과를 실제 등수 및 상위 50%로 표시
- [ ] 기본/정밀 전환, 0분산, 미입력 표준편차 및 중앙값 가정, 기말 목표 불확실성 표시
- [ ] 전 학기 점수표 선택 추가 기능 및 예상 기말 점수·등수 표시, 실제 grade 결과로 오인하지 않도록 처리

BE 로컬 HTTP 통합 테스트는 로그인/CSRF, 옵션, 계산, 졸업요건, 버전 충돌, 기록 불변성 및 예측 응답을 확인한다. FE 공통 HTTP 클라이언트(`api`, `change`, `isStale`)도 같은 실제 Nest 서버에 연결하여 세션/CSRF 취득, 응답 및 409 재조회 판별을 확인한다. 실제 FE 화면/브라우저 연동은 FE 구현 후 이 체크리스트로 검증해야 한다.
