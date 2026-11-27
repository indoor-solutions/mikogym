export type Config = { databaseUrl: string; origin: string };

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
  return { databaseUrl, origin: url.origin };
}

let cached: Config | undefined;

export const config = {
  get(): Config {
    cached ??= parseConfig(process.env);
    return cached;
  },
};
