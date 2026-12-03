'use strict';
const assert = require('node:assert/strict');
const { test } = require('node:test');
const session = require('express-session');
const OracleStore = require('..')(session);

test('the Express store round-trips and deletes a session through Oracle callbacks', async () => {
  const rows = new Map();
  const seen = [];
  const connection = {
    execute(sql, binds, options, callback) {
      if (typeof options === 'function') callback = options;
      const operation = sql.trim().split(' ')[0];
      seen.push(operation);
      assert.equal(binds.sessionid, 'test-session');
      assert.match(sql, /:sessionid/);
      if (operation === 'MERGE') {
        assert.ok(binds.expires > Math.floor(Date.now() / 1000));
        rows.set(binds.sessionid, binds.attributes);
      } else if (operation === 'DELETE') {
        rows.delete(binds.sessionid);
      }
      const data = rows.get(binds.sessionid);
      queueMicrotask(() => callback(null, { rows: data === undefined ? [] : [[data]] }));
    },
    close(callback) {
      queueMicrotask(() => callback(null));
    },
  };
  const store = await new Promise((resolve, reject) => {
    const instance = new OracleStore({ createDatabaseTable: false }, connection,
      (error) => error ? reject(error) : resolve(instance));
  });
  const call = (method, ...args) => new Promise((resolve, reject) => {
    store[method](...args, (error, value) => error ? reject(error) : resolve(value));
  });
  try {
    assert.ok(store instanceof session.Store);
    await call('set', 'test-session', { dummy: true });
    assert.deepEqual(await call('get', 'test-session'), { dummy: true });
    await call('destroy', 'test-session');
    assert.equal(await call('get', 'test-session'), null);
    assert.deepEqual(seen, ['MERGE', 'SELECT', 'DELETE', 'SELECT']);
  } finally {
    await call('close');
  }
});
