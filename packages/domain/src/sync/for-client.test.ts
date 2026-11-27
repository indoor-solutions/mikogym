import { describe, expect, it } from "vitest";
import { forClient } from "./for-client";

// Ports api/server.js:274-278.
describe("RF-005 forClient", () => {
  it("CA-040 strips _unstamped and _prior from a served document", () => {
    expect(forClient({ a: 1, _unstamped: { fp: "x" }, _prior: { a: 0 }, _rev: 3 })).toEqual({
      a: 1,
      _rev: 3,
    });
  });
  it("CA-040 leaves a document without server notes and null untouched", () => {
    const doc = { a: 1 };
    expect(forClient(doc)).toBe(doc);
    expect(forClient(null)).toBeNull();
  });
});
