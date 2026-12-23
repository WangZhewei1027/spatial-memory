"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslation } from "react-i18next";
import { authClient } from "@/lib/auth/client";
import { fetchJson } from "@/lib/fetch-json";
import { teamHref } from "@/app/manage/lib/content-context";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Loader2 } from "lucide-react";

type Phase = "loading" | "invalid" | "failed" | "accepting" | "done";

interface Preview {
  valid: boolean;
  reason_code: "invalid" | "revoked" | "expired" | null;
  role: string | null;
  organization_name: string | null;
  has_workspace: boolean;
}

export function InviteClient({ token }: { token: string }) {
  const { t } = useTranslation();
  const router = useRouter();
  const [phase, setPhase] = useState<Phase>("loading");
  const [preview, setPreview] = useState<Preview | null>(null);
  const ran = useRef(false);

  const join = useCallback(async () => {
    setPhase("loading");
    const { data: session, error } = await authClient.getSession();

    if (error) {
      setPhase("failed");
      return;
    }
    if (!session?.user) {
      router.replace(`/auth/login?next=/invite/${token}`);
      return;
    }

    // 预览
    let d: Preview | null = null;
    try {
      const res = await fetch(`/api/invitations/${token}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      d = json.data as Preview;
    } catch {
      setPhase("failed");
      return;
    }
    setPreview(d);

    if (!d?.valid) {
      setPhase("invalid");
      return;
    }

    // 自动接受
    setPhase("accepting");
    try {
      const { data } = await fetchJson<{ data: { organization_id: string; workspace_id: string | null } }>(`/api/invitations/${token}`, { method: "POST" });
      setPhase("done");
      const target = data.workspace_id ? `/manage/collections/${data.workspace_id}` : "/manage/collections";
      // A full load picks up the new team; the team list was read before joining.
      setTimeout(() => window.location.replace(teamHref(target, data.organization_id)), 900);
    } catch {
      // fetchJson 已弹 toast
      setPhase("failed");
    }
  }, [token, router]);

  useEffect(() => {
    if (ran.current) return;
    ran.current = true;
    void join();
  }, [join]);

  return (
    <div className="flex min-h-[70vh] items-center justify-center p-6">
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle className="text-lg">
            {t("invite.title")}
          </CardTitle>
          <CardDescription>
            {phase === "loading" && t("invite.loading")}
            {phase === "invalid" &&
              t(`invite.reasons.${preview?.reason_code ?? "invalid"}`)}
            {phase === "failed" && t("invite.failed")}
            {(phase === "accepting" || phase === "done") &&
              preview?.organization_name &&
              t("invite.joinPrompt", {
                name: preview.organization_name,
              })}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {(phase === "loading" || phase === "accepting") && (
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              {phase === "loading"
                ? t("common.loading")
                : t("invite.joining")}
            </div>
          )}
          {phase === "done" && (
            <p className="text-sm text-muted-foreground">
              {t("invite.joinedRedirect")}
            </p>
          )}
          {phase === "failed" && (
            <Button onClick={() => void join()}>{t("contentModel.action.retry")}</Button>
          )}
          {phase === "invalid" && (
            <Button variant="outline" onClick={() => router.replace("/")}>
              {t("common.backHome")}
            </Button>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
