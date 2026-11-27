# Vendor patches

Every deviation of `vendor/opengym/**` from upstream `e4a68a94` is a numbered row here (ADR 0002).

## Gating rule (D7)

Every patch is gated behind the build flag `VITE_MIKOGYM=1`, so the upstream test suite runs unchanged: zero upstream test edits. An upstream test that a patch would invalidate is listed here and sent to the owner. It is never edited silently (immutable-tests rule).

## Patches

| Id | File | Reason | Upstream ref |
|---|---|---|---|

## Added files

| File | Reason |
|---|---|
