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

// KAN-282: write-side behaviour both providers build from the same guards (beginMutation, the per-item lock,
// dropIfMissing, outcomeOf, rereadIfUnloaded with the KAN-340 owed re-read). The guards are duplicated in
// usePantryItems.tsx and useShoppingItems.tsx; this contract runs against both, so a change made in one copy
// only fails here. Domain-only writes (the pantry status write, the shopping bulk actions) keep their own tests.
// `write(f, op, id, answer, who)` starts a write through consumer `who` ('first' by default): op is 'add' (a new
// row `id`), 'edit' (rename `id` to "Edited <id>") or 'remove'; answer is 'ok', 'missing', 'unclear' (no
// database answer), 'refused' (a coded rejection) or a promise of one of them. `sent(f)` counts the writes that
// reached the data layer; `edited(item)` says whether an item carries an edit's result.
exports.writeContract = ({ fixture, row, loadError, write, sent, edited }) => {
  const { deferred } = require('./helpers.cjs');
  const UNCONFIRMED = 'PF_WRITE_UNCONFIRMED';
  const ids = items => items.map(it => it.id).sort();
  const listed = async rows => { const f = fixture(); await act(async () => f.reads[0].resolve(rows)); return f; };
  const settled = async (f, op, id, answer, who) => {
    let outcome;
    await act(async () => { outcome = await write(f, op, id, answer, who).then(value => ({ value }), error => ({ error })); });
    return outcome;
  };
  // A write whose answer arrives when `settle(answer)` is called; flushed so its request is already sent.
  const pending = async (f, op, id, who) => {
    const answer = deferred();
    let promise;
    await act(async () => { promise = write(f, op, id, answer.promise, who); promise.catch(() => {}); });
    return {
      settle: async value => {
        let outcome;
        await act(async () => { answer.resolve(value); outcome = await promise.then(v => ({ value: v }), error => ({ error })); });
        return outcome;
      },
    };
  };
  const answerReads = async (f, rows, from = 1) => {
    for (let i = from; i < f.reads.length; i++) await act(async () => f.reads[i].resolve(rows));
  };

  test('write contract: a write without an active household rejects and sends nothing', async () => {
    const f = await listed([row('1', 'h')]);
    f.change({ id: 'u' }, null);
    for (const [op, id] of [['add', '3'], ['edit', '1'], ['remove', '1']]) {
      const { error } = await settled(f, op, id, 'ok');
      assert.match(error.message, /No active household/, op);
    }
    assert.equal(sent(f), 0);
    f.dispose();
  });

  test('write contract: a pending item write locks that item for every consumer; other items stay available and the lock is released after success and failure', async () => {
    const f = await listed([row('1', 'h'), row('2', 'h')]);
    const first = await pending(f, 'edit', '1');
    for (const op of ['edit', 'remove']) {
      const { error } = await settled(f, op, '1', 'ok', 'second');
      assert.match(error.message, /already pending/, op);
    }
    assert.equal(sent(f), 1, 'the locked writes sent nothing');
    const other = await settled(f, 'edit', '2', 'ok', 'second');
    assert.equal(other.error, undefined, 'another item is not locked');
    assert.equal((await first.settle('ok')).error, undefined);
    assert.equal(edited(f.second.getItem('1')), true);
    assert.equal((await settled(f, 'edit', '2', 'refused')).error.code, '42501');
    assert.equal((await settled(f, 'edit', '2', 'ok')).error, undefined, 'released after a failure');
    assert.equal((await settled(f, 'remove', '1', 'ok', 'second')).error, undefined, 'released after a success');
    assert.deepEqual(ids(f.first.items), ['2']);
    f.dispose();
  });

  for (const op of ['edit', 'remove']) {
    test(`write contract: a missing-record ${op} drops the row at once, keeps the original error and re-reads the list`, async () => {
      const f = await listed([row('1', 'h'), row('2', 'h')]);
      const { error } = await settled(f, op, '1', 'missing');
      assert.ok(error && error.code !== UNCONFIRMED, 'the caller gets the missing-record error');
      assert.deepEqual(ids(f.first.items), ['2'], 'dropped before the re-read answers');
      assert.deepEqual(ids(f.second.items), ['2']);
      assert.equal(f.reads.length, 2);
      await answerReads(f, [row('2', 'h'), row('9', 'h')]);
      assert.deepEqual(ids(f.first.items), ['2', '9']);
      assert.equal(f.first.loading, false);
      assert.equal(f.first.error, null);
      f.dispose();
    });
  }

  for (const [op, id] of [['add', '3'], ['edit', '1'], ['remove', '1']]) {
    test(`write contract: a refused ${op} keeps the rows, passes the error on and re-reads nothing`, async () => {
      const f = await listed([row('1', 'h'), row('2', 'h')]);
      const { error } = await settled(f, op, id, 'refused');
      assert.equal(error.code, '42501');
      assert.deepEqual(ids(f.first.items), ['1', '2']);
      assert.equal(f.reads.length, 1);
      assert.equal(f.first.refreshing, false);
      assert.equal(f.first.loading, false);
      f.dispose();
    });

    test(`write contract: an unclear ${op} keeps the rows, rejects as unconfirmed and re-reads as refreshing (KAN-127, KAN-132)`, async () => {
      const f = await listed([row('1', 'h'), row('2', 'h')]);
      const { error } = await settled(f, op, id, 'unclear');
      assert.equal(error.code, UNCONFIRMED);
      assert.deepEqual(ids(f.first.items), ['1', '2'], 'rows kept while the re-read runs');
      assert.equal(f.reads.length, 2);
      assert.equal(f.first.refreshing, true);
      assert.equal(f.first.loading, false);
      await answerReads(f, [row('2', 'h'), row('9', 'h')]);
      assert.deepEqual(ids(f.second.items), ['2', '9']);
      assert.equal(f.first.refreshing, false);
      f.dispose();
    });

    test(`write contract: a confirmed ${op} on a loaded list shows in every consumer and re-reads nothing`, async () => {
      const f = await listed([row('1', 'h'), row('2', 'h')]);
      const { error } = await settled(f, op, id, 'ok');
      assert.equal(error, undefined);
      const expected = { add: ['1', '2', '3'], edit: ['1', '2'], remove: ['2'] }[op];
      assert.deepEqual(ids(f.second.items), expected);
      if (op === 'edit') assert.equal(edited(f.second.getItem('1')), true);
      assert.equal(f.reads.length, 1);
      assert.equal(f.first.refreshing, false);
      f.dispose();
    });
  }

  test('write contract: a confirmed add while the first read is in flight ends with the full server list (KAN-32)', async () => {
    const f = fixture();
    assert.equal((await settled(f, 'add', '3', 'ok')).error, undefined);
    assert.equal(f.reads.length, 2, 'the discarded first read is run again');
    await answerReads(f, [row('1', 'h'), row('3', 'h')]);
    assert.deepEqual(ids(f.first.items), ['1', '3']);
    assert.equal(f.first.loading, false);
    assert.equal(f.first.error, null);
    f.dispose();
  });

  test(`write contract: a confirmed write after a failed load re-reads; a refused one keeps ${loadError} (KAN-32)`, async () => {
    const f = fixture();
    await act(async () => f.reads[0].reject(new Error('offline')));
    assert.equal(f.first.error, loadError);
    const refused = await pending(f, 'add', '3');
    assert.equal(f.first.error, loadError, 'the load error and its retry stay visible while the write runs');
    assert.equal(f.first.loading, false);
    assert.equal((await refused.settle('refused')).error.code, '42501');
    assert.equal(f.reads.length, 2);
    await act(async () => f.reads[1].reject(new Error('offline')));
    assert.equal(f.first.error, loadError, 'a failed write leaves the load error and its retry');
    assert.equal((await settled(f, 'add', '4', 'ok')).error, undefined);
    assert.equal(f.reads.length, 3);
    await answerReads(f, [row('1', 'h'), row('4', 'h')], 2);
    assert.equal(f.first.error, null);
    assert.deepEqual(ids(f.first.items), ['1', '4']);
    f.dispose();
  });

  test('write contract: an add whose row a refresh already shows leaves one entry', async () => {
    const f = await listed([row('1', 'h')]);
    const adding = await pending(f, 'add', '3');
    let full;
    act(() => { full = f.second.fetchItems(); });
    await act(async () => { f.reads[1].resolve([row('3', 'h'), row('1', 'h')]); await full; });
    assert.equal((await adding.settle('ok')).error, undefined);
    assert.deepEqual(f.first.items.map(it => it.id), ['3', '1']);
    assert.deepEqual(f.second.items.map(it => it.id), ['3', '1']);
    assert.equal(f.first.loading, false);
    f.dispose();
  });

  for (const answer of ['ok', 'missing', 'unclear']) {
    test(`write contract: an item write answered '${answer}' after a household change neither re-reads nor touches the new list (KAN-85)`, async () => {
      const f = await listed([row('1', 'h')]);
      const editing = await pending(f, 'edit', '1');
      f.change({ id: 'u' }, 'h2');
      assert.equal(f.reads.length, 2, "the new household's own load");
      // Settled before that load answers: the old write must not discard it.
      const { error } = await editing.settle(answer);
      if (answer === 'ok') assert.equal(error, undefined);
      else assert.equal(error.code === UNCONFIRMED, answer === 'unclear', 'the write got its own answer');
      assert.equal(f.reads.length, 2);
      await act(async () => f.reads[1].resolve([row('x', 'h2')]));
      assert.deepEqual(ids(f.first.items), ['x']);
      assert.equal(f.first.loading, false);
      assert.equal(f.first.refreshing, false);
      assert.equal(f.first.error, null);
      f.dispose();
    });
  }

  // ---- KAN-340: the re-read owed after an unknown outcome survives the writes that supersede it ----
  for (const [op, id] of [['add', '3'], ['edit', '1'], ['remove', '1']]) {
    test(`write contract: an unclear ${op} followed by a confirmed edit before the re-read answers ends in the server state (KAN-340)`, async () => {
      const f = await listed([row('1', 'h'), row('2', 'h')]);
      await settled(f, op, id, 'unclear');
      assert.equal((await settled(f, 'edit', '2', 'ok')).error, undefined);
      assert.equal(f.reads.length, 3, 'the superseded re-read is started again');
      await answerReads(f, [row('2', 'h'), row('9', 'h')]);
      assert.deepEqual(ids(f.first.items), ['2', '9']);
      assert.equal(f.first.refreshError, null);
      f.dispose();
    });
  }

  test('write contract: two unclear writes in a row are settled by one re-read after the last (KAN-340)', async () => {
    const f = await listed([row('1', 'h'), row('2', 'h')]);
    await settled(f, 'edit', '1', 'unclear');
    await settled(f, 'edit', '2', 'unclear');
    assert.equal(f.reads.length, 3, 'one re-read per unclear write, none added on top');
    await answerReads(f, [row('1', 'h'), row('2', 'h'), row('9', 'h')]);
    assert.deepEqual(ids(f.first.items), ['1', '2', '9']);
    await settled(f, 'edit', '2', 'ok');
    assert.equal(f.reads.length, 3, 'nothing is owed any more');
    f.dispose();
  });

  for (const answer of ['ok', 'refused']) {
    test(`write contract: a re-read answering while the superseding write is pending is repeated after it is answered '${answer}' (KAN-340)`, async () => {
      const f = await listed([row('1', 'h'), row('2', 'h')]);
      await settled(f, 'edit', '1', 'unclear');
      const editing = await pending(f, 'edit', '2');
      const server = [row('2', 'h'), row('9', 'h')];
      await act(async () => f.reads[1].resolve(server));
      assert.deepEqual(ids(f.first.items), ['1', '2'], 'the superseded re-read is dropped');
      await editing.settle(answer);
      assert.equal(f.reads.length, 3);
      await answerReads(f, server, 2);
      assert.deepEqual(ids(f.first.items), ['2', '9']);
      f.dispose();
    });
  }

  test('write contract: an owed re-read that fails shows refreshError and is not repeated by a later write (KAN-340)', async () => {
    const f = await listed([row('1', 'h'), row('2', 'h')]);
    await settled(f, 'edit', '1', 'unclear');
    await settled(f, 'edit', '2', 'ok');
    assert.equal(f.reads.length, 3);
    await act(async () => f.reads[1].reject(new Error('offline')));
    assert.equal(f.first.refreshError, null, 'a superseded read reports nothing');
    await act(async () => f.reads[2].reject(new Error('offline')));
    assert.equal(f.first.refreshError, loadError);
    assert.equal(f.first.refreshing, false);
    assert.equal(f.first.error, null);
    await settled(f, 'edit', '2', 'ok');
    assert.equal(f.reads.length, 3);
    f.dispose();
  });

  test('write contract: a superseded re-read cannot undo the confirmed write while a re-read is owed (KAN-340)', async () => {
    const f = await listed([row('1', 'h'), row('2', 'h')]);
    await settled(f, 'edit', '1', 'unclear');
    await settled(f, 'edit', '2', 'ok');
    await act(async () => f.reads[1].resolve([row('1', 'h'), row('2', 'h')]));
    assert.equal(edited(f.first.getItem('2')), true);
    f.dispose();
  });

  test('write contract: a full read that lands settles the owed re-read (KAN-340)', async () => {
    const f = await listed([row('1', 'h')]);
    await settled(f, 'edit', '1', 'unclear');
    let full;
    act(() => { full = f.first.fetchItems(); });
    await act(async () => { f.reads[2].resolve([row('1', 'h')]); await full; });
    await settled(f, 'edit', '1', 'ok');
    assert.equal(f.reads.length, 3);
    f.dispose();
  });

  test('write contract: an owed re-read does not carry over to the next household (KAN-340)', async () => {
    const f = await listed([row('1', 'h'), row('2', 'h')]);
    await settled(f, 'edit', '1', 'unclear');
    const editing = await pending(f, 'edit', '2');
    f.change({ id: 'u' }, 'h2');
    assert.equal(f.reads.length, 3, "the new household's own load");
    await editing.settle('ok');
    assert.equal(f.reads.length, 3, 'the old write re-reads nothing');
    await act(async () => f.reads[2].resolve([row('x', 'h2')]));
    await settled(f, 'edit', 'x', 'ok');
    assert.equal(f.reads.length, 3);
    f.dispose();
  });

  // Review of KAN-282: an old write settling while a write of the new household is still pending must not start
  // the old household's re-read, which would discard the new household's first load.
  test('write contract: an owed re-read does not carry over while the new household is writing (KAN-340)', async () => {
    const f = await listed([row('1', 'h'), row('2', 'h')]);
    await settled(f, 'edit', '1', 'unclear');
    const oldWrite = await pending(f, 'edit', '2');
    f.change({ id: 'u' }, 'h2');
    const newWrite = await pending(f, 'add', '3');
    const reads = f.reads.length;
    await oldWrite.settle('ok');
    assert.equal(f.reads.length, reads, 'the old write re-reads nothing');
    assert.equal((await newWrite.settle('ok')).error, undefined);
    await answerReads(f, [row('x', 'h2'), row('3', 'h2')], reads - 1);
    assert.deepEqual(ids(f.first.items), ['3', 'x']);
    assert.equal(f.first.loading, false);
    f.dispose();
  });

  test('write contract: a missing-record failure while a re-read is owed fails as refreshError, not as a full-screen error (KAN-340)', async () => {
    const f = await listed([row('1', 'h'), row('2', 'h'), row('3', 'h')]);
    await settled(f, 'edit', '1', 'unclear');
    await settled(f, 'edit', '2', 'missing');
    assert.equal(f.reads.length, 3);
    assert.equal(f.first.refreshing, true, 'the recovery read keeps the rows');
    await act(async () => f.reads[2].reject(new Error('offline')));
    assert.equal(f.first.refreshError, loadError);
    assert.equal(f.first.error, null);
    assert.deepEqual(ids(f.first.items), ['1', '3']);
    await settled(f, 'edit', '3', 'ok');
    assert.equal(f.first.refreshError, loadError, 'the unclear edit may still be stale on screen');
    f.dispose();
  });
};
