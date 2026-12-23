"use client";

import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Loader2 } from "lucide-react";
import { ContentErrorState } from "@/app/manage/content/ContentFeedback";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { CurrentOwnersList } from "./CurrentOwnersList";
import { AddOwnerCombobox, type SimpleUser } from "./AddOwnerCombobox";
import { useSetOwnerActions } from "./useSetOwnerActions";
import type { OrgData } from "../../types";

interface SetOwnerDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  org: OrgData;
  onSuccess: () => void;
}

export function SetOwnerDialog({
  open,
  onOpenChange,
  org,
  onSuccess,
}: SetOwnerDialogProps) {
  const { t } = useTranslation();
  const [allUsers, setAllUsers] = useState<SimpleUser[]>([]);
  const [fetchLoading, setFetchLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  const members = org.organization_member || [];
  const owners = members.filter((m) => m.role === "owner");

  const { loading, error, setError, setOwner, removeOwner } =
    useSetOwnerActions({
      org,
      members,
      onSuccess,
      onClose: () => onOpenChange(false),
    });

  const loadUsers = useCallback(async () => {
    setError("");
    setFailed(false);
    setFetchLoading(true);
    try {
      const response = await fetch("/api/users");
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      setAllUsers((await response.json()).data ?? []);
    } catch {
      setFailed(true);
    } finally {
      setFetchLoading(false);
    }
  }, [setError]);

  useEffect(() => {
    if (open) void loadUsers();
  }, [open, loadUsers]);

  const availableUsers = allUsers.filter(
    (u) => !owners.some((o) => o.user_id === u.user_id),
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[500px]">
        <DialogHeader>
          <DialogTitle>
            {t("superAdmin.orgs.setOwnerDialog.title")}
          </DialogTitle>
          <DialogDescription>
            {t("superAdmin.orgs.setOwnerDialog.description", { name: org.name })}
          </DialogDescription>
        </DialogHeader>

        {fetchLoading ? (
          <div className="flex items-center justify-center py-8">
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          </div>
        ) : failed ? (
          <ContentErrorState onRetry={() => void loadUsers()} />
        ) : (
          <div className="space-y-4">
            <CurrentOwnersList
              owners={owners}
              loading={loading}
              onRemove={removeOwner}
            />
            <AddOwnerCombobox
              availableUsers={availableUsers}
              loading={loading}
              onAdd={setOwner}
            />
            {error && (
              <div className="text-sm text-destructive bg-destructive/10 p-3 rounded-md">
                {error}
              </div>
            )}
          </div>
        )}

        <DialogFooter>
          <Button
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={loading}
          >
            {t("common.close")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
