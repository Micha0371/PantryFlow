# MR-08 — Engineering feasibility assessment

Assessment date: **2026-12-07**, Europe/Berlin. Inspected branch: `docs/market-research-consolidation`; revision: `0feb0f950b970e58fafcfc8f6ec6fd4867ecbf43`. Originally delivered as a read-only assessment; persisted at the owner's subsequent request. No production implementation, migration, hosted operation, roadmap amendment or advanced-feature authorization accompanies this report.

## Conclusion and evidence limits

Low-maintenance shopping intelligence is technically achievable within the current stack without comprehensive inventory tracking or an external LLM. It is an **F2 moderate extension**, chiefly because reliable product memory and purchase history are missing. Source inspection does not establish recommendation usefulness, retention, scale or production operating cost. No platform rewrite or generalized learning infrastructure is justified now.

The owner states that there are no product users and beta preparation is under construction. No customer history or completed behavioural study is assumed. The assessment inspected source, schema, tests and documentation; it did not run tests, inspect current CI results, access hosted configuration, qualify an installed build or determine regulatory compliance. Existing documentation is dated evidence, not proof of current deployment.

## 1. Technical baseline

| Area | Inspected implementation and evidence |
| --- | --- |
| Application | Expo/React Native/TypeScript with Expo Router. Root-mounted authentication, household, pantry and shopping providers share state. [Root layout](../../pantry-flow/app/_layout.tsx). |
| Dependencies | Lockfile versions: Expo 58.0.23, React 19.3.0, React Native 0.88.1, Expo Router 58.0.30, TypeScript 6.0.3, Supabase JS 2.119.0, AsyncStorage 2.2.0, Sentry React Native 8.28.1. These are locked versions, not a fresh installed-runtime verification. [Lockfile](../../pantry-flow/package-lock.json). |
| Backend | Direct Supabase Auth/PostgreSQL access through Supabase JS. Account-deletion Edge code is a local candidate, not a general application API server. The former root scaffold is outside the supported application. [Root README](../../README.md), [client](../../pantry-flow/lib/supabase.ts), [Edge entry](../../pantry-flow/supabase/functions/delete-account/index.ts). |
| Authentication | Email/password, PKCE, persistent sessions, token-refresh lifecycle management, recovery and protected routes. Session persistence uses AsyncStorage. [Client](../../pantry-flow/lib/supabase.ts), [auth provider](../../pantry-flow/lib/auth.tsx). |
| Household | Signup creates an owner household and membership. `UNIQUE(user_id)` allows one membership per user. Multiple members per household are structurally possible; invitations and membership management are not a delivered workflow. [00001](../../pantry-flow/supabase/migrations/00001_first_slice.sql), [lookup](../../pantry-flow/hooks/useHousehold.ts). |
| Authorization | Membership-based RLS, restricted column grants, and a composite shopping-to-pantry foreign key enforce scoped access/integrity. Client filters are supplementary. [00004](../../pantry-flow/supabase/migrations/00004_shopping_items.sql), [00008](../../pantry-flow/supabase/migrations/00008_original_table_grants.sql). |
| Shopping | One household-scoped collection, split into open/completed entries. Name, optional pantry link, category/note, checked state and timestamps; no named-list or retailer identifier. [Model/operations](../../pantry-flow/lib/shopping-data.ts). |
| Inventory | UUID, household, name, In Stock/Low/Out, category, location, attribution and timestamps. No structured quantity, expiry, observation provenance or prediction fields. [Model](../../pantry-flow/lib/pantry-data.ts). |
| Persistence/sync | Pantry/shopping rows live in React memory and are fetched online. Pull/focus/foreground refresh; recent successful reads throttle focus/foreground for 30 seconds. No durable offline shopping synchronization or realtime subscriptions. [Shared reads](../../pantry-flow/hooks/household-list.ts), [architecture](../../pantry-flow/README.md). |
| Migrations | Ordered 00001–00008. 00006 demonstrates nullable additive fields and older-server parsing compatibility. 00007/00008 remain documented local candidates requiring separate hosted qualification. [Migration guide](../../pantry-flow/README.md), [00006](../../pantry-flow/supabase/migrations/00006_categories_shopping_details.sql), [operator guide](../release-readiness/2026-12-06-in-app-deletion-operator-guide.md). |

## 2. Capability feasibility matrix

**F0:** supported; **F1:** minor incremental extension; **F2:** moderate domain/architectural extension; **F3:** substantial architectural change; **F4:** external dependency/cost uncertainty; **FX:** insufficient evidence. These classify incremental scope, not delivery estimates. A compound capability can have an F0 foundation and an F2 extension.

