"use client";

import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Settings, Loader2, Save } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { FileTypesSection } from "@/components/org-settings/FileTypesSection";
import { fetchJson } from "@/lib/fetch-json";
import { DEFAULT_UPLOAD_TYPES } from "@/lib/upload/types";
import { Text } from "@/components/ui/typography";
import { ContentErrorState } from "@/app/manage/content";

// super-admin 系统设置：目前只有"新团队默认文件类型"。
// 该集合在建组织时写入 organization.allowed_file_types（注册触发器 + 建组织 API），
// 改动只影响之后新建的组织，已有组织在各自设置里单独调。
export default function SuperAdminSettingsPage() {
  const { t } = useTranslation();
  const [fileTypes, setFileTypes] = useState<Set<string> | null>(null);
  const [baseline, setBaseline] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  const [failed, setFailed] = useState(false);

  // Showing the defaults after a failed load would let one click overwrite the saved setting.
  const load = useCallback(async (signal?: AbortSignal) => {
    setFailed(false);
    try {
      const res = await fetch("/api/admin/app-config", { signal, cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const value = (await res.json()).data?.default_allowed_file_types;
      const types = Array.isArray(value) ? value : DEFAULT_UPLOAD_TYPES;
      setBaseline(types);
      setFileTypes(new Set(types));
    } catch {
      if (!signal?.aborted) setFailed(true);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const toggleFileType = (type: string) => {
    setFileTypes((prev) => {
      if (!prev) return prev;
      const next = new Set(prev);
      if (next.has(type)) next.delete(type);
      else next.add(type);
      return next;
    });
  };

  const hasChanged =
    fileTypes !== null &&
    (fileTypes.size !== baseline.length ||
      !baseline.every((t) => fileTypes.has(t)));

  const handleSave = async () => {
    if (!fileTypes) return;
    setSaving(true);
    try {
      const value = [...fileTypes];
      await fetchJson("/api/admin/app-config", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ key: "default_allowed_file_types", value }),
      });
      setBaseline(value);
      toast.success(t("superAdmin.settings.saved"));
    } catch {
      // fetchJson 已弹 toast
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="p-6 lg:p-8 max-w-2xl">
      {/* Header */}
      <div className="mb-8">
        <div className="flex items-center gap-3 mb-2">
          <Settings className="h-7 w-7" />
          <Text as="h1" variant="headingLg" fontWeight="bold">
            {t("superAdmin.settings.title")}
          </Text>
        </div>
        <p className="text-muted-foreground">
          {t("superAdmin.settings.description")}
        </p>
      </div>

      <div className="border rounded-lg p-6 space-y-5">
        <div>
          <Text as="h2" variant="bodyMd" fontWeight="semibold">
            {t("superAdmin.settings.defaultFileTypes")}
          </Text>
          <p className="text-sm text-muted-foreground mt-1">
            {t("superAdmin.settings.defaultFileTypesDesc")}
          </p>
        </div>

        {failed ? <ContentErrorState onRetry={() => void load()} /> : fileTypes === null ? (
          <div className="flex items-center justify-center h-32 text-muted-foreground">
            <Loader2 className="h-6 w-6 animate-spin" />
          </div>
        ) : (
          <>
            <FileTypesSection
              fileTypes={fileTypes}
              toggleFileType={toggleFileType}
            />
            <div className="flex justify-end">
              <Button
                onClick={handleSave}
                disabled={!hasChanged || saving}
                size="sm"
              >
                {saving ? (
                  <Loader2 className="h-3.5 w-3.5 mr-2 animate-spin" />
                ) : (
                  <Save className="h-3.5 w-3.5 mr-2" />
                )}
                {t("common.save")}
              </Button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
