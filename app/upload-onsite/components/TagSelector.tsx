"use client";

import { useState, useEffect, useCallback } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Plus, X, Loader2, Tag } from "lucide-react";
import { getReadableTextColor } from "@/app/manage/components/AssetEditor/fields/tagColors";
import { fetchJson } from "@/lib/fetch-json";
import { Text } from "@/components/ui/typography";

interface TagData {
  id: string;
  name: string;
  color: string;
  workspace_id: string;
}

interface TagSelectorProps {
  workspaceId: string | null;
  selectedTagIds: string[];
  onTagIdsChange: (tagIds: string[]) => void;
}

export function TagSelector({
  workspaceId,
  selectedTagIds,
  onTagIdsChange,
}: TagSelectorProps) {
  const { t } = useTranslation();
  const [tags, setTags] = useState<TagData[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [showCreateDialog, setShowCreateDialog] = useState(false);
  const [newTagName, setNewTagName] = useState("");
  const [newTagColor, setNewTagColor] = useState("#808080");
  const [isSaving, setIsSaving] = useState(false);

  // 加载工作空间的所有标签
  const loadTags = useCallback(async () => {
    setTags([]);
    setFailed(false);
    if (!workspaceId) return;
    setIsLoading(true);
    try {
      const response = await fetch(`/api/tags?workspace_id=${workspaceId}`);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = await response.json();
      setTags(data.tags || []);
    } catch {
      setFailed(true);
    } finally {
      setIsLoading(false);
    }
  }, [workspaceId]);

  useEffect(() => {
    loadTags();
  }, [loadTags]);

  // 创建新标签
  const handleCreateTag = async () => {
    if (!newTagName.trim() || isSaving) return;

    setIsSaving(true);
    try {
      const data = await fetchJson<{ tag: TagData }>("/api/tags", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: newTagName.trim(),
          color: newTagColor,
          workspace_id: workspaceId,
        }),
      });

      setTags([...tags, data.tag]);
      setShowCreateDialog(false);
      setNewTagName("");
      setNewTagColor("#808080");
      // 自动选中新创建的标签
      onTagIdsChange([...selectedTagIds, data.tag.id]);
    } catch {
      // fetchJson 已弹 toast
    } finally {
      setIsSaving(false);
    }
  };

  // 切换标签选中状态
  const toggleTag = (tagId: string) => {
    if (selectedTagIds.includes(tagId)) {
      onTagIdsChange(selectedTagIds.filter((id) => id !== tagId));
    } else {
      onTagIdsChange([...selectedTagIds, tagId]);
    }
  };

  return (
    <>
      {/* 创建标签对话框 */}
      <Dialog open={showCreateDialog} onOpenChange={setShowCreateDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("onsite.tags.createTitle")}</DialogTitle>
            <DialogDescription>
              {t("onsite.tags.createDescription")}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label htmlFor="tag-name">{t("onsite.tags.tagName")}</Label>
              <Input
                id="tag-name"
                value={newTagName}
                onChange={(e) => setNewTagName(e.target.value)}
                placeholder={t("onsite.tags.tagNamePlaceholder")}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    handleCreateTag();
                  }
                }}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="tag-color">{t("onsite.tags.tagColor")}</Label>
              <div className="flex items-center gap-2">
                <input
                  id="tag-color"
                  type="color"
                  value={newTagColor}
                  onChange={(e) => setNewTagColor(e.target.value)}
                  className="h-10 w-20 rounded border border-input cursor-pointer"
                />
                <Badge style={{ backgroundColor: newTagColor, color: getReadableTextColor(newTagColor) }}>
                  {newTagName || t("onsite.tags.preview")}
                </Badge>
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setShowCreateDialog(false);
                setNewTagName("");
                setNewTagColor("#808080");
              }}
              disabled={isSaving}
            >
              {t("common.cancel")}
            </Button>
            <Button
              onClick={handleCreateTag}
              disabled={!newTagName.trim() || isSaving}
            >
              {isSaving ? (
                <>
                  <Loader2 className="h-4 w-4 mr-1 animate-spin" />
                  {t("onsite.tags.creating")}
                </>
              ) : (
                t("common.create")
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 标签选择器 */}
      <Card className="space-y-3 p-4">
        <div className="flex items-center justify-between">
          <Text as="h2" variant="bodySm" fontWeight="medium" className="flex items-center gap-2">
            <Tag className="h-4 w-4 text-muted-foreground" />
            {t("onsite.tags.title")}
          </Text>
          {workspaceId && (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setNewTagName("");
                setNewTagColor("#808080");
                setShowCreateDialog(true);
              }}
              className="h-7 text-xs"
            >
              <Plus className="h-3 w-3 mr-1" />
              {t("onsite.tags.createNew")}
            </Button>
          )}
        </div>

        <div>
          {isLoading ? (
            <div className="flex flex-wrap gap-2">
              <Skeleton className="h-6 w-16 rounded-full" />
              <Skeleton className="h-6 w-20 rounded-full" />
              <Skeleton className="h-6 w-24 rounded-full" />
              <Skeleton className="h-6 w-16 rounded-full" />
              <Skeleton className="h-6 w-20 rounded-full" />
            </div>
          ) : failed ? (
            <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
              {t("assetEditor.tags.loadFailed")}
              <Button size="sm" variant="outline" onClick={() => void loadTags()}>
                {t("contentModel.action.retry")}
              </Button>
            </div>
          ) : tags.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {t(workspaceId ? "onsite.tags.noTagsAvailable" : "onsite.tags.chooseCollection")}
            </p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {tags.map((tag) => {
                const isSelected = selectedTagIds.includes(tag.id);
                return (
                  <button
                    key={tag.id}
                    type="button"
                    aria-pressed={isSelected}
                    style={{
                      backgroundColor: isSelected ? tag.color : "transparent",
                      borderColor: tag.color,
                      color: isSelected ? getReadableTextColor(tag.color) : undefined,
                    }}
                    className="inline-flex min-h-8 items-center rounded-full border-2 px-3 text-xs font-medium transition-opacity hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    onClick={() => toggleTag(tag.id)}
                  >
                    {tag.name}
                    {isSelected && <X className="h-3 w-3 ml-1" aria-hidden />}
                  </button>
                );
              })}
            </div>
          )}

          {/* 已选中的标签提示 */}
          {selectedTagIds.length > 0 && (
            <p className="text-xs text-muted-foreground mt-2">
              {t("onsite.tags.selectedCount", { count: selectedTagIds.length })}
            </p>
          )}
        </div>
      </Card>
    </>
  );
}
