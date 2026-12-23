import { useState } from "react";
import { useTranslation } from "react-i18next";
import { fetchJson } from "@/lib/fetch-json";
import type { OrgData, MemberData } from "../../types";

interface UseSetOwnerActionsOptions {
  org: OrgData;
  members: MemberData[];
  onSuccess: () => void;
  onClose: () => void;
}

export function useSetOwnerActions({
  org,
  members,
  onSuccess,
  onClose,
}: UseSetOwnerActionsOptions) {
  const { t } = useTranslation();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const setOwner = async (selectedUserId: string) => {
    if (!selectedUserId) return;
    setError("");
    setLoading(true);

    try {
      const existingMember = members.find((m) => m.user_id === selectedUserId);

      if (existingMember) {
        await fetchJson(`/api/organizations/${org.id}/members`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            member_id: existingMember.id,
            role: "owner",
          }),
        });
      } else {
        await fetchJson(`/api/organizations/${org.id}/members`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            user_id: selectedUserId,
            role: "owner",
          }),
        });
      }

      onSuccess();
      onClose();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : t("common.updateFailed"),
      );
    } finally {
      setLoading(false);
    }
  };

  const removeOwner = async (memberId: string) => {
    setError("");
    setLoading(true);

    try {
      await fetchJson(`/api/organizations/${org.id}/members`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          member_id: memberId,
          role: "member",
        }),
      });

      onSuccess();
      onClose();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : t("common.updateFailed"),
      );
    } finally {
      setLoading(false);
    }
  };

  return { loading, error, setError, setOwner, removeOwner };
}
