"use client";

import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { onSessionExpired } from "@/lib/errors/session-expired";

/** Signing in happens in a new tab, so unsaved work on this page survives. */
export function SessionExpiredNotice() {
  const { t } = useTranslation();
  useEffect(() => onSessionExpired(() => {
    toast.error(t("errors.sessionExpired"), {
      id: "session-expired",
      description: t("errors.sessionExpiredHint"),
      duration: 20_000,
      action: { label: t("errors.signIn"), onClick: () => window.open("/auth/login", "_blank", "noopener") },
    });
  }), [t]);
  return null;
}
