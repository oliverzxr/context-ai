import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { forbidCrossOrigin } from "@/server/http";

describe("browser write origins", () => {
  const localUrl = "http://localhost:3215/api/documents";
  const requestFromLoopback = (origin: string) => new NextRequest(localUrl, {
    method: "POST", headers: { host: "127.0.0.1:3215", origin },
  });

  it("accepts the IPv4 loopback origin when Next.js normalizes the internal URL", () => {
    expect(() => forbidCrossOrigin(requestFromLoopback("http://127.0.0.1:3215"))).not.toThrow();
  });

  it("rejects other ports and the internal hostname when it differs from the browser host", () => {
    expect(() => forbidCrossOrigin(requestFromLoopback("http://127.0.0.1:3216"))).toThrow();
    expect(() => forbidCrossOrigin(requestFromLoopback("http://localhost:3215"))).toThrow();
  });

  it("does not use the loopback fallback for a hosted origin or a cross-site request", () => {
    const hosted = new NextRequest("https://support.example.com/api/documents", {
      method: "POST", headers: { host: "127.0.0.1:3215", origin: "http://127.0.0.1:3215" },
    });
    const crossSite = new NextRequest(localUrl, {
      method: "POST", headers: { origin: "http://localhost:3215", "sec-fetch-site": "cross-site" },
    });
    expect(() => forbidCrossOrigin(hosted)).toThrow();
    expect(() => forbidCrossOrigin(crossSite)).toThrow();
  });
});
