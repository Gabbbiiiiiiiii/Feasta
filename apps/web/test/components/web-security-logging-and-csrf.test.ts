import {afterEach, describe, expect, it, vi} from "vitest";

import {GET as getCsrfRoute} from "@/app/api/auth/csrf/route";
import {getCsrfToken} from "@/lib/auth/client-session";
import {logWebSecurityEvent} from "@/lib/security/logging";
import {CSRF_COOKIE_NAME} from "@/lib/security/request";

describe("web security logging and CSRF route", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("logs succeeded security events with console.info instead of console.warn", () => {
    const infoSpy = vi.spyOn(console, "info").mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    logWebSecurityEvent({
      action: "session_creation",
      outcome: "succeeded",
      actorUid: "user-123",
      reasonCode: "provider_session_created",
      correlationId: "corr-12345678",
    });

    expect(infoSpy).toHaveBeenCalledTimes(1);
    expect(infoSpy).toHaveBeenCalledWith("Security event", {
      eventType: "security_event",
      action: "session_creation",
      outcome: "succeeded",
      actorUid: "user-123",
      targetId: null,
      reasonCode: "provider_session_created",
      correlationId: "corr-12345678",
    });
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it.each(["denied", "failed"] as const)(
    "logs %s security events with console.warn",
    (outcome) => {
      const infoSpy = vi.spyOn(console, "info").mockImplementation(() => {});
      const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

      logWebSecurityEvent({
        action: "session_creation",
        outcome,
        reasonCode: "untrusted_origin_or_csrf",
        correlationId: "corr-87654321",
      });

      expect(warnSpy).toHaveBeenCalledTimes(1);
      expect(warnSpy).toHaveBeenCalledWith("Security event", {
        eventType: "security_event",
        action: "session_creation",
        outcome,
        actorUid: "anonymous",
        targetId: null,
        reasonCode: "untrusted_origin_or_csrf",
        correlationId: "corr-87654321",
      });
      expect(infoSpy).not.toHaveBeenCalled();
    },
  );

  it("issues a CSRF token and sets the double-submit cookie on GET /api/auth/csrf", async () => {
    const response = await getCsrfRoute();
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");

    const body = await response.json() as {token?: string};
    expect(typeof body.token).toBe("string");
    expect(body.token!.length).toBeGreaterThanOrEqual(32);

    const setCookie = response.headers.get("set-cookie");
    expect(setCookie).toContain(`${CSRF_COOKIE_NAME}=${body.token}`);
  });

  it("fails cleanly without JSON SyntaxError when /api/auth/csrf returns an HTML 404", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response("<!DOCTYPE html><html><body>404</body></html>", {
          status: 404,
          headers: {"content-type": "text/html"},
        }),
      ),
    );

    await expect(getCsrfToken()).rejects.toThrow(
      "Unable to initialize request security.",
    );
  });
});