| Capability | Class | Finding and dependency |
| --- | --- | --- |
| Shopping without pantry | F0 | Nullable pantry links; ordinary-client independence test. [Test](../../pantry-flow/tests/integration/pantry-shopping.integration.ts). |
| Retain out-of-stock products | F0 | `out` retains the pantry UUID; it is not deletion. [00001](../../pantry-flow/supabase/migrations/00001_first_slice.sql). |
| Identity of an existing pantry row | F0 | UUID survives rename/status changes while the row exists. Not a shopping-independent product catalogue. [Pantry model](../../pantry-flow/lib/pantry-data.ts). |
| Stable product identity independent of pantry/list entries | F2 | Shopping-only products have entry identity; product continuity across reuse/deletion needs a household product reference. [Shopping schema](../../pantry-flow/supabase/migrations/00004_shopping_items.sql). |
| Basic duplicates/manual rename | F0 | Normalized household names, unique indexes and rename operations. Not semantic aliases/brand/pack matching. [00003](../../pantry-flow/supabase/migrations/00003_strict_duplicate_prevention.sql), [shopping operations](../../pantry-flow/lib/shopping-data.ts). |
| Aliases, merges and product preferences | F2 | Need correction/merge rules and household/personal ownership beyond current models. [Models](../../pantry-flow/lib/shopping-data.ts). |
| Current check-off/reopen | F0 | Current checked state is server-timed; reopening clears completion time. [Trigger](../../pantry-flow/supabase/migrations/00004_shopping_items.sql). |
| Durable repeated-purchase history | F2 | Occurrences must survive reuse, clearing and correction. Completed rows do not. [Provider](../../pantry-flow/hooks/useShoppingItems.tsx). |
| Purchase quantity/time/context | F2 | No structured quantities or occurrences. Completion time is a state transition, not necessarily acquisition time. [Fields](../../pantry-flow/lib/shopping-data.ts). |
| Limited cart-removal Undo | F0 | UI snapshot recreates an equivalent shopping entry with a new UUID. [Undo](<../../pantry-flow/app/(tabs)/index.tsx>), [test](../../pantry-flow/tests/integration/cart.integration.ts). |
| Durable purchase correction/undo | F2 | Needs reversal/correction semantics and recomputation of learning; current Undo is not an historical correction system. [Current Undo test](../../pantry-flow/tests/integration/cart.integration.ts). |
| Explicit current stock state | F0 | Manual status writes and explicit purchase-to-stock reconciliation; no observation history. [Status writes](../../pantry-flow/lib/pantry-data.ts), [planner](../../pantry-flow/lib/pantry-shopping.ts). |
| Unknown/stale stock with provenance | F2 | No observation timestamp/source or unknown state. `updated_at` changes on every pantry update. [00002](../../pantry-flow/supabase/migrations/00002_review_hardening.sql). |
| Separate estimated needs | F2 | Can coexist with unchanged stock enum. Current validation rejects unsupported stock values. [Validation](../../pantry-flow/lib/pantry-data.ts). |
| Optional quantity/expiry | F2 | Structured optional fields/records, units, validation and UI needed; not a prerequisite for shopping. [Current model](../../pantry-flow/lib/pantry-data.ts). |
| Household learned routines/preferences | F2 | Reuse household scope; design feedback, visibility, retention and membership lifecycle. [Membership](../../pantry-flow/supabase/migrations/00001_first_slice.sql). |
| Invite/remove/transfer ownership | F2 | Membership tables are a foundation; sole-owner deletion eligibility is intentionally narrower. [Eligibility](../../pantry-flow/supabase/migrations/00007_account_deletion.sql). |
| Multiple named lists/optional retailer | F2 | Add list identity and revisit household-wide open-name uniqueness. [Index](../../pantry-flow/supabase/migrations/00004_shopping_items.sql). |
| Product retailer preferences/store order | F2 | Depend on product/list/store identity, explicit overrides and suitable activity records; no current ordering-history model found. [Current fields](../../pantry-flow/lib/shopping-data.ts). |
| Deterministic recommendations | F2 | Pure planners are a suitable pattern; recurrence requires new history/feedback contracts. [Planner](../../pantry-flow/lib/pantry-shopping.ts). |
| Optional prices/partial totals | F2 | No structured amount/currency/quantity model. [Shopping fields](../../pantry-flow/lib/shopping-data.ts). |
| History/preferences export | F2 | No corresponding app export workflow found; future records need scoped export and lifecycle handling. [Current architecture](../../pantry-flow/README.md). |
| Durable offline edits/cross-device reconciliation | F3 | Durable local data, operation identity/outbox, replay, conflicts and revoked-membership handling exceed current reread logic. [Online boundary](../../pantry-flow/README.md). |
| External OCR/catalogue/live-price feed | F4 | Optional services with unresolved rights, coverage, privacy and costs; not needed for deterministic first approach. No such acquisition pipeline established in current models/dependencies. [Manifest](../../pantry-flow/package.json). |
| Actual usefulness/scale/production cost | FX | No product-user history, recommendation experiment or workload measurements. No defensible numerical estimate. |

