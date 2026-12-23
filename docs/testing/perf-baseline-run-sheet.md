# Device performance baseline: run sheet (KAN-111, PERF-01)

KAN-332 (PERF-02) prepares this run sheet. KAN-111 (PERF-01: Measure a performance baseline on a real device) runs it on the owner's phone. The dated record with the raw numbers lives in the private documentation repository; this page is the method.

**Exclusions, from KAN-111:**
- no optimization;
- no thresholds or grades before measuring.

Each metric reports its raw values, the median and the range.

## What these numbers can and cannot show

- **Build.** The release-mode test APK `com.pantryflow.test`, from `npm run e2e:build`:
  - `:app:assembleRelease`, release JS bundle with Hermes, debug-signed;
  - the in-app Delete account entry is visible, as in every e2e build.

  It is not the Play build. Record its commit and SHA-256.
- **Backend.** The local Supabase stack on the PC, reached through `scripts/e2e-proxy.cjs` (127.0.0.1:54329) and `adb reverse` over USB or Wi-Fi debugging. **Local-stack numbers do not show hosted network times.** Request counts, pages and bytes carry over to hosted; durations do not. Record the transport.
- **No before-baseline.** The T11 changes (UX-01B, UX-02 and the others) shipped before any device measurement existed. This run is the baseline, and the record makes no before/after claim.
- **Row render counts (static review target 4)** would need a profiler or instrumentation, which is an app change. They are not measured.

## Fixtures

`scripts/perf-fixtures.ts` seeds the two reserved local accounts:
- Alice gets the set.
- Bob gets 20 in-stock pantry items, for the account switch.

The script refuses any non-local stack and any running e2e run. Each seed first re-creates both accounts, so sets do not add up.

| Set | Alice pantry (in stock / low / out) | Alice shopping (open + completed) | Used for |
| --- | --- | --- | --- |
| `p20` | 0 / 10 / 10 | 0 + 20 | small household; bulk restock of 20, bulk reopen of 20, then mark In Stock for 20 |
| `p150-s199` | 50 / 50 / 50 | 199 + 0 | large household; shopping list in one 200-row page |
| `p150-s201` | 50 / 50 / 50 | 201 + 0 | shopping list over two pages |
| `p150-h1000` | 50 / 50 / 50 | 0 + 1,000 | completed-history growth; shopping typing (static review target 1) |

- **Rows:** shopping rows are free (no pantry link) and match no pantry name.
- **Names:** `Pantry 001`, `Shop 0001` and `Bought 0001`.
- **Categories:** they cycle through ten categories.
- **Notes:** none.

Commands, from `pantry-flow/`:
```
npx tsx scripts/perf-fixtures.ts seed:<set>
npm run e2e:cleanup
```
The first seeds a set. The second removes both reserved accounts and all their rows.

## Owner steps

1. **Before the slot:**
   - Phone on the charger.
   - Developer options:
     - "Stay awake" on;
     - "Don't keep activities" off;
     - USB debugging, or Wireless debugging (send the `IP:port`).
2. **Phone state:**
   - Close floating bubbles and overlays.
   - Screen unlocked.
   - Battery saver off.
   - Record the battery level.
3. **Install:** watch it and confirm the prompt. If AVG warns, dismiss the warning; do not uninstall.
4. **Hands off:** leave the phone untouched until the agent says the run is over.
5. **After:**
   - "Stay awake" back off;
   - say whether the test APK should stay installed.

## Agent steps

**Setup:**
- With the local stack running, run `PANTRY_TEST_TARGET=device npm run e2e:prepare`. The variable is read here, not by the build: it writes `EXPO_PUBLIC_SUPABASE_URL` into `.verification/e2e-env.json` as `http://127.0.0.1:54329` (device) instead of `http://10.0.2.2:54329` (emulator). Check that the file names 127.0.0.1 before building, because `adb reverse` does not serve 10.0.2.2.
- Free RAM before the Gradle build: close the emulator, and stop Docker once `e2e:prepare` has written the file.
- Build with `PANTRY_TEST_ARCHITECTURES=arm64-v8a npm run e2e:build` (without it the build makes an x86_64 APK). Then start the stack again.
- Record the APK SHA-256 and mtime.
- Start the proxy: `PANTRY_PROXY_LOG=<scratch>/requests-<set>.jsonl node scripts/e2e-proxy.cjs`.
  - Its log has one JSON line per forwarded request: start, ms, method, path, status, requestBytes and responseBytes.
  - It keeps only the values of `offset`, `limit`, `select` and `grant_type`, and logs no headers or bodies.
  - Bytes are counted as they cross the proxy, so a compressed answer counts at its compressed size.
  - Pantry and shopping reads answered by an injected read fault (switched on through `/__test/fail-*`) are not logged; this run injects none.
