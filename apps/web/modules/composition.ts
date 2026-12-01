import "server-only";
import { randomBytes } from "node:crypto";
import postgres, { type Sql } from "postgres";
import { makeFakeIdentityProvider } from "./auth/adapters/fake-identity";
import { makePostgresFlowStore } from "./auth/adapters/postgres-flow-store";
import { makePostgresProfileDirectory } from "./auth/adapters/postgres-profile-directory";
import { selectIdentityProvider } from "./auth/adapters/select-identity-provider";
import { createSupabaseGoogleIdentity } from "./auth/adapters/supabase-google-identity";
import { makePostgresAccountRepository } from "./account/adapters/postgres-account-repository";
import { makeDeleteAccountHandler } from "./account/http/delete";
import { makePasskeysHandler } from "./account/http/passkeys";
import { makeMeHandler } from "./auth/http/me";
import { makeOidcCallbackHandler } from "./auth/http/oidc-callback";
import { makeOidcStartHandler } from "./auth/http/oidc-start";
import type { IdentityProvider } from "./auth/ports";
import { makeConfigHandler } from "./config/http/config";
import { makeSupabaseMediaStore } from "./media/adapters/supabase-media-store";
import { makeMediaHandler } from "./media/http/media";
import { makePostgresSessionStore } from "./session/adapters/postgres-session-store";
import { resolveSession } from "./session/application/resolve";
import { makeLogoutAllHandler, makeLogoutHandler } from "./session/http/logout";
import { config } from "./shared/config";
import { makePostgresStateRepository } from "./sync/adapters/postgres-state-repository";
import { makeDataHandlers } from "./sync/http/data";
import { stampPut } from "./sync/stamp";

/**
 * Composition root: the only place that reads the runtime config and builds adapters. Lazy, so a build or a test that
 * never calls a route needs no environment.
 */
const memo = <T>(build: () => T): (() => T) => {
  let value: T | undefined;
  return () => (value ??= build());
};

// `prepare: false` keeps every connection safe behind a transaction pooler (Supavisor, ADR 0003).
export const sql = memo<Sql>(() => postgres(config.get().databaseUrl, { prepare: false, max: 3 }));

export const sessionStore = memo(() => makePostgresSessionStore(sql()));

export const identityProvider = memo<IdentityProvider>(() =>
  selectIdentityProvider(process.env, {
    fake: () => makeFakeIdentityProvider(),
    supabase: () => {
      const settings = config.get().supabase;
      if (!settings) {
        throw new Error(
          "SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY and SUPABASE_SECRET_KEY are required (see .env.example)",
        );
      }
      return createSupabaseGoogleIdentity(settings);
    },
  }),
);

/** The caller's session for this request, or null. */
export function currentSession(request: Request) {
  const { origin, allowList } = config.get();
  return resolveSession(
    { store: sessionStore(), origin, allowList },
    request.headers.get("cookie"),
  );
}

export const oidcStart = memo(() => {
  const { origin, onVercel } = config.get();
  return makeOidcStartHandler({
    identity: identityProvider(),
    flows: makePostgresFlowStore(sql()),
    origin,
    onVercel,
    session: currentSession,
  });
});

export const oidcCallback = memo(() => {
  const { origin, allowList } = config.get();
  return makeOidcCallbackHandler({
    identity: identityProvider(),
    flows: makePostgresFlowStore(sql()),
    profiles: makePostgresProfileDirectory(sql()),
    origin,
    allowList,
    session: currentSession,
  });
});

const profileDirectory = memo(() => makePostgresProfileDirectory(sql()));

export const configHandler = memo(() => makeConfigHandler({ session: currentSession }));

export const meHandler = memo(() =>
  makeMeHandler({ session: currentSession, profiles: profileDirectory() }),
);

export const logoutHandler = memo(() =>
  makeLogoutHandler({ store: sessionStore(), origin: config.get().origin }),
);

export const logoutAllHandler = memo(() =>
  makeLogoutAllHandler({
    store: sessionStore(),
    session: currentSession,
    origin: config.get().origin,
  }),
);

export const passkeysHandler = memo(() => makePasskeysHandler({ session: currentSession }));

export const deleteAccountHandler = memo(() =>
  makeDeleteAccountHandler({
    session: currentSession,
    profiles: profileDirectory(),
    repo: makePostgresAccountRepository(sql()),
    identity: identityProvider(),
    origin: config.get().origin,
    now: () => new Date(),
  }),
);

export const dataHandlers = memo(() =>
  makeDataHandlers({
    repo: makePostgresStateRepository(sql()),
    session: currentSession,
    origin: config.get().origin,
    stampPut,
    newWid: () => randomBytes(8).toString("hex"),
  }),
);

/** Private bucket holding the exercise media (RF-009, ADR 0006). */
const MEDIA_BUCKET = "exercise-media";

export const mediaHandler = memo(() => {
  const settings = config.get().supabase;
  if (!settings) {
    throw new Error(
      "SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY and SUPABASE_SECRET_KEY are required (see .env.example)",
    );
  }
  return makeMediaHandler({
    session: currentSession,
    store: makeSupabaseMediaStore({
      url: settings.url,
      secretKey: settings.secretKey,
      bucket: MEDIA_BUCKET,
    }),
  });
});
