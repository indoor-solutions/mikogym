# Vercel Hobby and hosted Supabase free, same region

Status: accepted (2026-11-26)

Deployed to Vercel Hobby from the public GitHub repository, with the hosted Supabase free project in the same region. Secrets (`DATABASE_URL`, Supabase keys, Google OAuth client, `ALLOWED_EMAILS`) are Vercel environment variables read at request time. Public domain `https://mikogym.indoorsolutions.cloud`. Production deploy happens only after the walking skeleton (CU-001) passes CI. Cost target: 0 USD (SRS RNF-001). Vercel Hobby is for non-commercial use, which matches the product.

## Consequences

- Free-tier limits shape the design: no cron, no long functions, a request body limit still unverified against upstream's 5 MB cap (SRS PD-01), Supabase free projects pause when idle (family use is frequent enough; confirm at deploy).
