# PantryFlow

The application lives in [`pantry-flow/`](pantry-flow/README.md): an Expo / React
Native / TypeScript client backed directly by Supabase Auth, PostgreSQL, and RLS.
See its README for setup, migrations, architecture, and verification.

- [Documentation index](docs/README.md): maintained guides, current release
  position, specifications and dated evidence. Jira owns task status.
- [Testing guide](docs/testing/README.md): fast checks, disposable Supabase tests,
  and Android Maestro journeys.
- [Release position and evidence](docs/README.md#release-position):
  configured version, built artifact and installed/qualified behavior are recorded
  separately; follow the linked release record and active plan.

The supported application is entirely under `pantry-flow/`. The former root
`frontend/` and `backend/` scaffold was removed from source control.

The intended Supabase project is `pantryflow_emergent`, project reference
`oiqteedkfwmcertgxqga`. Local app credentials belong in the ignored
`pantry-flow/.env`, never in source control.