F1 may fit individual optional metadata/UI changes after a narrow contract is approved; it would misstate the scope of the compound capabilities above. No F4 dependency is required to begin useful deterministic discovery.

## 3. Domain-model gaps

List state is not purchasing evidence. Adding, checking, reopening and deleting are different operations, but there is no separate confirmed-purchase occurrence. `created_at` means entry creation; `completed_at` means current completion. Reopening clears it, completing again replaces it, and clearing completed entries deletes rows. Rename/recreation further complicates product continuity. These are valid existing Free workflows, not defects to remove for learning. [Operations and tests](../../pantry-flow/tests/integration/shopping-data.integration.ts), [completion constraints](../../pantry-flow/supabase/tests/database/shopping.test.sql).

A future minimal design should distinguish: household product reference; current shopping intention; confirmed purchase occurrence; explicit stock observation; revisable suggestion; and user feedback/correction. These are conceptual boundaries, not instructions to create six tables or adopt event sourcing. History needs to survive ordinary list cleanup under a defined, erasable retention policy.

Keep In Stock/Low/Out intact. Unknown can mean no sufficiently current observation; possibly due to buy can be a separate suggestion. Predictions must not silently overwrite explicit stock. A general row-edit timestamp must not become an observation timestamp. Initial pantry creation also defaults to In Stock, so a status alone cannot prove its observation provenance. [Creation](../../pantry-flow/hooks/usePantryItems.tsx), [timestamp trigger](../../pantry-flow/supabase/migrations/00002_review_hardening.sql).

Household product preferences and personal preferences need different visibility/lifecycle rules. A person's diet or rejection must not automatically become shared household knowledge. Current profile name/language and household item scoping do not resolve this. [Profile/household schema](../../pantry-flow/supabase/migrations/00001_first_slice.sql).

## 4. Deterministic intelligence and placement

After defining confirmed purchase, a deterministic evaluator could group occurrences by household product; suppress recent purchases/already-listed items; recognize sufficiently repeated intervals; offer an explainable possibly-due suggestion; optionally use current explicit stock; apply acceptance/rejection/snooze; and abstain for sparse or contradictory evidence. This is technically plausible, not validated usefulness. Existing deterministic planning is the pattern, not an already implemented recurrence model. [Planner](../../pantry-flow/lib/pantry-shopping.ts).

| Condition | Required research/design behaviour |
| --- | --- |
| Cold start | Ordinary shopping and explicit reuse remain useful; invent no personalized prediction. |
| Irregular purchase | Abstain/lower confidence rather than manufacture cadence. |
| Bulk purchase | Use explicit quantity/context where available; one check-off is not one standard pack. |
| Promotion | A short interval may be exceptional, not a new routine. |
| Stale/incomplete stock | Expose uncertainty; old In Stock is not proof of availability. |
| Rejection | Distinguish not now, already have it and never suggest. |
| Correction | Reverse learning effects; list cleanup must not become negative preference feedback. |

| Placement | Feasibility/tradeoff; no selection yet |
| --- | --- |
| On device | TypeScript rules fit the client; minimize additional processing. Sufficient history must be available; durable offline availability is separate. |
| Backend | Consistent shared history/rule versions; needs authorized operations, controls and cost assessment. |
| Hybrid | Shared authoritative records with deterministic client evaluation could fit current split; freshness/version rules needed. |

No external LLM is necessary. Local computation does not remove existing database/auth/crash-provider obligations. No architecture placement should be selected before the smallest useful workflow is validated.

## 5. Security/privacy risk register

