# DB 마이그레이션

Prisma CLI는 `migrations/*/migration.sql`을 순서대로 적용합니다. API는 `pg`를 사용하며, DB 정의는 버전별 SQL에서 관리합니다.

## 빈 DB와 이후 배포

저장소 루트에서 `npm ci`를 실행합니다. 로컬은 `apps/api/.env`에 `DATABASE_URL`을 설정하고, 배포 환경은 마이그레이션 작업에 대상 DB의 연결 문자열을 주입합니다.

```sh
npm run db:migrate
npm run db:status
```

배포에서는 Prisma CLI 개발 의존성을 설치한 작업에서 `npm run db:migrate`를 실행하고, 성공 후 새 API를 시작합니다. 이후 스키마 변경은 다음 번호의 `migration.sql`로 추가합니다.

## 2026-12-25 브랜치 통합

013·014 번호가 양쪽 브랜치에서 사용되었지만 Prisma migration ID는 번호가 아니라 전체 디렉터리 이름입니다. 네 마이그레이션은 이름이 다르고 독립적으로 적용 가능하므로 기존 파일명과 체크섬을 보존합니다. 이미 개발 DB에 적용되었을 수 있는 이름을 바꾸거나 이력을 수동 수정하지 않습니다. 신규 마이그레이션은 015부터 시작합니다.

- 013_certification_requirements
- 013_server_query_indexes
- 014_minimize_document_metadata
- 014_minimum_gpa_requirement

`seeds/basic-language-requirements.sql`은 기존 요건 세트에 대한 별도 시드입니다. 적용 전 대상 데이터와 출처를 확인하고 별도로 실행합니다. 브랜치 통합만으로 실제 DB를 변경하지 않습니다.

## SQL을 수동 적용한 기존 DB

최초 전환 시 대상 DB의 실제 정의를 마이그레이션 SQL과 대조하고, 이미 반영된 버전만 등록합니다. 이전 학사 DB의 `student_course_records`에 `retake`, `retake_reference`가 있는지도 확인합니다. 차이가 있는 버전은 차이를 해소한 뒤 등록합니다.

예를 들어 인증과 학사 스키마가 모두 일치하고 이후 버전이 아직 적용되지 않았다면, 저장소 루트에서 다음 명령을 실행합니다.

```sh
npm exec -w @sipyeong/api -- prisma migrate resolve --applied 001_auth
npm exec -w @sipyeong/api -- prisma migrate resolve --applied 002_academic_records
npm run db:migrate
npm run db:status
```

`migrate resolve --applied`는 적용 이력을 기록합니다. 빈 DB에서는 이 단계를 건너뛰고 `db:migrate`를 실행합니다.
