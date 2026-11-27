import { describe, expect, it } from "vitest";
import { GET } from "./route";

describe("RF-003 health", () => {
  it("RF-003 GET /api/health answers 200 {ok:true}", async () => {
    const response = await GET();
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({ ok: true });
  });
});
