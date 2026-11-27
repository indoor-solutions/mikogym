import { describe, expect, it } from "vitest";
import { parseAllowList } from "@mikogym/domain";
import { makeInMemorySessionStore } from "../testing/in-memory";
import { generateToken, hashToken } from "../session-token";
import { resolveSession } from "./resolve";

const origin = "https://mikogym.example.test";
const allowList = parseAllowList("ana@x.test");

async function setup() {
  const store = makeInMemorySessionStore();
  const token = generateToken();
  await store.create({
    tokenHash: hashToken(token),
    profileId: "P".repeat(16),
    admittedEmail: "ana@x.test",
    providerAuthAt: new Date(0),
    expiresAt: new Date(Date.now() + 60_000),
  });
  return { store, token };
}

describe("RF-002 resolveSession", () => {
  it("CA-010 resolves the session named by the origin's cookie", async () => {
    const { store, token } = await setup();
    const session = await resolveSession({ store, origin, allowList }, `__Host-gymsid=${token}`);
    expect(session?.profileId).toBe("P".repeat(16));
  });

  it("CA-016 on an http loopback origin only the plain cookie name counts", async () => {
    const { store, token } = await setup();
    const http = { store, origin: "http://127.0.0.1:3003", allowList };
    expect(await resolveSession(http, `__Host-gymsid=${token}`)).toBeNull();
    expect((await resolveSession(http, `gymsid=${token}`))?.profileId).toBe("P".repeat(16));
  });

  it("CA-015 two different values under the cookie name resolve to no session", async () => {
    const { store, token } = await setup();
    const header = `__Host-gymsid=${token}; __Host-gymsid=${generateToken()}`;
    expect(await resolveSession({ store, origin, allowList }, header)).toBeNull();
  });

  it("RF-002 a missing cookie or an unknown token resolves to no session", async () => {
    const { store } = await setup();
    expect(await resolveSession({ store, origin, allowList }, null)).toBeNull();
    expect(await resolveSession({ store, origin, allowList }, "__Host-gymsid=nope")).toBeNull();
  });
});
