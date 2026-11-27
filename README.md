# mikogym

Family-only web fork of [openGym](https://github.com/DuarteSantos8/openGym) (AGPL-3.0), pinned at upstream `e4a68a94`, served by a Next 16 backend on Vercel Hobby with Supabase Postgres.

- Spec: `docs/srs/SRS.md`; decisions: `docs/adr/`; plan: `docs/plans/mikogym-v1-plan.md`.
- Vendored SPA and patch list: `vendor/` (`vendor/UPSTREAM.md`, `vendor/PATCHES.md`).

## Commands

| Command                                                      | Purpose                                       |
| ------------------------------------------------------------ | --------------------------------------------- |
| `pnpm install`                                               | Install workspace dependencies                |
| `pnpm db:start` / `pnpm db:reset`                            | Local Supabase (Postgres, Auth, Storage)      |
| `pnpm build:spa`                                             | Build the vendored SPA into `apps/web/public` |
| `pnpm typecheck` / `pnpm lint`                               | Static gates                                  |
| `pnpm test:unit` / `pnpm test:integration` / `pnpm test:e2e` | Test pyramid                                  |
| `pnpm test:spa`                                              | Upstream SPA suite (own CI job)               |

## Licence

Code: AGPL-3.0 (`LICENSE`, `NOTICE.md`). `brand/` is all rights reserved (see `brand/LICENSE.md`). Exercise media keeps the Gym visual terms in `NOTICE.md`.
