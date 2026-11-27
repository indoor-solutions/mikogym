// The upstream write-merge, reused byte-identical from the vendored tree (F11, ADR 0002). `verify-vendor` guards its
// hash; the domain `commitState` receives it injected so the domain stays pure.
import { stampPut as upstreamStampPut } from "../../../../vendor/opengym/api/sync-stamps.js";
import type { StampPut } from "@mikogym/domain";

export const stampPut = upstreamStampPut as unknown as StampPut;
