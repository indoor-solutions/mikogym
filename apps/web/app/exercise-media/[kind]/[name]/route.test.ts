import { beforeEach, describe, expect, it, vi } from "vitest";

const handler = vi.fn(async () => new Response("media", { status: 200 }));
vi.mock("@/modules/composition", () => ({ mediaHandler: () => handler }));

import { GET } from "./route";

describe("RF-009 /exercise-media route wiring", () => {
  beforeEach(() => handler.mockClear());

  it("RF-009 hands the request and the awaited kind/name params to the media handler", async () => {
    const request = new Request("http://127.0.0.1:3003/exercise-media/clip/0001.mp4");
    const response = await GET(request, {
      params: Promise.resolve({ kind: "clip", name: "0001.mp4" }),
    });
    expect(await response.text()).toBe("media");
    expect(handler).toHaveBeenCalledWith(request, { kind: "clip", name: "0001.mp4" });
  });
});
