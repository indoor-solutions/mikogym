import { describe, expect, it } from "vitest";
import * as route from "./route";

const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"] as const;

describe("RF-005 unknown api route", () => {
  it("RF-005 answers 404 {error:'not found'} with Cache-Control no-store for every method", async () => {
    for (const method of METHODS) {
      const handler = route[method];
      expect(handler, `${method} handler`).toBeTypeOf("function");
      const response = await handler(new Request("http://127.0.0.1:3003/api/nope", { method }));
      expect(response.status, method).toBe(404);
      expect(response.headers.get("cache-control"), method).toBe("no-store");
      if (method !== "HEAD") {
        expect(await response.json(), method).toEqual({ error: "not found" });
      }
    }
  });
});
