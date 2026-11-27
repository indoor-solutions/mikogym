// Test-only bridge to the real vendored `stampPut` (api/sync-stamps.js, byte-identical to upstream).
// @ts-expect-error untyped upstream JavaScript
import { stampPut as upstreamStampPut } from "../../../../../vendor/opengym/api/sync-stamps.js";
import type { StampPut } from "../commit-state";

export const vendoredStampPut = upstreamStampPut as StampPut;
