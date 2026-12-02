const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const childProcess = require('node:child_process');
const { extractTables, DocumentExtractorUnavailable } = require('../dist/academics/parsers/document-extractor');

function fakeChild() {
  const child = new EventEmitter();
  child.stdout = new EventEmitter();
  child.stderr = { resume() {} };
  child.stdin = new EventEmitter();
  child.stdin.end = () => {};
  child.killed = false;
  child.kill = () => { child.killed = true; };
  return child;
}

for (const cause of ['output-limit', 'stdin-failure']) {
  test(`extractor waits for subprocess close after ${cause}`, async (t) => {
    const child = fakeChild();
    t.mock.method(childProcess, 'spawn', () => child);
    let settled = false;
    const pending = extractTables(Buffer.from('fixture'), 'xlsx').finally(() => { settled = true; });
    const rejection = assert.rejects(pending, error => error instanceof Error);
    if (cause === 'output-limit') child.stdout.emit('data', Buffer.alloc(8 * 1024 * 1024 + 1));
    else child.stdin.emit('error', Object.assign(new Error('private details'), { code: 'EIO' }));
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(child.killed, true);
    assert.equal(settled, false);
    child.emit('close', null, 'SIGTERM');
    await rejection;
    assert.equal(settled, true);
  });
}

test('spawn failure returns an unavailable error after streams close', async (t) => {
  const child = fakeChild();
  t.mock.method(childProcess, 'spawn', () => child);
  const pending = assert.rejects(extractTables(Buffer.from('fixture'), 'pdf'), error => error instanceof DocumentExtractorUnavailable);
  child.emit('error', new Error('private executable path'));
  child.emit('close', -2, null);
  await pending;
});
