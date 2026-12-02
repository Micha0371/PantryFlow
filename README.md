# PantryFlow

The application lives in [`pantry-flow/`](pantry-flow/README.md): an Expo / React
Native / TypeScript client backed directly by Supabase Auth, PostgreSQL, and RLS.
See its README for setup, migrations, architecture, and verification.

- `docs/`: product requirements, implementation plans, regression coverage, and
  dated release evidence. Earlier plans describe intended work; use the app
  README and current source for implemented behavior.
- [Testing guide](docs/testing/README.md): fast checks, disposable Supabase tests,
  and Android Maestro journeys.
- [Latest release record](docs/release-readiness/2026-12-01-release-0.1.1-3.md):
  Android beta 0.1.1 (3), including the recorded Google Play rollout and install.

The supported application is entirely under `pantry-flow/`. The former root
`frontend/` and `backend/` scaffold was removed from source control.

The intended Supabase project is `pantryflow_emergent`, project reference
`oiqteedkfwmcertgxqga`. Local app credentials belong in the ignored
`pantry-flow/.env`, never in source control.
