# Licensing: AGPL-3.0 kept, public repository, Gym visual media under its own terms

Status: accepted (2026-11-26)

The fork stays under AGPL-3.0 with upstream copyright notices and `LICENSE` intact. The repository is public on GitHub and the app links to its source in Settings (patch P4, ADR 0002), which satisfies the network-use obligation for a fork people use over the web. The exercise media is not AGPL: it keeps the Gym visual notice and the non-commercial restriction (`NOTICE.md:47-64`), which fits a family-only, non-commercial instance (max 4 users, no monetization). New mikogym code (backend, domain, brand) is also AGPL-3.0, except the brand files in `brand/`, which are all rights reserved (owner decision, 2026-11-26): the mikogym name, mascot and logo are the family's mark and are not licensed for reuse.

## Considered Options

- Private repository: rejected. AGPL section 13 expects source to be offered to users, and a public repo is the cheapest way.
