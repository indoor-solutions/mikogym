import { parseAllowList, type AllowList } from "@mikogym/domain";

export type SupabaseSettings = { url: string; publishableKey: string; secretKey: string };

export type Config = {
  databaseUrl: string;
  origin: string;
  allowList: AllowList;
  /** Null until all three SUPABASE_* variables are set; the composition root fails when the Supabase provider needs them. */
  supabase: SupabaseSettings | null;
  onVercel: boolean;
};

type Source = Record<string, string | undefined>;

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]"]);

function required(source: Source, name: string): string {
  const value = source[name]?.trim();
  if (!value) throw new Error(`${name} is required (see .env.example)`);
  return value;
}

/** Fails fast naming the missing variable; refuses an `http` ORIGIN that is not loopback. */
export function parseConfig(source: Source): Config {
  const databaseUrl = required(source, "DATABASE_URL");
  const rawOrigin = required(source, "ORIGIN");
  let url: URL;
  try {
    url = new URL(rawOrigin);
  } catch {
    throw new Error(`ORIGIN is not a parseable URL: ${rawOrigin}`);
  }
  if (url.protocol === "http:" && !LOOPBACK_HOSTS.has(url.hostname)) {
    throw new Error(`ORIGIN must be https unless it is loopback (got ${rawOrigin})`);
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error(`ORIGIN must be http(s) (got ${rawOrigin})`);
  }
  const supabaseUrl = source.SUPABASE_URL?.trim();
  const publishableKey = source.SUPABASE_PUBLISHABLE_KEY?.trim();
  const secretKey = source.SUPABASE_SECRET_KEY?.trim();
  return {
    databaseUrl,
    origin: url.origin,
    allowList: parseAllowList(source.ALLOWED_EMAILS),
    supabase:
      supabaseUrl && publishableKey && secretKey
        ? { url: supabaseUrl, publishableKey, secretKey }
        : null,
    onVercel: Boolean(source.VERCEL),
  };
}

let cached: Config | undefined;

export const config = {
  get(): Config {
    cached ??= parseConfig(process.env);
    return cached;
  },
};
