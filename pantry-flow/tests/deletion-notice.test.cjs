// KAN-287 (TEST-14): the deletion notices that the screen tests do not reach. A marker that cannot be written and an open() that is refused
// (a deletion still running, or an earlier one to check first) each name their own text, and none of them offers Try again.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./helpers.cjs');

const { noticeKey, canTryAgain } = load('lib/deletion-notice.ts');
const { en } = load('lib/i18n/en.ts');

test('a marker that could not be written reads as the marker failure, and Try again is not offered', () => {
  const notice = { kind: 'marker_failed' };
  assert.equal(noticeKey(notice), 'deletion_err_marker');
  assert.equal(typeof en[noticeKey(notice)], 'string');
  assert.equal(canTryAgain(notice), false);
});

test('a refused open names its reason: busy for a running deletion, the earlier deletion check otherwise', () => {
  assert.equal(noticeKey({ kind: 'not_available', reason: 'busy' }), 'deletion_not_available_busy');
  assert.equal(noticeKey({ kind: 'not_available', reason: 'reconcile_first' }), 'deletion_not_available_reconcile');
  assert.notEqual(en.deletion_not_available_busy, en.deletion_not_available_reconcile);
  for (const reason of ['busy', 'reconcile_first']) assert.equal(canTryAgain({ kind: 'not_available', reason }), false, reason);
});
