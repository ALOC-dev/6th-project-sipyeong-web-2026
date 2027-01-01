# 성적 조회와 기본 학점 집계

로그인 세션 쿠키로 본인 성적을 조회합니다. 응답은 data/meta 형식이며 학기 목록과 상세의 limit은 기본 20, 최대 100입니다. 다음 페이지는 meta.nextCursor로 조회합니다. 데이터 버전, 필터 또는 학기가 바뀌면 409 CURSOR_STALE을 반환합니다.

`meta.nextCursor`가 null이면 마지막 페이지입니다. 잘못된 limit·커서 형식은 성적 DB 조회 전에 400 INVALID_QUERY로 거절합니다. 형식이 유효한 커서는 데이터 버전·필터·학기와 비교한 뒤 사용합니다.

| 경로 | 내용 |
| --- | --- |
| GET /api/grades/summary | 전체 또는 교과구분별 취득학점, 수강 중 학점, GPA |
| GET /api/grades/semesters | 기록이 있는 학기와 학기별 합계 |
| GET /api/grades/semesters/{semesterId} | 학기 전체 합계와 페이지별 과목 기록 |

category는 MAJOR_REQUIRED, MAJOR_ELECTIVE, GENERAL, OTHER, UNCLASSIFIED 또는 MAJOR입니다. MAJOR는 전공필수와 전공선택을 함께 조회합니다. 성적표 교과구분을 사용하며 미확정 교과구분은 UNCLASSIFIED입니다. 기준 과목과 연결되지 않은 기록도 성적표 과목번호·과목명으로 표시합니다. 페이지 크기는 학기 합계에 영향을 주지 않습니다.

## 기본 집계

전체 집계의 `currentTerm`은 수강신청확인서 처리와 같은 학기 기준을 사용합니다. `gpaBasis`는 유효 성적의 평점 산정 학점(`gpaCredits`)과 평점×학점 합계(`gradePoints`)입니다. 산정이 불확실하면 `null`을 반환합니다. 학점 플래너는 이번 학기 수강 과목과 이 집계를 사용해 예상 누적 평점을 계산합니다.

성적표에 무효로 표시된 기록은 집계에서 제외합니다. 이전에 입력되어 grade_valid가 null인 행 때문에 결과가 달라질 수 있으면 해당 합계를 null로 반환합니다. 같은 성적표를 다시 올리면 유효 여부가 저장됩니다. F0 및 U는 취득학점에서 제외합니다. 공식 등급표에 따라 유효한 F0는 평점에 0점으로 반영하고, S/U는 평점 산정에서 제외합니다. 미래 재수강·학점포기와 예상 성적은 아래 시뮬레이션에서만 반영합니다.