| ID | Risk | Release relevance and evidence |
| --- | --- | --- |
| MR08-R01 | Hosted permissions differ from committed schema | Current qualification: source controls do not establish deployment. [Testing boundary](../../pantry-flow/README.md). |
| MR08-R02 | Session persistence threat model | Current decision: AsyncStorage is configured; no application-level encrypted session store established here. Existing KAN-117 follow-up remains. [Client](../../pantry-flow/lib/supabase.ts), [follow-ups](../testing/production-follow-ups.md). |
| MR08-R03 | New history/preferences cross tenants | Before intelligence: new tables/links need grants, RLS and negative controls; current policies do not automatically extend. [Grant boundary](../../pantry-flow/supabase/migrations/00008_original_table_grants.sql). |
| MR08-R04 | Revoked member retains cached knowledge | Before sharing lifecycle: household lookup is identity/retry based, not a live membership subscription. Invalidate cached learning and future durable data. [Lookup](../../pantry-flow/hooks/useHousehold.ts). |
| MR08-R05 | Owner deletion removes shared data | Before sharing: ownership cascades; local self-service eligibility rejects extra members. Transfer/leave/delete rules needed. [00001](../../pantry-flow/supabase/migrations/00001_first_slice.sql), [00007](../../pantry-flow/supabase/migrations/00007_account_deletion.sql). |
| MR08-R06 | History infers sensitive habits | Before collection: minimize detail, decide shared/personal visibility, retention, learning reset and deletion. This is a risk hypothesis, not a legal determination. |
| MR08-R07 | Telemetry exposes product/financial context | Current controls plus future review: tracing/replay/screenshots excluded, events scrubbed; new fields/native payloads still require verification. [Configuration](../../pantry-flow/lib/crash-reporting.ts), [scrubber](../../pantry-flow/lib/crash-scrub.ts). |
| MR08-R08 | Deletion/export/restore omits derived learning | Before persistence: define removal of source records and resulting derived preferences. Provider logs/support/backup classes remain distinct. [Retention boundaries](../release-readiness/2026-11-26-deletion-retention-boundaries.md). |
| MR08-R09 | Optional external processing expands exposure/cost | If later selected: separate vendor/data-flow/cost/privacy-policy/store-disclosure review. Not needed for initial deterministic approach. |

Self-service deletion has existing activation gates and is not documented as deployed/activated. This assessment grants no waiver. [Operator guide](../release-readiness/2026-12-06-in-app-deletion-operator-guide.md).

## 6. Data, migration and financial implications

Use additive staged migration and preserve historical migrations. 00006 demonstrates nullable additions and compatibility; it is an example, not authorization for new schema. [00006](../../pantry-flow/supabase/migrations/00006_categories_shopping_details.sql).

- Do not backfill missing purchases, quantities, prices or feedback from assumptions.
- Legacy completed rows are not automatically trustworthy purchase events; any import needs explicit provenance.
- Preserve original timestamp meanings; ambiguous product matches require correction, not silent merge.
- Optional data must not prevent existing clients from shopping.
- Named lists require a deliberate revision of current household-wide uniqueness.
- Test populated upgrade, disabling/rollback compatibility, deletion and retained data; empty resets are insufficient. No product users does not authorize destroying retained test fixtures.

Financial observations would need amount, currency, occurrence/source time and optional quantity/unit. Historical prices and current estimates remain separate. Define decimal/scaled-integer precision and rounding; do not assume two decimal places for every currency. Tax-inclusive/exclusive meaning, discounts, deposits and regional context need explicit treatment. No current price fields establish these semantics. [Current model](../../pantry-flow/lib/shopping-data.ts).

Partial coverage is feasible: show known subtotal and coverage; unknown prices stay unknown. Historical recall need not claim a current retailer quote. Comprehensive price maintenance must not be a prerequisite. Financial research does not amend the historical PRD price-tracking exclusion or authorize a feature.

## 7. Reliability, coverage and missing tests

| Concern | Existing implementation/tests | Missing future coverage |
| --- | --- | --- |
| Duplicates | Database indexes; independent HTTP concurrent-write tests. [Behaviour tests](../../pantry-flow/tests/integration/behavior.integration.ts). | Stable operation identity and duplicate-safe purchase capture; name uniqueness is not event idempotency. |
| Concurrent edits | Status-only compare-and-set rereads/retries. [Status module](../../pantry-flow/lib/pantry-data.ts), [integration](../../pantry-flow/tests/integration/pantry-status.integration.ts). | Full-item edit has no observation revision comparison; conflicting observations/corrections need explicit rules. [Full edit](../../pantry-flow/hooks/usePantryItems.tsx). |
| Lost response | Unconfirmed outcome and reread. [Outcome model](../../pantry-flow/lib/write-outcome.ts), [shopping-state tests](../../pantry-flow/tests/shopping-state.test.cjs). | Atomic purchase evidence without duplicate occurrences after retry. |
| Stale local response | Scope/generation guards, shared household provider. [Shared reads](../../pantry-flow/hooks/household-list.ts), [scope tests](../../pantry-flow/tests/household-scope.test.cjs). | Membership revocation and durable-cache lifecycle. |
| Offline | No durable shopping outbox guarantee. [Architecture](../../pantry-flow/README.md). | Crash/restart replay, conflicts, revoked membership and uncertain ordering. |
| Undo | Limited new-entry recreation, including races. [Cart integration](../../pantry-flow/tests/integration/cart.integration.ts). | Durable reversal and learning recomputation. |
| Time/order | Server timestamps/display ordering; microsecond-aware comparisons. [Planner](../../pantry-flow/lib/pantry-shopping.ts). | Occurred/received times, ties, late correction, skew, local-day/DST/travel; timestamp/UUID display order is not a causal log. |
| Isolation/grants | Foreign-state preservation and effective-grant tests. [SQL isolation](../../pantry-flow/supabase/tests/database/write_isolation.test.sql), [HTTP isolation](../../pantry-flow/tests/integration/write-isolation.integration.ts), [grants](../../pantry-flow/supabase/tests/database/original_grants.test.sql). | Same negative controls for history/preferences/suggestions/export. |

