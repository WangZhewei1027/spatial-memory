"use client";

import Link from "next/link";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/typography";

export default function NotFound() {
  const { t } = useTranslation();
  return (
    <main className="flex min-h-[60vh] flex-col items-center justify-center gap-3 px-6 text-center">
      <Text as="h1" variant="headingLg">{t("errorPage.notFoundTitle")}</Text>
      <Text as="p" tone="subdued" className="max-w-md">{t("errorPage.notFoundBody")}</Text>
      <div className="mt-2 flex flex-wrap justify-center gap-2">
        <Button asChild><Link href="/manage">{t("errorPage.workspace")}</Link></Button>
        <Button variant="outline" asChild><Link href="/">{t("errorPage.home")}</Link></Button>
      </div>
    </main>
  );
}
