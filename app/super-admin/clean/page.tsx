"use client";

import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { FileSearch, Loader2, Trash2 } from "lucide-react";
import { ContentErrorState } from "@/app/manage/content";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Text } from "@/components/ui/typography";
import { localizeServerMessage } from "@/lib/errors/server-message";
import { fetchJson } from "@/lib/fetch-json";
import { CleanReport, type CleanResult } from "./components/CleanReport";

type Action = "clean-rows" | "clean-files";
interface Option { id: string; name: string }

export default function CleanPage() {
  const { t } = useTranslation();
  const [teams, setTeams] = useState<Option[] | null>(null);
  const [teamId, setTeamId] = useState("");
  const [maps, setMaps] = useState<Option[] | null>(null);
  const [mapId, setMapId] = useState("");
  const [loadFailed, setLoadFailed] = useState(false);
  const [running, setRunning] = useState<Action | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [report, setReport] = useState<{ action: Action; result: CleanResult } | null>(null);

  const loadTeams = useCallback(async () => {
    setLoadFailed(false);
    try {
      const { data } = await fetchJson<{ data: Option[] }>("/api/admin/organizations");
      setTeams(data);
      setTeamId((current) => current || (data[0]?.id ?? ""));
    } catch {
      setLoadFailed(true);
    }
  }, []);
  useEffect(() => { void loadTeams(); }, [loadTeams]);

  useEffect(() => {
    if (!teamId) return;
    let cancelled = false;
    setMaps(null);
    setMapId("");
    fetchJson<{ data: Option[] }>(`/api/organizations/${teamId}/collections`)
      .then(({ data }) => {
        if (cancelled) return;
        setMaps(data);
        setMapId(data[0]?.id ?? "");
      })
      .catch(() => { if (!cancelled) setLoadFailed(true); });
    return () => { cancelled = true; };
  }, [teamId]);

  const run = async (action: Action) => {
    setConfirming(false);
    setRunning(action);
    setReport(null);
    try {
      const { data } = await fetchJson<{ data: CleanResult }>("/api/admin/clean", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, workspaceId: action === "clean-rows" ? mapId : undefined }),
      });
      setReport({ action, result: { ...data, errors: await Promise.all(data.errors.map(localizeServerMessage)) } });
    } catch {
      // fetchJson already explained the failure.
    } finally {
      setRunning(null);
    }
  };

  if (loadFailed) {
    return <ContentErrorState headingAs="h2" message={t("admin.clean.loadFailed")} onRetry={() => { setTeamId(""); void loadTeams(); }} />;
  }

  return (
    <div className="max-w-5xl space-y-6 p-6 lg:p-8">
      <header className="space-y-1">
        <Text as="h1" variant="headingLg" fontWeight="bold">{t("admin.clean.title")}</Text>
        <Text as="p" variant="bodyMd" tone="subdued">{t("admin.clean.description")}</Text>
      </header>

      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>{t("admin.clean.check.title")}</CardTitle>
            <CardDescription>{t("admin.clean.check.description")}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="clean-team">{t("admin.clean.check.team")}</Label>
              <Select value={teamId} onValueChange={setTeamId} disabled={!teams || !!running}>
                <SelectTrigger id="clean-team"><SelectValue placeholder={t("admin.clean.check.teamPlaceholder")} /></SelectTrigger>
                <SelectContent>{teams?.map((team) => <SelectItem key={team.id} value={team.id}>{team.name}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="clean-map">{t("admin.clean.check.map")}</Label>
              <Select value={mapId} onValueChange={setMapId} disabled={!maps?.length || !!running}>
                <SelectTrigger id="clean-map"><SelectValue placeholder={t(maps && !maps.length ? "admin.clean.check.noMaps" : "admin.clean.check.mapPlaceholder")} /></SelectTrigger>
                <SelectContent>{maps?.map((map) => <SelectItem key={map.id} value={map.id}>{map.name}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <Button variant="outline" disabled={!mapId || !!running} onClick={() => void run("clean-rows")}>
              {running === "clean-rows" ? <Loader2 className="animate-spin" aria-hidden /> : <FileSearch aria-hidden />}
              {t("admin.clean.check.run")}
            </Button>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{t("admin.clean.files.title")}</CardTitle>
            <CardDescription>{t("admin.clean.files.description")}</CardDescription>
          </CardHeader>
          <CardContent>
            <Button variant="outline" disabled={!!running} onClick={() => setConfirming(true)}>
              {running === "clean-files" ? <Loader2 className="animate-spin" aria-hidden /> : <Trash2 aria-hidden />}
              {t("admin.clean.files.run")}
            </Button>
          </CardContent>
        </Card>
      </div>

      <div aria-live="polite">
        {report
          ? <CleanReport action={report.action} result={report.result} teamId={teamId} />
          : !running && <Text as="p" variant="bodySm" tone="subdued">{t("admin.clean.idle")}</Text>}
      </div>

      <Dialog open={confirming} onOpenChange={setConfirming}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t("admin.clean.files.confirmTitle")}</DialogTitle>
            <DialogDescription>{t("admin.clean.files.confirm")}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirming(false)}>{t("common.cancel")}</Button>
            <Button variant="destructive" onClick={() => void run("clean-files")}>{t("admin.clean.files.run")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
