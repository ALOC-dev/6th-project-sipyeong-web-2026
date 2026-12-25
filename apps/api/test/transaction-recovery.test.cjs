const { DatabaseService } = require('../dist/database/database.service');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { AcademicsStore } = require('../dist/academics/academics.store');

test('failed rollback discards connection without hiding original transaction failure', async () => {
  const store = new AcademicsStore(new DatabaseService());
  await store.database.end();
  const original = Object.assign(new Error('write failed'), { code: '40P01' });
  let released, rollback = false;
  store.database = { connect: async () => ({
    async query(sql) {
      if (sql === 'BEGIN') return { rows: [] };
      if (sql === 'ROLLBACK') { rollback = true; throw new Error('connection lost'); }
      throw original;
    },
    release(reason) { released = reason; },
  }) };
  await assert.rejects(store.save('account', []), error => error === original);
  assert.equal(rollback, true);
  assert.ok(released instanceof Error);
});
