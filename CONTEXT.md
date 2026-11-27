# mikogym

Non-commercial, family-only (max 4 people) web fork of openGym, the AGPL-3.0 gym tracker, part of the owner's "Miko" app suite (sibling: mikotareas). Spanish by default, self-hosted on the house stack.

## Language

### People and access

**Profile**:
One family member's account: id, display name, Google subject. Owns exactly one profile state.
_Avoid_: User, account, member

**Allow-list**:
The set of up to four family e-mails (env `ALLOWED_EMAILS`) that may sign in. Anyone else is denied.
_Avoid_: Whitelist, invite list, registered emails

**Google subject**:
The stable Google account identifier (`sub`) that identifies a profile. The e-mail only grants admission, it never identifies.
_Avoid_: Email id, login

**Session**:
App-owned opaque token (32 random bytes, only its SHA-256 hash stored) carried in the `gymsid` cookie and revalidated on every request.
_Avoid_: Login, JWT, token

**Reauth**:
A fresh Google sign-in (`prompt=select_account`, same subject) within 5 minutes, required before deleting an account.
_Avoid_: Step-up, confirm login

### Data and sync

**Profile state**:
The single JSON document holding a profile's whole training data (workouts, routines, settings), stored as one row.
_Avoid_: Backup, save file, data blob

**Revision (rev)**:
Server-owned write counter of a profile state; the client sends it back as `baseRev` so a stale write is refused.
_Avoid_: Version, etag

**Conflict**:
A write whose `baseRev` or `baseWid` is not the stored one: answered 409 with the current state, nothing written.
_Avoid_: Merge error, collision

### Upstream

**openGym SPA**:
The vendored upstream frontend, built client-only and served unchanged except for the numbered patches.
_Avoid_: The app, the frontend (ambiguous with apps/web)

**Upstream**:
The openGym project at pinned commit `e4a68a94`. Updates are manual re-vendoring.
_Avoid_: Origin, parent repo

**Patch**:
A numbered, documented deviation of the vendored tree from upstream (`vendor/PATCHES.md`).
_Avoid_: Hack, customization

**Exercise media**:
The 13,108 Gym visual stills and clips (at most 180 px), kept unmodified under their own non-commercial terms.
_Avoid_: Assets, images
