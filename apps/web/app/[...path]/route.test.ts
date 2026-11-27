import { describe, expect, it } from "vitest";
import { GET } from "./route";

describe("RF-008 catch-all for non-file paths", () => {
  it("CA-053 answers 302 Location / for /foo/bar", async () => {
    const response = await GET(new Request("http://127.0.0.1:3003/foo/bar"));
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe("/");
  });

  it("CA-053 keeps the query string on the redirect", async () => {
    const response = await GET(new Request("http://127.0.0.1:3003/foo/bar?oidc-error=group&x=1"));
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe("/?oidc-error=group&x=1");
  });
});
