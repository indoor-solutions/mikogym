import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { expect, test } from "@playwright/test";
import { storageEnv } from "../integration/support/env";
import { resetDatabase } from "./support/db";
import { ANA, signInAs } from "./support/sign-in";

const FIXTURES = join(__dirname, "fixtures", "media");
const STILL = "/exercise-media/still/99999.webp";
const CLIP = "/exercise-media/clip/99999.mp4";
const CLIP_BYTES = readFileSync(join(FIXTURES, "clip", "99999.mp4"));

// The service worker would answer media from its own cache: block it so every request reaches the route (A-10/B-07).
test.use({ serviceWorkers: "block" });

test.beforeAll(async () => {
  // Playwright loads specs as CommonJS; the script is an ES module, so it is imported by URL.
  const script: typeof import("../../scripts/upload-media.mjs") = await import(
    pathToFileURL(join(__dirname, "..", "..", "scripts", "upload-media.mjs")).href
  );
  const { url, secretKey } = storageEnv();
  // Idempotent: tiny generated fixtures (never the licensed set) into the local `exercise-media` bucket.
  await script.uploadMedia({
    dir: FIXTURES,
    storage: script.createStorageClient({ url, secretKey }),
  });
});
test.beforeEach(resetDatabase);

test.describe("RF-009 exercise media on iPhone WebKit", () => {
  test("RF-009 an exercise image renders for a signed-in user", async ({ page }) => {
    await signInAs(page, ANA);
    const size = await page.evaluate(async (src) => {
      const image = new Image();
      image.src = src;
      await image.decode();
      return { width: image.naturalWidth, height: image.naturalHeight };
    }, STILL);
    expect(size).toEqual({ width: 160, height: 160 });
  });

  test("RF-009 a clip plays with the service worker bypassed", async ({ page }) => {
    await signInAs(page, ANA);
    // Play on a bare same-origin page (same session, same route): on headless Linux WebKit the loaded SPA starves
    // the software decoder and currentTime stays 0 on slow CI runners, a host-page artifact, not a media one.
    await page.goto("/api/health");
    const played = await page.evaluate(async (src) => {
      const video = document.createElement("video");
      video.muted = true;
      video.playsInline = true;
      video.loop = true;
      video.src = src;
      document.body.appendChild(video);
      await new Promise<void>((resolve, reject) => {
        video.addEventListener("canplay", () => resolve(), { once: true });
        video.addEventListener(
          "error",
          () => reject(new Error(`video error ${video.error?.code}`)),
          {
            once: true,
          },
        );
      });
      await video.play();
      await new Promise((resolve) => setTimeout(resolve, 1200));
      return { currentTime: video.currentTime, duration: video.duration };
    }, CLIP);
    expect(played.currentTime).toBeGreaterThan(0);
    expect(played.duration).toBeGreaterThan(1);
  });

  test("CA-075 the real server answers a clip Range with 206 and the exact slice, and 416 beyond the end", async ({
    page,
  }) => {
    await signInAs(page, ANA);
    const slice = await page.request.get(CLIP, { headers: { range: "bytes=8-39" } });
    expect(slice.status()).toBe(206);
    expect(slice.headers()["content-range"]).toBe(`bytes 8-39/${CLIP_BYTES.length}`);
    expect(slice.headers()["accept-ranges"]).toBe("bytes");
    expect((await slice.body()).equals(CLIP_BYTES.subarray(8, 40))).toBe(true);
    const beyond = await page.request.get(CLIP, {
      headers: { range: `bytes=${CLIP_BYTES.length + 10}-` },
    });
    expect(beyond.status()).toBe(416);
    const full = await page.request.get(CLIP);
    expect(full.status()).toBe(200);
    expect(full.headers()["content-type"]).toBe("video/mp4");
    expect(full.headers()["cross-origin-resource-policy"]).toBe("same-origin");
    expect((await full.body()).equals(CLIP_BYTES)).toBe(true);
  });

  test("CA-070 without a session the route answers 401 and no byte", async ({
    playwright,
    baseURL,
  }) => {
    const anonymous = await playwright.request.newContext({ baseURL });
    const response = await anonymous.get(CLIP);
    expect(response.status()).toBe(401);
    expect(await response.json()).toEqual({ error: "not signed in" });
    await anonymous.dispose();
  });

  test("CA-061 a missing or malformed name answers 404 for a signed-in user", async ({ page }) => {
    await signInAs(page, ANA);
    for (const path of [
      "/exercise-media/clip/99998.mp4",
      "/exercise-media/still/99999.mp4",
      "/exercise-media/still/abc.webp",
    ]) {
      expect((await page.request.get(path)).status(), path).toBe(404);
    }
  });
});