[서울시립대학교 등급표](https://www.uos.ac.kr/kor/html/uaInfo/result/manage/manage.do?identified=anonymous) · [학사내규 제46조](https://rule.uos.ac.kr/lmxsrv/law/lawFullContent.srv?SEQ=24&SEQ_HISTORY=2061)

기본 집계 응답의 졸업 기준학점·남은 학점·진행률은 null입니다. basis.catalogVersion의 UNAVAILABLE은 카탈로그를 사용하지 않았음을 표시합니다. 기록 수정용 revision은 성적 보정 기능과 함께 도입할 항목입니다. 학기 조회는 등록된 원본 termCode를 반환하며 현재 학기 플래그는 학사 일정 연동 전까지 false입니다. 확인되지 않은 학기 코드에는 term을 null로 표시합니다.

## 재수강·학점포기 및 GPA 시뮬레이션

두 기능은 동일한 가상 계산 엔진을 사용한다. 기존 성적·학적·졸업요건 데이터 및 학생 데이터 버전을 수정하지 않는다. 공식적인 학점포기 신청이나 재수강 등록 API가 아니다.

정규분포 기반 학점 예측기 및 실제 점수표 정밀 모드는 [별도 예측 API 명세](grade-predictions.md)를 사용한다. 이 API의 직접 입력 GPA 모드는 평점 시뮬레이션에 해당한다.

| API | 구현 내용 |
| --- | --- |
| `GET /api/grades/simulations/options` | 본인 과목, 예상 성적·재수강·학점포기 가능 후보와 제한 사유, 학생 데이터 버전 조회 |
| `POST /api/grades/simulations` | 입력한 시나리오의 전체/전공 평점, 취득학점·수강 중 학점 전후 비교 및 경고 반환 |

모든 요청은 세션 쿠키가 필요하다. POST는 웹 Origin 및 `X-CSRF-Token`이 필요하며 FE에서는 기존 `change()` 함수를 사용할 수 있다. 응답은 HTTP 200, `data/meta` 형식, `Cache-Control: private, no-store`를 사용한다.

### 1. 조회 및 입력

옵션 응답의 `data.items`에는 기존 성적 상세 필드 외에 `semester`, `retake: { eligible, reason, enrolledRecordId }`, `waiver: { potentiallyEligible, reason }`, `forecast: { eligible, reason }`가 포함된다. `reason`은 불가 사유 코드이며 가능하면 null이다. 학점포기는 잠재 후보일 뿐 확정 자격이 아니다. `data.basis.studentDataVersion`을 계산 요청의 버전으로 사용한다.

```json
{
  "mode": "TRANSCRIPT",
  "expectedStudentDataVersion": 3,
  "retakes": [{ "recordId": "7", "enrolledRecordId": "15", "expectedGrade": "A+" }],
  "waivers": [{ "recordId": "8" }],
  "changes": [{ "recordId": "16", "expectedGrade": "B+" }],
  "additions": [{ "credits": 3, "expectedGrade": "A0", "category": "MAJOR_ELECTIVE" }]
}
```

- `mode`: 기본값 `TRANSCRIPT`. 기존 기록 없이 계산할 때 `MANUAL`로 설정하고 `additions`만 전송한다(버전 불필요).
- `retakes`: 유효한 C+ 이하 성적의 기존 recordId와 예상 등급. 이미 동일 과목을 수강 중이라면 옵션에서 제공된 `enrolledRecordId`가 필수다. 아직 신청하지 않은 동일 과목은 이 필드를 생략한다.
- `waivers`: 포기할 유효 취득 과목의 recordId. 필수·분류 불명 과목은 제한하며 합계 6학점까지 허용한다.
- `changes`: 본인의 수강 중인 일반 과목 recordId 및 예상 등급. 재수강은 중복 반영을 방지하기 위해 `retakes`로 연결한다.
- `additions`: 직접 입력한 신규 과목 학점(0~999.9, 소수점 1자리) 및 예상 등급. 성적표/수강 중 기록과 구별되는 신규 과목을 입력한다. 교과구분은 `MAJOR_REQUIRED`, `MAJOR_ELECTIVE`, `GENERAL`, `OTHER`, `UNCLASSIFIED` 중 하나(기본 `UNCLASSIFIED`).
- 각 목록은 생략 가능. 모든 목록을 합쳐 1~100개, 기존 기록 ID는 중복 불가. 등급은 A+~D0, F0(F도 허용), S/U이며 재수강은 평점 산정 등급만 허용한다.

직접 입력 계산 예시:

```json
{
  "mode": "MANUAL",
  "additions": [
    { "credits": 3, "expectedGrade": "A+", "category": "MAJOR_REQUIRED" },
    { "credits": 2, "expectedGrade": "B0", "category": "GENERAL" }
  ]
}
```

### 2. 응답 및 계산 규칙

`data`는 `basis`(직접 입력은 null), `mode`, `policy`, `before`, `after`, `delta`, `waivedCredits`, `warnings`를 제공한다. `before`/`after`에는 `earnedCredits`, `enrolledCredits`, `gpa`, `gpaBasis`, `gradeScale`, `byCategory`, `majorGpa`, `majorGpaBasis`, `majorEarnedCredits`, `warnings`가 포함된다. `gpaBasis`는 반올림 전 계산에 필요한 평점 산정 학점과 평점×학점 합계이며, GPA는 소수점 2자리 반올림한 값이다. `delta`는 표시값의 전후 차이(학점 1자리, GPA 2자리)이며 계산 불확실 시 null이다.

- 학점×평점의 합을 GPA 산정 대상 학점의 합으로 나눈다. 중간 GPA를 반올림해서 다시 평균하지 않는다. F0는 GPA 분모에 포함되고 취득학점에는 포함되지 않는다. S는 취득학점만 반영, U/W는 둘 다 제외한다.
- 기존의 무효 성적은 제외한다. 재수강 시에는 원래 성적 기여분을 제거하고 예상 성적을 **한 번** 반영한다. 낮아진 성적도 그대로 반영하며 기존 F0를 통과 성적으로 대체하면 취득학점이 증가한다. 동일 과목의 교과번호·과목명·학점이 모두 같은 경우만 기존 수강 기록과 연결한다. 대체 지정 과목은 공식 관계 데이터 확보 이후 확장한다.
- 포기 시 해당 과목의 취득학점과 GPA 기여분을 모두 제외한다. 유효 성적이 불확실하면 기존 집계와 동일하게 해당 결과에 null 및 경고를 반환한다.
- 학점포기제(학점취소제)는 대학신문의 2026-12-22 보도에 따르면 2027학년도 1학기 도입 예정으로, 7학기 이상 수료 재학생·졸업사정 전 1회·최대 6학점·필수/장학금 지원 특수과목 제한·취소 후 재수강 불가가 합의되었다. 2027-01-01 확인 시점에 공식 시행 세칙은 찾지 못했다. `policy.waiver.status=ANNOUNCED`, `eligibilityVerified=false`를 유지한다. 성적표/카탈로그의 필수 교과구분, 모든 지정 과목 수강이 필요한 명시적 과목 수 요건, 명칭으로 식별한 캡스톤/종합설계를 제한하며 성적표 W 기록과 동일 번호 과목은 안전을 위해 예상 성적 및 재수강 등록을 제한한다. 일반 수강철회와 학점취소 W의 구분은 공식 데이터가 필요하다. F/U처럼 취득학점 없는 과목과 미분류 과목 역시 세칙 확인 전 제한한다. 신청 이력, 재학/수료 상태, 장학금 지원 여부는 확정하지 않는다. FE는 `WAIVER_POLICY_UNVERIFIED` 경고를 표시한다.
- 시뮬레이션은 기존 졸업요건 엔진을 사용하여 취득학점뿐 아니라 교양 인정 상한, 교과구분, 지정과목 요건, 평점 기준을 전후 재계산한다. 정식 졸업사정 또는 실제 학점취소 가능 여부는 아니다.

### 졸업요건 영향 응답 (`data.graduationImpact`)

| 필드 | 설명 |
| --- | --- |
| `coverage` | `EVALUATED`: 적용 기준 존재, `PARTIAL`: 직접 추가 과목 제외, `UNAVAILABLE`: 적용 기준 누락/중복. EVALUATED라도 개별 요건은 unknown일 수 있음 |
| `before`, `after` | `status`, `recognizedCredits`, `earnedCredits`, `projectedCredits`, `remainingCredits`, `recognition`, `gpa`, `counts`, `requirements`, `warnings`, `progressPercent`, `requirementSet` |
| `changedRequirements` | 전후 상태 또는 값이 달라진 요건 배열 (`code`, `title`, `before`, `after`) |
| `omittedManualAdditions` | 과목 ID·카탈로그가 없는 직접 추가 과목 수. GPA 계산에는 포함하되 졸업요건 계산에서는 제외 |
| `waiverCheck` | `NOT_REQUESTED`, `AT_RISK` (취소를 하지 않은 동일 시나리오와 비교하여 충족 요건 상실/부족 증가), `UNKNOWN`, `NO_KNOWN_SHORTFALL` |
| `waiverRiskRuleCodes` | 학점취소로 부족분이 늘어난 확인 가능한 요건 코드 |
| `officialEligibilityVerified`, `simulated` | 항상 false, true. NO_KNOWN_SHORTFALL도 공식 자격 판정이 아님 |

직접 입력 모드(`MANUAL`)는 `graduationImpact: null`. 가상 졸업요건 결과는 성적표·학적의 변경 없이 산출되며, 과목 ID 없는 직접 추가 시 실제 이수과목을 조회할 수 없어 제외한다. 시뮬레이션 중 성적/학적 데이터 버전 또는 기록의 내용이 바뀌면 409를 반환하는 이유도 두 집계가 동일한 학생 기록을 사용하기 위해서다. `WAIVER_GRADUATION_RISK`가 있을 때는 취소 가능하다고 표시하지 말고 위험 안내를 우선 표시한다. 기존 기준 데이터에 없는 장학금, 학점취소 이력, 공식 신청·졸업사정은 검증 불가다.

### 3. 오류 처리

| HTTP | 오류 코드 예시 | 처리 |
| --- | --- | --- |
| 400 | `INVALID_SIMULATION` | 형식·학점/등급·중복 ID·수량 오류 수정 |
| 401 / 403 | `UNAUTHENTICATED`, `CSRF_INVALID` | 로그인/세션 확인 |
| 409 | `STUDENT_DATA_CHANGED` | 옵션 재조회 후 입력 재확인 |
| 422 | `INVALID_RECORD`, `RETAKE_LINK_REQUIRED`, `ORIGINAL_GRADE_NOT_ELIGIBLE`, `WAIVER_LIMIT_EXCEEDED`, `REQUIRED_COURSE`, `SPECIAL_COURSE`, `CANCELLED_COURSE_RETAKE_UNVERIFIED`, `COURSE_ELIGIBILITY_UNKNOWN` 등 | 해당 과목 또는 연결/조건을 확인하고 재계산 |

### 근거

- [서울시립대학교 학사내규 제8조(재수강과목의 수강신청)](https://rule.uos.ac.kr/lmxsrv/law/lawFullContent.srv?SEQ=24&SEQ_HISTORY=2070)
- [서울시립대학교 학점 및 성적관리 등급표](https://www.uos.ac.kr/kor/html/uaInfo/result/manage/manage.do?identified=anonymous)
- [서울시립대신문 2026년 말 총학생회 공약 이행 점검: 학점포기제](https://press.uos.ac.kr/news/articleView.html?idxno=14853) — 공식 시행 공고 및 세칙 발표 후 재검증 필요.
- [서울시립대신문 2026년 5월 학점포기제 도입 기사](https://press.uos.ac.kr/news/articleView.html?idxno=14767) — 캡스톤 등 제한 대상에 관한 합의 배경. 이후 12월 보도를 함께 참고.
