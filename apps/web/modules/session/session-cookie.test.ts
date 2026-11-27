import { describe, expect, it } from "vitest";
import {
  readSingleCookie,
  serializeClearCookies,
  serializeSessionCookie,
  sessionCookieName,
} from "./session-cookie";

describe("RF-002 session cookie", () => {
  it("CA-010 serializes __Host-gymsid=<token>; Path=/; Max-Age=7776000; HttpOnly; Secure; SameSite=Lax on https", () => {
    expect(serializeSessionCookie("https://mikogym.example.test", "tok123")).toBe(
      "__Host-gymsid=tok123; Path=/; Max-Age=7776000; HttpOnly; SameSite=Lax; Secure",
    );
  });

  it("CA-016 uses gymsid without Secure on an http loopback ORIGIN", () => {
    expect(sessionCookieName("http://127.0.0.1:3003")).toBe("gymsid");
    const cookie = serializeSessionCookie("http://127.0.0.1:3003", "tok123");
    expect(cookie).toBe("gymsid=tok123; Path=/; Max-Age=7776000; HttpOnly; SameSite=Lax");
    expect(cookie).not.toMatch(/Secure/);
  });

  it("CA-015 treats two different values under one cookie name as no session", () => {
    expect(readSingleCookie("gymsid=a; other=1; gymsid=b", "gymsid")).toBeUndefined();
    expect(readSingleCookie("gymsid=a; gymsid=a", "gymsid")).toBe("a");
    expect(readSingleCookie("other=1; gymsid=a", "gymsid")).toBe("a");
    expect(readSingleCookie(null, "gymsid")).toBeUndefined();
  });

  it("RF-002 clearing cookies use Max-Age=0 for both names with the same attributes", () => {
    expect(serializeClearCookies("https://mikogym.example.test")).toEqual([
      "__Host-gymsid=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax; Secure",
      "gymsid=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax; Secure",
    ]);
    expect(serializeClearCookies("http://127.0.0.1:3003")).toEqual([
      "__Host-gymsid=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax",
      "gymsid=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax",
    ]);
  });
});
