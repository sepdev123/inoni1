const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const test = require('node:test');
const { watchClientErrors, wrapClient } = require('./db');

test('checked-out PostgreSQL client errors are logged and handled', () => {
  const client = new EventEmitter();
  const originalConsoleError = console.error;
  const messages = [];
  console.error = (message) => messages.push(message);
  try {
    const unwatch = watchClientErrors(client);
    client.emit('error', Object.assign(new Error('Connection terminated unexpectedly'), { code: '08006' }));

    assert.equal(messages.length, 1);
    assert.match(messages[0], /Checked-out PostgreSQL client error \(08006\)/);
    assert.match(messages[0], /Connection terminated unexpectedly/);

    unwatch();
    assert.equal(client.listenerCount('error'), 0);
  } finally {
    console.error = originalConsoleError;
  }
});

test('wrapped PostgreSQL client removes its error listener before pool release', () => {
  const client = new EventEmitter();
  let releaseCount = 0;
  client.query = async () => ({ command: 'SELECT', rowCount: 1, rows: [{ value: 1 }] });
  client.release = () => { releaseCount += 1; };

  const wrapped = wrapClient(client, () => false);
  assert.equal(client.listenerCount('error'), 1);
  wrapped.release();

  assert.equal(releaseCount, 1);
  assert.equal(client.listenerCount('error'), 0);
});
