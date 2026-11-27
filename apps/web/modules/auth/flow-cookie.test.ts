import { describe, expect, it } from "vitest";
import { flowCookieName, serializeClearFlowCookie, serializeFlowCookie } from "./flow-cookie";

describe("RF-001 flow cookie", () => {
  it("CA-008 sets the flow cookie __Host-gymoidc with Path=/, Max-Age=600, HttpOnly, Secure, SameSite=Lax", () => {
    expect(serializeFlowCookie("https://mikogym.example.test", "b1")).toBe(
      "__Host-gymoidc=b1; Path=/; Max-Age=600; HttpOnly; Secure; SameSite=Lax",
    );
  });

  it("CA-016 uses gymoidc without Secure on an http loopback ORIGIN, and clears with Max-Age=0", () => {
    expect(flowCookieName("http://127.0.0.1:3003")).toBe("gymoidc");
    expect(serializeFlowCookie("http://127.0.0.1:3003", "b1")).toBe(
      "gymoidc=b1; Path=/; Max-Age=600; HttpOnly; SameSite=Lax",
    );
    expect(serializeClearFlowCookie("http://127.0.0.1:3003")).toBe(
      "gymoidc=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax",
    );
  });
});
