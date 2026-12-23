"use client";

import Link from "next/link";
import { useTranslation } from "react-i18next";
import { ContentNotice } from "@/app/manage/content";
import { teamHref } from "@/app/manage/lib/content-context";
import { Text } from "@/components/ui/typography";

export interface CleanResult {
  orphanedRows: { id: string; name: string | null; role: string; file_url: string }[];
  orphanedFiles: { path: string; name: string }[];
  deletedFiles: string[];
  errors: string[];
}

/** Missing files are only reported; unused files are deleted only when the server allows it. */
export function CleanReport({ action, result, teamId }: { action: "clean-rows" | "clean-files"; result: CleanResult; teamId: string }) {
  const { t } = useTranslation();
  const deleted = new Set(result.deletedFiles);
  const pending = result.orphanedFiles.filter((file) => !deleted.has(file.path));
  const clean = !result.orphanedRows.length && !result.orphanedFiles.length && !result.errors.length;

  return (
    <div className="space-y-4">
      {clean && <ContentNotice title={t(action === "clean-rows" ? "admin.clean.result.healthy" : "admin.clean.result.noOrphans")} />}

      {result.orphanedRows.length > 0 && (
        <ContentNotice
          tone="warning"
          title={t("admin.clean.result.missing", { count: result.orphanedRows.length })}
          description={<>
            <p>{t("admin.clean.result.missingHint")}</p>
            <ul className="mt-2 max-h-96 space-y-2 overflow-y-auto">
              {result.orphanedRows.map((row) => (
                <li key={`${row.id}:${row.file_url}`}>
                  <Link className="font-medium text-foreground underline underline-offset-4" href={teamHref(`/manage/assets/${row.id}`, teamId)}>
                    {row.name || t("admin.clean.result.unnamed")}
                  </Link>
                  <Text as="p" variant="bodyXs" tone="subdued" className="break-all">{t("admin.clean.result.fileRole", { role: row.role })} · {row.file_url}</Text>
                </li>
              ))}
            </ul>
          </>}
        />
      )}

      {result.deletedFiles.length > 0 && (
        <ContentNotice title={t("admin.clean.result.deleted", { count: result.deletedFiles.length })} description={<PathList paths={result.deletedFiles} />} />
      )}
      {pending.length > 0 && (
        <ContentNotice
          tone="warning"
          title={t("admin.clean.result.pending", { count: pending.length })}
          description={<><p>{t("admin.clean.result.pendingHint")}</p><PathList paths={pending.map((file) => file.path)} /></>}
        />
      )}
      {result.errors.length > 0 && (
        <ContentNotice tone="critical" title={t("admin.clean.result.errors", { count: result.errors.length })} description={<PathList paths={result.errors} />} />
      )}
    </div>
  );
}

function PathList({ paths }: { paths: string[] }) {
  return <ul className="mt-2 max-h-96 space-y-1 overflow-y-auto break-all text-xs">{paths.map((path) => <li key={path}>{path}</li>)}</ul>;
}
