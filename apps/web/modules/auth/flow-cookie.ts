import { isHttpsOrigin } from "../session/session-cookie";

export const FLOW_TTL_SECONDS = 600;

/** `__Host-gymoidc` on https, `gymoidc` on an http loopback ORIGIN (CA-008). */
export function flowCookieName(origin: string): string {
  return isHttpsOrigin(origin) ? "__Host-gymoidc" : "gymoidc";
}

function attributes(origin: string, maxAge: number): string {
  const parts = ["Path=/", `Max-Age=${maxAge}`, "HttpOnly"];
  if (isHttpsOrigin(origin)) parts.push("Secure");
  parts.push("SameSite=Lax");
  return parts.join("; ");
}

export function serializeFlowCookie(origin: string, binding: string): string {
  return `${flowCookieName(origin)}=${binding}; ${attributes(origin, FLOW_TTL_SECONDS)}`;
}

export function serializeClearFlowCookie(origin: string): string {
  return `${flowCookieName(origin)}=; ${attributes(origin, 0)}`;
}
