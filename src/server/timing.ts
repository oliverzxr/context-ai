import { AsyncLocalStorage } from "node:async_hooks";

type Sample = { ms: number; count: number };
const timings = new AsyncLocalStorage<Map<string, Sample>>();

export async function measure<T>(name: string, operation: () => Promise<T>) {
  const request = timings.getStore();
  if (!request) return operation();
  const start = performance.now();
  try { return await operation(); }
  finally {
    const previous = request.get(name) ?? { ms: 0, count: 0 };
    request.set(name, { ms: previous.ms + performance.now() - start, count: previous.count + 1 });
  }
}

export async function timedResponse(operation: () => Promise<Response>) {
  if (process.env.CONTEXTAI_STAGING !== "true" && process.env.CONTEXTAI_SERVER_TIMING !== "true") return operation();
  const data = new Map<string, Sample>();
  return timings.run(data, async () => {
    const response = await measure("total", operation);
    response.headers.set("Server-Timing", Array.from(data, ([name, sample]) =>
      `${name};dur=${sample.ms.toFixed(1)};desc="${sample.count} calls"`).join(", "));
    return response;
  });
}
