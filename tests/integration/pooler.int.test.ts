import { afterAll, describe, expect, it } from "vitest";
import { connectPooled } from "./support/db";

// Opened lazily inside the test so a missing DATABASE_URL_POOLED fails the test loudly instead of the import.
let pooled: ReturnType<typeof connectPooled> | undefined;

afterAll(async () => {
  await pooled?.end();
});

describe("SCF-041 local Supavisor pooler", () => {
  it("SCF-041 @pooled the transaction pooler answers on port 55629 and runs a transaction (prepare:false)", async () => {
    pooled = connectPooled();
    const [row] = await pooled<{ ok: number }[]>`select 1 as ok`;
    expect(row?.ok).toBe(1);
    const result = await pooled.begin(async (tx) => {
      const [inside] = await tx<{ n: number }[]>`select count(*)::int as n from public.keepalive`;
      return inside?.n;
    });
    expect(result).toBe(1);
  });
});
