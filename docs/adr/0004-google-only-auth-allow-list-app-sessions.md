# Auth: Google through Supabase Auth, allow-list, app-owned opaque sessions

Status: accepted (2026-11-26). Refines ADR 0003.

Supabase Auth is used only for the Google PKCE exchange (mikotareas ADR 0011 pattern). The verified identity is read from the `google` identity (`identity_data`, never `user_metadata`); the identity key is the Google subject, not the e-mail, matching upstream `(iss, sub)` (api/oidc/accounts.js:34). Access requires the verified e-mail to be in `ALLOWED_EMAILS` (four family addresses, env var). A denied identity gets no session and its auth user is deleted. The app mints its own session: 32 random bytes, only the SHA-256 hash stored in `app_sessions`, revalidated on every request (profile exists, not expired, not revoked). It is exposed to the unchanged SPA through its existing OIDC contract: `GET /api/oidc/start`, `GET /api/oidc/callback`, `/api/me`, `/api/config` (`oidc: {label:'Google', only:true}`), cookie `__Host-gymsid` (`gymsid` on http dev), flow cookie `gymoidc`. No passkeys, passwords, guest mode, invite codes or device pairing. Details: `docs/research/opengym-api-contract.md` sections 2 to 4.

## Considered Options

- Supabase session cookies as the app session: rejected (one place must enforce lifetime, revocation and the 5-minute reauth stamp the SPA needs for account deletion).
- Keep upstream HMAC-signed sessions: rejected; "sign out everywhere" there is a per-user counter (server.js:2773-2776), and an opaque hashed row gives real revocation.
- E-mail as identity: rejected; an address can change or be recycled.

## Consequences

- Allow-list denial maps to the SPA's `group` error code, the closest wording the SPA has (frontend/src/lib/oidc.js:40).
- Changing the family is an env change plus deploy.

## Amendment 2026-11-26 (SRS 0.2)

- Reauth uses `prompt=select_account` (Google offers no stronger prompt); this is weaker than upstream `max_age`/`auth_time`. Sessions store only a SHA-256 hash and the admitted e-mail, re-checked on every request.

## Amendment 2026-11-27 (T1.5 spike)

- The app `state` travels in `redirect_to` (`<ORIGIN>/api/oidc/callback?state=<state>`), next to the mandatory flow cookie. Local GoTrue accepts the query form and keeps it on the return redirect; the `callback**` glob match against a real Google round trip is confirmed in the production smoke. A callback that arrives without `state` answers `oidc-error=state`.
- The PKCE verifier travels in an HttpOnly cookie (`__Host-gympkce`, `gympkce` on http loopback), not in the URL.
