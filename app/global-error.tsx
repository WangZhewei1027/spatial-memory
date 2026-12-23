"use client";

import { useEffect } from "react";
import i18n from "@/lib/i18n/config";
import { reportClientError } from "@/lib/errors/client-report";
import { describeError } from "@/lib/errors/describe";
import { reloadForNewBuild } from "@/lib/errors/stale-build";

/**
 * Root error boundary — catches render crashes that bubble past all segment
 * boundaries (replaces the whole document when it renders). Reports to
 * /api/errors, then offers a reload.
 */
export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    if (reloadForNewBuild(error)) return;
    // A server render failure arrives with only its digest; the matching
    // scope='server' row carries the original message and stack.
    const { message, ...details } = describeError(error);
    reportClientError({
      method: "react.global-error",
      status: 500,
      message: message || "render crash",
      context: details,
    });
  }, [error]);

  return (
    <html lang={i18n.language}>
      <body
        style={{
          fontFamily: "system-ui, sans-serif",
          minHeight: "100vh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <div style={{ textAlign: "center", padding: "2rem" }}>
          <h1 style={{ fontSize: "1.25rem", marginBottom: "0.5rem" }}>
            {i18n.t("errorPage.title")}
          </h1>
          <p style={{ color: "#666", marginBottom: "1.25rem" }}>
            {i18n.t("errorPage.body")}
          </p>
          <button
            onClick={reset}
            style={{
              padding: "0.5rem 1.25rem",
              borderRadius: "8px",
              border: "1px solid #ccc",
              background: "#111",
              color: "#fff",
              cursor: "pointer",
            }}
          >
            {i18n.t("errorPage.retry")}
          </button>
        </div>
      </body>
    </html>
  );
}
