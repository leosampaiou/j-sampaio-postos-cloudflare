import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";

const serviceWorkerSource = readFileSync(
  new URL("../../public/sw.js", import.meta.url),
  "utf8"
);

function createServiceWorker({
  online,
  cachedShell,
  fetchImpl,
}: {
  online: boolean;
  cachedShell?: Response;
  fetchImpl: typeof fetch;
}) {
  const listeners: Record<string, (event: any) => void> = {};
  const cache = {
    addAll: vi.fn(async () => {}),
    put: vi.fn(async () => {}),
  };
  const caches = {
    open: vi.fn(async () => cache),
    keys: vi.fn(async () => ["jsampaio-shell-v1", "other-app-cache"]),
    delete: vi.fn(async () => true),
    match: vi.fn(async (request: Request | string) =>
      request === "/" ? cachedShell : undefined
    ),
  };
  const self = {
    location: { origin: "https://posto.test" },
    navigator: { onLine: online },
    addEventListener: (name: string, listener: (event: any) => void) => {
      listeners[name] = listener;
    },
    skipWaiting: vi.fn(async () => {}),
    clients: { claim: vi.fn(async () => {}) },
  };

  runInNewContext(serviceWorkerSource, {
    self,
    caches,
    fetch: fetchImpl,
    URL,
    Response,
    Promise,
  });

  return { listeners, caches };
}

describe("service worker navigation fallback", () => {
  it("does not return a cached old page after an online navigation failure", async () => {
    const cachesFetch = vi.fn(async () => new Response("versão antiga"));
    const { listeners, caches } = createServiceWorker({
      online: true,
      cachedShell: new Response("versão antiga"),
      fetchImpl: vi
        .fn(cachesFetch)
        .mockRejectedValue(new Error("edge timeout")),
    });
    let responsePromise: Promise<Response> | undefined;

    listeners.fetch({
      request: {
        method: "GET",
        mode: "navigate",
        url: "https://posto.test/registrar-venda",
      },
      respondWith: (promise: Promise<Response>) => {
        responsePromise = promise;
      },
      waitUntil: vi.fn(),
    });

    const response = await responsePromise;
    expect(response?.status).toBe(503);
    expect(await response?.text()).toContain("Verifique sua conexão");
    expect(caches.match).not.toHaveBeenCalled();
  });

  it("keeps the cached app available when the device is actually offline", async () => {
    const { listeners } = createServiceWorker({
      online: false,
      cachedShell: new Response("app offline atualizado"),
      fetchImpl: vi.fn().mockRejectedValue(new Error("offline")),
    });
    let responsePromise: Promise<Response> | undefined;

    listeners.fetch({
      request: {
        method: "GET",
        mode: "navigate",
        url: "https://posto.test/registrar-venda",
      },
      respondWith: (promise: Promise<Response>) => {
        responsePromise = promise;
      },
      waitUntil: vi.fn(),
    });

    const response = await responsePromise;
    expect(response?.status).toBe(200);
    expect(await response?.text()).toBe("app offline atualizado");
  });

  it("deletes only previous caches owned by this app", async () => {
    const { listeners, caches } = createServiceWorker({
      online: true,
      fetchImpl: vi.fn(),
    });
    const pending: Promise<unknown>[] = [];

    listeners.activate({
      waitUntil: (promise: Promise<unknown>) => pending.push(promise),
    });
    await Promise.all(pending);

    expect(caches.delete).toHaveBeenCalledWith("jsampaio-shell-v1");
    expect(caches.delete).not.toHaveBeenCalledWith("other-app-cache");
  });
});