Future deterministic tests should use a fixed clock/synthetic histories: empty data, irregular intervals, bulk/promotions, stale stock, acceptance/rejection, corrections, deleted evidence and repeatable recomputation. Privacy tests must exclude products/finances from telemetry.

CI definitions include fast/isolated/database integration, deletion-fence and RLS mutation checks, Android relevance, release-manifest inspection and Android Maestro. Definitions were inspected; current results were not verified and no tests were run for this read-only assessment. [Workflow](../../.github/workflows/pantryflow-tests.yml), [scripts](../../pantry-flow/package.json), [testing guide](../testing/README.md).

## 8. Dependencies, effort and architecture preservation

No calendar ranges are defensible before purchase semantics, sharing scope, offline guarantees, retention and acceptance criteria are decided. Relative F classes must not be read as estimates. Dependency sequence: **purchase meaning/product identity → trustworthy history/corrections → deterministic suggestions → optional shared learning/retailer/financial extensions**.

| Timing | Recommendation |
| --- | --- |
| Necessary for current release | Complete existing artifact, hosted, lifecycle, security and device qualification for the intended release scope. Do not add intelligence prerequisites. |
| Preserve now | Shopping independence; UUID/household boundaries; database integrity/grants; pure planning versus effects; unconfirmed-write handling; optional compatible fields; explicit fact/estimate separation. |
| Only after validation | Minimal product memory/history, correction/retention, suggestions, shared learning, retailer or financial extensions that solve selected problems. |
| Avoid speculative work | Backend/state rewrite, generic event sourcing/feature store, universal product ontology, mandatory inventory/prices, full offline platform solely for hypothetical recommendations, and premature external AI/catalogue/price feeds. |

## 9. Release implications and owner decisions

No new blocker caused by the intelligence vision is established. Reliable history is a prerequisite for recurrence learning, not a reason to delay a stable basic product. Existing hosted authorization/recovery, populated migration/restore, session-storage and device follow-ups remain separate. [Release follow-ups](../testing/production-follow-ups.md).

The approved public 1.0 scope includes basic sharing. If that is the intended release, its existing delivery/acceptance requirement cannot be silently deferred by this assessment. [Approved scope](../planning/2026-11-19-slice-3-decision-record.md).

Priority decisions: (1) does check-off confirm acquisition? (2) how do products/aliases/variants persist without pantry? (3) what survives cleanup and how are corrections/learning erased? (4) how are observation age, provenance, estimates and overrides explained? (5) what are join/leave/remove/transfer rules before shared learning? (6) what small deterministic concept merits validation before choosing placement? (7) do financial/external services later earn their requirements/cost?

### Inspection inventory and persistence validation

Inspected source groups: root/application READMEs; manifest/lockfile and app configuration; root/tab layout; Supabase/auth/credential gate/timeout modules; household lookup/scope/list; pantry/shopping providers and data modules; pantry-shopping planning; item mutation; profile language; cart Undo source; crash configuration/scrubber; feature flag; migrations 00001–00008; deletion Edge entry/auth/adapter and handler/ledger references. Test evidence includes cited behaviour, shopping, pantry-shopping/status, cart/restock/reconciliation, scope/state, SQL grants/isolation and HTTP isolation tests. Documentation includes testing/coverage/release follow-ups, decisions and deletion operational/retention records. This was not an exhaustive source/security review.

Persistence changes only this report and research navigation alongside BR-01. Relative references and the research structural validator are checked at persistence; no application test, device run, hosted check or current CI pass is claimed. Independent Tier L Sonnet diff review remains outstanding; self-review is not that review.
