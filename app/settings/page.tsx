"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslation } from "react-i18next";
import { Check, Loader2 } from "lucide-react";
import { ContentErrorState } from "@/app/manage/content/ContentFeedback";
import { announceDisplayName } from "@/hooks/useDisplayName";
import { fetchJson } from "@/lib/fetch-json";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { displayAccount, isPhoneEmail } from "@/lib/phone-email";
import { Text } from "@/components/ui/typography";
import { PasswordCard } from "./PasswordCard";

export default function SettingsPage() {
  const { t } = useTranslation();
  const router = useRouter();

  const [status, setStatus] = useState<"loading" | "ready" | "failed">("loading");
  const [hasPassword, setHasPassword] = useState(false);
  const [saving, setSaving] = useState(false);
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [initialName, setInitialName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const load = useCallback(async () => {
    setStatus("loading");
    try {
      const res = await fetch("/api/users/me");
      if (res.status === 401) {
        router.replace(`/auth/login?next=${encodeURIComponent("/settings")}`);
        return;
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const { data } = await res.json();
      setEmail(data.email ?? "");
      setName(data.name ?? "");
      setInitialName(data.name ?? "");
      setHasPassword(data.has_password === true);
      setStatus("ready");
    } catch {
      setStatus("failed");
    }
  }, [router]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setError(t("settings.nameRequired"));
      return;
    }
    setSaving(true);
    setError(null);
    setSaved(false);
    try {
      const json = await fetchJson<{ data?: { name?: string } }>(
        "/api/users/me",
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: trimmed }),
        },
      );
      setName(json.data?.name ?? trimmed);
      setInitialName(json.data?.name ?? trimmed);
      announceDisplayName(json.data?.name ?? trimmed);
      setSaved(true);
      setTimeout(() => setSaved(false), 3000);
      router.refresh();
    } catch (err) {
      setError(
        err instanceof Error && err.message
          ? err.message
          : t("settings.saveError"),
      );
    } finally {
      setSaving(false);
    }
  };

  const dirty = name.trim() !== initialName.trim();

  return (
    <main className="flex-1 w-full flex justify-center px-4 py-10">
      <div className="w-full max-w-xl flex flex-col gap-6">
        <div>
          <Text as="h1" variant="headingLg">
            {t("settings.title")}
          </Text>
          <p className="text-sm text-muted-foreground mt-1">
            {t("settings.subtitle")}
          </p>
        </div>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t("settings.profile")}</CardTitle>
            <CardDescription>{t("settings.profileDesc")}</CardDescription>
          </CardHeader>
          <CardContent>
            {status === "failed" ? (
              <ContentErrorState headingAs="h2" onRetry={() => void load()} />
            ) : status === "loading" ? (
              <div className="flex flex-col gap-5">
                <div className="flex flex-col gap-2">
                  <Skeleton className="h-4 w-16" />
                  <Skeleton className="h-9 w-full" />
                  <Skeleton className="h-3 w-48" />
                </div>
                <div className="flex flex-col gap-2">
                  <Skeleton className="h-4 w-16" />
                  <Skeleton className="h-9 w-full" />
                </div>
                <Skeleton className="h-9 w-20" />
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="flex flex-col gap-5">
                <div className="flex flex-col gap-2">
                  <Label htmlFor="email">
                    {isPhoneEmail(email)
                      ? t("settings.phone")
                      : t("settings.email")}
                  </Label>
                  <Input
                    id="email"
                    value={displayAccount(email)}
                    disabled
                    className="bg-muted/50"
                  />
                  <p className="text-xs text-muted-foreground">
                    {isPhoneEmail(email)
                      ? t("settings.phoneHint")
                      : t("settings.emailHint")}
                  </p>
                </div>

                <div className="flex flex-col gap-2">
                  <Label htmlFor="name">{t("settings.name")}</Label>
                  <Input
                    id="name"
                    value={name}
                    onChange={(e) => {
                      setName(e.target.value);
                      setError(null);
                    }}
                    maxLength={50}
                    placeholder={t("settings.namePlaceholder")}
                    autoComplete="name"
                  />
                </div>

                {error && <p role="alert" className="text-sm text-destructive">{error}</p>}

                <div className="flex items-center gap-3">
                  <Button type="submit" disabled={saving || !dirty}>
                    {saving && <Loader2 className="h-4 w-4 animate-spin" />}
                    {t("common.save")}
                  </Button>
                  {saved && (
                    <span role="status" className="flex items-center gap-1.5 text-sm text-success">
                      <Check className="h-4 w-4" />
                      {t("settings.saved")}
                    </span>
                  )}
                </div>
              </form>
            )}
          </CardContent>
        </Card>

        {status === "ready" && hasPassword && <PasswordCard />}
      </div>
    </main>
  );
}