- Run `adb -s <serial> reverse tcp:54329 tcp:54329`.
- Record the phone-to-PC clock offset: `adb shell date +%s%N` against the PC time.
- Record:
  - the device model and Android version (`getprop ro.product.model`, `ro.build.version.release`);
  - the font scale (`settings get system font_scale`), the value M11 restores;
  - the transport;
  - Wi-Fi or USB;
  - the battery level.

**Per set:**
1. Seed it.
2. Sign in as Alice once, through `adb shell input text`. The fixture password has a `!`, so type it in an escaped form, or tap the characters.
3. Switch the proxy log file to the set's name.

**Data hygiene:**
- Screenshots and recordings show only fixture data.
- Check them for notifications and black any out before keeping them.
- Never record a full email address: write "alice" or "bob".

## Measurements

Run counts follow KAN-111's call for repeated comparable runs.

| ID | Metric | Sets | Method | Runs |
| --- | --- | --- | --- | --- |
| M1 | Cold start (Alice signed in, so it includes restoring the stored session) | p20, p150-s201 | `am force-stop com.pantryflow.test`, then `am start -W -n <activity>`, with the activity from `cmd package resolve-activity --brief com.pantryflow.test`; record TotalTime and WaitTime | 5 each |
| M2 | Time to usable pantry screen: session restored, household read, rows shown and tappable | p20, p150-s201 | `screenrecord` started before the intent; frame-step from the intent to the first frame with rows and no spinner. Then tap a row at once and note when Edit opens. The proxy log gives the auth, household and pantry request times | 5 each |
| M3 | Inventory load and refresh: requests, pages, bytes, duration | all four | proxy log for the cold load and for one pull-to-refresh, on Pantry and on Shopping | 3 each |
| M4 | Search responsiveness (UX-02) | p150-s201 | `dumpsys gfxinfo com.pantryflow.test reset`, type `Pantry 1` with `input text`, clear it, then `dumpsys gfxinfo` (frame count, janky frames, the 50th, 90th and 99th percentiles); screen recording for the time until the list settles | 3 |
| M5 | Direct status change (UX-01B) | p150-s201 | change one row's status from the list; proxy: the PATCH's start and duration; recording: tap to the new status shown | 5 |
| M6 | Shopping typing (static review target 1) | p150-h1000, then p20 for comparison | open Shopping; gfxinfo reset; type 20 characters into the add field with `input text`; gfxinfo; do not save | 3 each |
| M7 | Shopping scroll | p150-s201, p150-h1000 | gfxinfo reset; 5 swipes down and 5 swipes up with `input swipe`; gfxinfo | 3 each |
| M8 | Shopping completion and bulk writes (static review target 3) | p20 | one item checked as a single write; then the 20-item restock ("add all"), the 20-item completion, mark In Stock for 20, and reopen 20 ("Put all back on the list"); proxy: the write sequence and the time from the first request to the last answer; recording: visible progress. Re-seed `p20` between repetitions | 3 |
| M9 | Network requests per common workflow | p20 and p150-s201 | from the proxy log: sign-in, open Pantry, open Shopping, change status, complete an item, bulk restock | 1, then checked once more |
| M10 | Memory over navigation, refresh, account switch and background/foreground | p150-h1000 | `dumpsys meminfo com.pantryflow.test` (TOTAL PSS, Native Heap, Java Heap, Graphics) at start, then after each of 5 cycles (Pantry, Shopping, Settings, refresh, Home and back); then sign out, sign in as Bob, then Alice again, with readings | 1 series |
| M11 | Large-font layout | p150-s201 | font scale 1.45 through `settings put system font_scale`; screenshots of Pantry, Shopping and Add Item; afterwards restore the value recorded at setup and read it back | 1 |

For each measurement, record the time, the set, the run number, the raw value, and any deviation (a dropped transport, a stray touch, a system dialog).

## Results table (filled in the dated record)

| ID | Set | Runs | Raw values | Median | Range | Requests / pages / bytes | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- |
| M1 | | | | | | | |

## After the run

- Stop the proxy.
- Run `adb reverse --remove tcp:54329`.
- Run `npm run e2e:cleanup`, then read back that the reserved households are gone.
- Restore and read back the font scale.
- Keep the proxy logs, recordings and screenshots as ignored local evidence under `.verification/kan111/`. The dated record quotes the numbers.
- Findings in the record carry likelihood, impact and an "accept as residual" option. A real problem gets a scoped follow-up proposal, not a fix.
