"use client";

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { AlertTriangle, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { localizeServerMessage } from "@/lib/errors/server-message";
import { deleteOrganization } from "../actions";

interface OrgDeleteDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  orgId: string;
  orgName: string;
  onDeleted: () => void;
}

export function OrgDeleteDialog({
  open,
  onOpenChange,
  orgId,
  orgName,
  onDeleted,
}: OrgDeleteDialogProps) {
  const { t } = useTranslation();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [typedName, setTypedName] = useState("");

  const handleOpenChange = (val: boolean) => {
    setError("");
    setTypedName("");
    onOpenChange(val);
  };

  const handleDelete = async () => {
    setLoading(true);
    setError("");
    const result = await deleteOrganization(orgId).catch(() => ({ error: t("errors.network") }));
    setLoading(false);
    if (result.error) {
      setError(await localizeServerMessage(result.error));
    } else {
      handleOpenChange(false);
      onDeleted();
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-[400px]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 text-destructive" />
            {t("superAdmin.orgs.deleteDialog.title")}
          </DialogTitle>
          <DialogDescription>
            {t("superAdmin.orgs.deleteDialog.description", { name: orgName })}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          <Label htmlFor="delete-team-name">{t("admin.settings.confirmDelete", { name: orgName })}</Label>
          <Input id="delete-team-name" value={typedName} onChange={(event) => setTypedName(event.target.value)} autoComplete="off" />
        </div>
        {error && (
          <div className="text-xs text-destructive bg-destructive/10 px-3 py-2 rounded">
            {error}
          </div>
        )}
        <DialogFooter>
          <Button
            variant="outline"
            size="sm"
            onClick={() => handleOpenChange(false)}
            disabled={loading}
          >
            {t("common.cancel")}
          </Button>
          <Button
            variant="destructive"
            size="sm"
            onClick={handleDelete}
            disabled={loading || typedName.trim() !== orgName.trim()}
          >
            {loading && <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />}
            {t("common.delete")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
