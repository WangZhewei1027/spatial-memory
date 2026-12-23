"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/typography";
import { reportClientError } from "@/lib/errors/client-report";
import { describeError } from "@/lib/errors/describe";
import { reloadForNewBuild } from "@/lib/errors/stale-build";

/** Segment error boundary. Navigation around it stays usable. */
export function RouteError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const { t } = useTranslation();
  const [reloading, setReloading] = useState(false);
  useEffect(() => {
    if (reloadForNewBuild(error)) {
      setReloading(true);
      return;
    }
    const { message, ...details } = describeError(error);
    reportClientError({ method: "react.route-error", status: 500, message: message || "render crash", context: details });
  }, [error]);

  if (reloading) return null;
  return (
    <div role="alert" className="flex min-h-[60vh] flex-col items-center justify-center gap-3 px-6 text-center">
      <Text as="h1" variant="headingLg">{t("errorPage.title")}</Text>
      <Text as="p" tone="subdued" className="max-w-md">{t("errorPage.body")}</Text>
      <div className="mt-2 flex flex-wrap justify-center gap-2">
        <Button onClick={reset}>{t("errorPage.retry")}</Button>
        <Button variant="outline" asChild><Link href="/">{t("errorPage.home")}</Link></Button>
      </div>
    </div>
  );
}
