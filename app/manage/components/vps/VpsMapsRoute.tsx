"use client";

import { useMemo, useRef, useState } from "react";
import { Upload } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Text } from "@/components/ui/typography";
import { ContentEmptyState, ContentErrorState } from "../../content/ContentFeedback";
import { LIBRARY_GRID, LibraryGridSkeleton } from "../../content/LibraryCard";
import { LibraryLayout, type LibraryPagination } from "../../content/LibraryLayout";
import { teamCanWrite, teamHref, useTeamContext } from "../../lib/content-context";
import { ContentFeatureState } from "../ContentFeatureState";
import { TeamPageLoading } from "../TeamShell";
import { VpsJobRow, VpsMapCard } from "./VpsMapCard";
import { VpsUploadDialog } from "./VpsUploadDialog";
import { useVpsMapLibrary } from "./useVpsMapLibrary";

const ONE_PAGE: LibraryPagination = { hasMore: false, nextOffset: 0, loadingMore: false, moreError: null, loadMore() {} };

export function VpsMapsRoute() {
  const team = useTeamContext();
  return team.organizationId
    ? <VpsMapLibrary key={team.organizationId} organizationId={team.organizationId}
        canWrite={teamCanWrite({ archivedAt: team.organization?.archived_at, orgRole: team.organization?.role, globalRole: team.currentUserRole })} />
    : team.loading ? <TeamPageLoading label="…" /> : <ContentFeatureState state="no-organization" />;
}

function VpsMapLibrary({ organizationId, canWrite }: { organizationId: string; canWrite: boolean }) {
  const { t } = useTranslation();
  const library = useVpsMapLibrary(organizationId);
  const [search, setSearch] = useState("");
  // A signed picture address changes with every reload. Keeping the first one stops the pictures from flashing.
  const previews = useRef(new Map<string, string>());
  const { jobs, ready } = useMemo(() => {
    const q = search.trim().toLowerCase();
    const shown = (library.maps ?? []).filter((map) => !q || map.name.toLowerCase().includes(q));
    return {
      jobs: shown.filter((map) => map.state !== "ready"),
      ready: shown.filter((map) => map.state === "ready").map((map) => {
        if (map.previewUrl && !previews.current.has(map.id)) previews.current.set(map.id, map.previewUrl);
        return { ...map, previewUrl: previews.current.get(map.id) ?? null };
      }),
    };
  }, [library.maps, search]);
  const upload = (size?: "sm") => canWrite && (
    <VpsUploadDialog onUpload={library.upload} onUploadFiles={library.uploadFiles}><Button size={size}><Upload aria-hidden />{t("vpsMaps.upload")}</Button></VpsUploadDialog>
  );
  return (
    <LibraryLayout
      title={t("vpsMaps.title")}
      actions={upload()}
      readOnlyReason={canWrite ? undefined : t("vpsMaps.readOnly")}
      pagination={ONE_PAGE}
      toolbar={<Input className="min-w-0 sm:max-w-sm" value={search} onChange={(event) => setSearch(event.target.value)} placeholder={t("vpsMaps.search")} aria-label={t("vpsMaps.search")} />}
    >
      {!library.maps ? (
        library.error ? <div className="my-auto"><ContentErrorState message={library.error instanceof Error ? library.error.message : undefined} onRetry={() => void library.reload()} /></div>
          : <LibraryGridSkeleton label={t("vpsMaps.loading")} count={6} />
      ) : !jobs.length && !ready.length ? (
        <div className="my-auto">
          {search.trim()
            ? <ContentEmptyState headingAs="h2" title={t("contentModel.workbench.empty.filteredTitle")} description={t("contentModel.workbench.empty.filteredBody")}
                actions={<Button variant="outline" size="sm" onClick={() => setSearch("")}>{t("contentModel.action.clearFilters")}</Button>} />
            : <ContentEmptyState headingAs="h2" title={t("vpsMaps.empty")} description={t(canWrite ? "vpsMaps.emptyHint" : "vpsMaps.emptyViewerHint")} actions={upload("sm")} />}
        </div>
      ) : (
        <>
          {jobs.length > 0 && (
            <section aria-label={t("vpsMaps.jobs")} className="space-y-2">
              <Text as="h2" variant="bodySm" fontWeight="medium" tone="subdued">{t("vpsMaps.jobs")}</Text>
              <ul className="grid gap-2 xl:grid-cols-2">
                {jobs.map((map) => (
                  <VpsJobRow key={map.id} map={map} upload={library.uploads[map.id]} now={library.now} canWrite={canWrite}
                    onRebuild={() => library.rebuild(map.id)} onCancel={() => library.cancel(map.id)} onHide={() => library.hide(map.id)} />
                ))}
              </ul>
            </section>
          )}
          {ready.length > 0 && (
            <ul aria-label={t("vpsMaps.title")} className={LIBRARY_GRID}>
              {ready.map((map) => <VpsMapCard key={map.id} map={map} href={teamHref(`/manage/vps/${map.id}`, organizationId)} />)}
            </ul>
          )}
        </>
      )}
    </LibraryLayout>
  );
}
