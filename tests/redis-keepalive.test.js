import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

describe("pingRedisKeepalive", () => {
  const ORIGINAL_URL = process.env.UPSTASH_REDIS_REST_URL;
  const ORIGINAL_TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN;

  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
  });

  afterEach(() => {
    if (ORIGINAL_URL === undefined) delete process.env.UPSTASH_REDIS_REST_URL;
    else process.env.UPSTASH_REDIS_REST_URL = ORIGINAL_URL;
    if (ORIGINAL_TOKEN === undefined) {
      delete process.env.UPSTASH_REDIS_REST_TOKEN;
    } else {
      process.env.UPSTASH_REDIS_REST_TOKEN = ORIGINAL_TOKEN;
    }
  });

  it("sin variables UPSTASH_* → skipped", async () => {
    delete process.env.UPSTASH_REDIS_REST_URL;
    delete process.env.UPSTASH_REDIS_REST_TOKEN;

    const { pingRedisKeepalive } = await import("@/app/lib/rate-limit");
    const result = await pingRedisKeepalive();
    expect(result).toEqual({ ok: true, skipped: true });
  });

  it("Redis OK → set hh:keepalive", async () => {
    process.env.UPSTASH_REDIS_REST_URL = "https://example.upstash.io";
    process.env.UPSTASH_REDIS_REST_TOKEN = "token";

    const set = vi.fn(async () => "OK");
    vi.doMock("@upstash/redis", () => ({
      Redis: {
        fromEnv: () => ({ set }),
      },
    }));

    const { pingRedisKeepalive } = await import("@/app/lib/rate-limit");
    const result = await pingRedisKeepalive();
    expect(result).toEqual({ ok: true });
    expect(set).toHaveBeenCalledWith(
      "hh:keepalive",
      expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
      { ex: 60 * 60 * 24 * 7 },
    );
  });

  it("Redis error → ok:false sin lanzar", async () => {
    process.env.UPSTASH_REDIS_REST_URL = "https://example.upstash.io";
    process.env.UPSTASH_REDIS_REST_TOKEN = "token";

    vi.doMock("@upstash/redis", () => ({
      Redis: {
        fromEnv: () => ({
          set: vi.fn(async () => {
            throw new Error("upstash down");
          }),
        }),
      },
    }));

    const { pingRedisKeepalive } = await import("@/app/lib/rate-limit");
    const result = await pingRedisKeepalive();
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/upstash down/);
  });
});
