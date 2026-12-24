const { test, mock } = require('node:test');
const assert = require('node:assert/strict');
const { act } = require('react-test-renderer');

// Read-side behaviour of hooks/household-list.ts, run against every provider
// built on it. `fixture()` renders the provider with two consumers and exposes
// the deferred reads, the AppState listeners (`appState`) and `pendWrite()`, which starts a write that
// stays pending until the returned function is called; `row(id, householdId)` builds a valid row.
exports.readContract = ({ fixture, row, loadError }) => {
  // Loads the list; `withClock` runs a body on a fake Date so the 30 s throttle needs no real wait.
  const loaded = async (f, rows = [row('1', 'h')]) => { await act(async () => f.reads[0].resolve(rows)); };
  const withClock = async body => {
    mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
    try { await body(ms => mock.timers.tick(ms)); } finally { mock.timers.reset(); }
  };

  test('a pull starts exactly one read, a second refresh during it starts none, and the rows never blank', async () => {
    const f = fixture();
    await loaded(f);
    let pulling;
    act(() => { pulling = f.first.refresh('pull'); });
    assert.equal(f.reads.length, 2);
    assert.equal(f.first.refreshing, true);
    assert.equal(f.first.loading, false);
    assert.equal(f.first.items.length, 1);
    await act(async () => { await f.second.refresh('pull'); await f.first.refresh('foreground'); });
    assert.equal(f.reads.length, 2);
    await act(async () => { f.reads[1].resolve([row('1', 'h'), row('2', 'h')]); await pulling; });
    assert.equal(f.first.refreshing, false);
    assert.equal(f.second.items.length, 2);
    f.dispose();
  });

  test('focus and foreground skip within 30 s of a successful read and run after it; a pull always runs', async () => {
    await withClock(async tick => {
      const f = fixture();
      await loaded(f);
      await act(async () => { await f.first.refresh('focus'); await f.first.refresh('foreground'); });
      assert.equal(f.reads.length, 1, 'recent read: no new one');
      tick(29_000);
      await act(async () => { await f.first.refresh('focus'); });
      assert.equal(f.reads.length, 1);
      let pulling;
      act(() => { pulling = f.first.refresh('pull'); });
      assert.equal(f.reads.length, 2, 'a pull ignores the throttle');
      await act(async () => { f.reads[1].resolve([row('1', 'h')]); await pulling; });
      tick(29_000);
      await act(async () => { await f.first.refresh('focus'); });
      assert.equal(f.reads.length, 2, 'the window restarts after the pull');
      tick(2_000);
      let focusing;
      act(() => { focusing = f.first.refresh('focus'); });
      assert.equal(f.reads.length, 3);
      await act(async () => { f.reads[2].resolve([row('1', 'h')]); await focusing; });
      tick(31_000);
      act(() => { void f.first.refresh('foreground'); });
      assert.equal(f.reads.length, 4);
      await act(async () => f.reads[3].resolve([row('1', 'h')]));
      f.dispose();
    });
  });

  test('a failed read does not start the throttle window', async () => {
    await withClock(async tick => {
      const f = fixture();
      await loaded(f);
      tick(31_000);
      let pulling;
      act(() => { pulling = f.first.refresh('pull'); });
      await act(async () => { f.reads[1].reject(new Error('offline')); await pulling; });
      let focusing;
      act(() => { focusing = f.first.refresh('focus'); });
      assert.equal(f.reads.length, 3, 'only the failure happened since the last success');
      await act(async () => { f.reads[2].resolve([row('1', 'h')]); await focusing; });
      f.dispose();
    });
  });

  test('no refresh starts while a write is pending', async () => {
    const f = fixture();
    await loaded(f);
    const release = f.pendWrite();
    const reads = f.reads.length;
    await act(async () => { await f.first.refresh('pull'); await f.first.refresh('focus'); await f.first.refresh('foreground'); });
    assert.equal(f.reads.length, reads);
    await act(async () => release());
    f.dispose();
  });

  test(`a failed refresh keeps the rows, sets ${loadError} without loading, and the next success clears it`, async () => {
    const f = fixture();
    await loaded(f);
    let pulling;
    act(() => { pulling = f.first.refresh('pull'); });
    await act(async () => { f.reads[1].reject(new Error('offline')); await pulling; });
    assert.equal(f.first.refreshError, loadError);
    assert.equal(f.second.refreshError, loadError);
    assert.equal(f.first.error, null);
    assert.equal(f.first.loading, false);
    assert.equal(f.first.refreshing, false);
    assert.equal(f.first.items.length, 1);
    act(() => { pulling = f.first.refresh('pull'); });
    await act(async () => { f.reads[2].resolve([row('1', 'h')]); await pulling; });
    assert.equal(f.first.refreshError, null);
    f.dispose();
  });

  test(`a successful refresh clears the full-screen ${loadError} left by a failed re-read (final review)`, async () => {
    const f = fixture();
    await loaded(f);
    let rereading;
    act(() => { rereading = f.first.fetchItems(); });
    await act(async () => { f.reads[1].reject(new Error('offline')); await rereading; });
    assert.equal(f.first.error, loadError);
    let pulling;
    act(() => { pulling = f.first.refresh('pull'); });
    await act(async () => { f.reads[2].resolve([row('1', 'h')]); await pulling; });
    assert.equal(f.first.error, null);
    assert.equal(f.first.items.length, 1);
    f.dispose();
  });

  test('an AppState active event refreshes, other states do not, and unmount removes the listener', async () => {
    await withClock(async tick => {
      const f = fixture();
      await loaded(f);
      assert.equal(f.appState.listeners.size, 1);
      tick(31_000);
      await act(async () => { f.appState.emit('background'); f.appState.emit('inactive'); });
      assert.equal(f.reads.length, 1);
      act(() => { f.appState.emit('active'); });
      assert.equal(f.reads.length, 2);
      await act(async () => f.reads[1].resolve([row('1', 'h')]));
      f.dispose();
      assert.equal(f.appState.listeners.size, 0);
    });
  });

  // KAN-206: a return to the app recovers a failed load without a manual tap.
  test('a foreground event after a failed full read starts a full read, not a throttled refresh', async () => {
    const f = fixture();
    await act(async () => f.reads[0].reject(new Error('offline')));
    assert.equal(f.first.error, loadError);
    act(() => { f.appState.emit('active'); });
    assert.equal(f.reads.length, 2);
    await act(async () => f.reads[1].resolve([row('1', 'h')]));
    assert.equal(f.first.error, null);
    assert.equal(f.first.items.length, 1);
    f.dispose();
  });

  test('a foreground event after a failed refresh retries inside the throttle window', async () => {
    await withClock(async tick => {
      const f = fixture();
      await loaded(f);
      let pulling;
      act(() => { pulling = f.first.refresh('pull'); });
      await act(async () => { f.reads[1].reject(new Error('offline')); await pulling; });
      assert.equal(f.first.refreshError, loadError);
      tick(1_000);
      act(() => { f.appState.emit('active'); });
      assert.equal(f.reads.length, 3);
      await act(async () => f.reads[2].resolve([row('1', 'h')]));
      assert.equal(f.first.refreshError, null);
      f.dispose();
    });
  });

  // Review Focus 1: only the failed states bypass the single-flight and write guards.
  test('a foreground event within 30 s of a successful read starts nothing', async () => {
    await withClock(async tick => {
      const f = fixture();
      await loaded(f);
      tick(1_000);
      act(() => { f.appState.emit('active'); });
      assert.equal(f.reads.length, 1);
      f.dispose();
    });
  });

  test('a foreground event during a read or a pending write starts nothing', async () => {
    const f = fixture();
    act(() => { f.appState.emit('active'); });
    assert.equal(f.reads.length, 1, 'the first load is still in flight');
    await act(async () => f.reads[0].reject(new Error('offline')));
    const release = f.pendWrite();
    const reads = f.reads.length;
    act(() => { f.appState.emit('active'); });
    assert.equal(f.reads.length, reads, 'a pending write blocks the retry');
    await act(async () => release());
    f.dispose();
  });

  // Review Focus 1: a foreground during the household lookup must not restart (and discard) it.
  test('a foreground event during the household lookup, or signed out, starts nothing (KAN-206)', async () => {
    const f = fixture();
    await act(async () => f.reads[0].resolve([row('1', 'h')]));
    const reads = f.reads.length;
    f.change({ id: 'u' }, null, { loading: true, error: null });
    act(() => { f.appState.emit('active'); });
    assert.equal(f.refreshes.length, 0, 'the lookup in flight is not restarted');
    f.change({ id: 'u' }, null, { loading: true, error: 'household_unavailable' });
    act(() => { f.appState.emit('active'); });
    assert.equal(f.refreshes.length, 0, 'a retried lookup in flight is not restarted either');
    f.change({ id: 'u' }, null, { loading: false, error: null });
    act(() => { f.appState.emit('active'); });
    assert.equal(f.refreshes.length, 0, 'an unloaded scope without an error is not retried');
    assert.equal(f.reads.length, reads);
    f.change(null, null, { loading: false, error: 'household_unavailable' });
    act(() => { f.appState.emit('active'); });
    assert.equal(f.refreshes.length, 0, 'signed out');
    assert.equal(f.reads.length, reads);
    f.dispose();
  });

  test('a foreground event after a household error re-runs the lookup once (KAN-206)', async () => {
    const f = fixture();
    await act(async () => f.reads[0].resolve([row('1', 'h')]));
    const reads = f.reads.length;
    f.change({ id: 'u' }, null, { loading: false, error: 'household_unavailable' });
    act(() => { f.appState.emit('active'); });
    assert.equal(f.refreshes.length, 1);
    assert.equal(f.reads.length, reads);
    f.dispose();
  });

  test('while the household is being looked up the list reports loading, not an empty list (KAN-334)', async () => {
    const f = fixture();
    await loaded(f);
    f.change({ id: 'u' }, null, { loading: true, error: null });
    assert.equal(f.first.loading, true);
    assert.equal(f.second.loading, true);
    f.change({ id: 'u' }, null, { loading: false, error: 'err_no_household' });
    assert.equal(f.first.loading, false);
    f.dispose();
  });

  test('a refresh that started under another household is dropped', async () => {
    const f = fixture();
    await loaded(f);
    let pulling;
    act(() => { pulling = f.first.refresh('pull'); });
    f.change({ id: 'other' }, 'other-household');
    await act(async () => { f.reads[1].resolve([row('private', 'h')]); await pulling; });
    assert.deepEqual(f.first.items, []);
    assert.equal(f.first.refreshError, null);
    await act(async () => f.reads[2].resolve([row('safe', 'other-household')]));
    assert.deepEqual(f.first.items.map(it => it.id), ['safe']);
    f.dispose();
  });
  test('newest read wins and a user or household change clears state and discards old requests', async () => {
    const f = fixture();
    let newest;
    act(() => { newest = f.first.fetchItems(); });
    await act(async () => { f.reads[1].resolve([row('new', 'h')]); await newest; });
    await act(async () => f.reads[0].resolve([row('old', 'h')]));
    assert.equal(f.first.items[0].id, 'new');
    let abandoned;
    act(() => { abandoned = f.first.fetchItems(); });
    f.change({ id: 'other' }, 'other-household');
    assert.deepEqual(f.first.items, []);
    await act(async () => { f.reads[2].resolve([row('private', 'h')]); await abandoned; });
    assert.deepEqual(f.first.items, []);
    await act(async () => f.reads[3].resolve([row('safe', 'other-household')]));
    assert.equal(f.first.items[0].id, 'safe');
    f.change({ id: 'other' }, 'third-household');
    assert.deepEqual(f.first.items, []);
    f.change(null, null);
    assert.deepEqual(f.first.items, []);
    f.dispose();
  });

  test(`failed initial fetch is ${loadError} and retry recovers`, async () => {
    const f = fixture();
    await act(async () => f.reads[0].reject(new Error('offline')));
    assert.equal(f.first.error, loadError);
    assert.equal(f.first.loading, false);
    let retry;
    act(() => { retry = f.first.retry(); });
    await act(async () => { f.reads[1].resolve([row('1', 'h')]); await retry; });
    assert.equal(f.first.error, null);
    assert.equal(f.first.items.length, 1);
    f.dispose();
  });

  // A household lookup that failed (timeout, network, server) is a load failure, not a missing
  // household: the list shows its load message and Try again re-runs the lookup.
  test(`a failed household lookup shows ${loadError}, retry re-runs the lookup, and no household keeps err_no_household`, async () => {
    const f = fixture();
    await act(async () => f.reads[0].resolve([row('1', 'h')]));
    const reads = f.reads.length;
    f.change({ id: 'u' }, null, { loading: false, error: 'household_unavailable' });
    assert.equal(f.first.error, loadError);
    assert.equal(f.second.error, loadError);
    assert.equal(f.first.loading, false);
    await act(async () => { await f.first.retry(); });
    assert.equal(f.refreshes.length, 1, 'retry re-runs the household lookup');
    assert.equal(f.reads.length, reads, 'not a list read');
    f.change({ id: 'u' }, null, { loading: false, error: 'err_no_household' });
    assert.equal(f.first.error, 'err_no_household');
    f.dispose();
  });
};
