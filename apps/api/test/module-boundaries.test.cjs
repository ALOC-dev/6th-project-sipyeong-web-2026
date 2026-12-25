const { test } = require('node:test');
const assert = require('node:assert/strict');
const { NestFactory } = require('@nestjs/core');
const { AppModule } = require('../dist/app.module');
const { SessionGuard } = require('../dist/auth/session.guard');
const { DatabaseService } = require('../dist/database/database.service');
const { AuthStore } = require('../dist/auth/auth.store');
const { ProfileStore } = require('../dist/profile/profile.store');
const { GradesStore } = require('../dist/grades/grades.store');
const { GraduationStore } = require('../dist/graduation/graduation.store');
const { CoursesStore } = require('../dist/courses/courses.store');
const { OverviewService } = require('../dist/overview/overview.service');
const { GraduationService } = require('../dist/graduation/graduation.service');
const { RoadmapService } = require('../dist/roadmap/roadmap.service');

test('refactored routes retain their owners, session guard and shared database', async () => {
  const app = await NestFactory.create(AppModule, { logger: false });
  app.setGlobalPrefix('api');
  const calls = [];
  const routes = [
    ['summary', OverviewService, 'summary'],
    ['graduation', GraduationService, 'progress'],
    ['roadmap', RoadmapService, 'roadmap'],
  ];
  for (const [route, provider, method] of routes) {
    app.get(provider)[method] = async userId => {
      calls.push([route, userId]);
      return { route };
    };
  }
  const database = app.get(DatabaseService);
  for (const store of [AuthStore, ProfileStore, GradesStore, GraduationStore, CoursesStore]) {
    assert.equal(app.get(store).database, database);
  }
  await app.listen(0, '127.0.0.1');
  const originalGuard = SessionGuard.prototype.canActivate;
  try {
    const base = await app.getUrl();
    for (const [route] of routes) {
      assert.equal((await fetch(base + '/api/me/' + route)).status, 401);
    }
    SessionGuard.prototype.canActivate = context => {
      context.switchToHttp().getRequest().academicSession = { userId: 'test-user' };
      return true;
    };
    for (const [route] of routes) {
      const response = await fetch(base + '/api/me/' + route);
      assert.equal(response.status, 200);
      const result = await response.json();
      assert.deepEqual(result.data, { route });
      assert.equal(typeof result.meta.requestId, 'string');
      assert.equal(response.headers.get('cache-control'), 'private, no-store');
    }
    assert.deepEqual(calls, routes.map(([route]) => [route, 'test-user']));
  } finally {
    SessionGuard.prototype.canActivate = originalGuard;
    await app.close();
  }
});
