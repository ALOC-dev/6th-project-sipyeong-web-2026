const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Subject, of, throwError } = require('rxjs');
const { UploadCapacityInterceptor } = require('../dist/academics/upload-capacity.interceptor');
const { positiveInteger } = require('../dist/common/database');

test('upload capacity rejects excess work and releases success, failure and cancellation', () => {
  const gate = new UploadCapacityInterceptor();
  const pending = [new Subject(), new Subject()];
  const subscriptions = pending.map(subject => gate.intercept({}, { handle: () => subject }).subscribe({ error() {} }));
  assert.throws(() => gate.intercept({}, { handle: () => of(1) }), error => error.getStatus() === 503);
  subscriptions[0].unsubscribe();
  gate.intercept({}, { handle: () => throwError(() => new Error('failed')) }).subscribe({ error() {} });
  gate.intercept({}, { handle: () => of(1) }).subscribe();
  pending[1].complete();
  gate.intercept({}, { handle: () => of(1) }).subscribe();
});

test('invalid resource configuration fails closed', () => {
  process.env.TEST_RESOURCE_LIMIT = '0';
  assert.throws(() => positiveInteger('TEST_RESOURCE_LIMIT', 2));
  delete process.env.TEST_RESOURCE_LIMIT;
  assert.equal(positiveInteger('TEST_RESOURCE_LIMIT', 2), 2);
});
