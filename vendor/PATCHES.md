# Vendor patches

Every deviation of `vendor/opengym/**` from upstream `e4a68a94` is a numbered row here (ADR 0002).

## Gating rule (D7)

Every patch is gated behind the build flag `VITE_MIKOGYM=1`, so the upstream test suite runs unchanged: zero upstream test edits. An upstream test that a patch would invalidate is listed here and sent to the owner. It is never edited silently (immutable-tests rule).

## Patches

| Id | File | Reason | Upstream ref |
|---|---|---|---|
| V-001 | `frontend/src/store/useStore.stale-sync.test.jsx` | Test-only fix, approved by the owner on 2026-11-27 (exception to the zero-upstream-test-edits rule). The test "a revision check for A answered under B starts no pull and confirms nothing" compared two `Date.now()` reads that can fall in the same millisecond (`expected 1795789114473 not to be 1795789114473`), so it failed at random, also on a clean upstream clone. The patch keeps `Date.now()` strictly after the captured `synced` while B signs in; assertions unchanged. Not gated by `VITE_MIKOGYM` (test file, no runtime effect). | `e4a68a94`, line 207-210 |

## Added files

| File | Reason |
|---|---|
