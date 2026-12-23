"use client";

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Loader2, Building2 } from "lucide-react";
import { Card } from "@/components/ui/card";
import { OrgList } from "./components/OrgList";
import { OrgDetailPanel } from "./components/OrgDetailPanel";
import { CreateOrgDialog } from "./components/CreateOrgDialog";
import { useOrganizations } from "./hooks/useOrganizations";
import type { OrgData } from "./types";
import { Text } from "@/components/ui/typography";
import { ContentErrorState } from "@/app/manage/content";

export default function OrganizationsPage() {
  const { t } = useTranslation();
  const { organizations, loading, failed, fetchOrgs } = useOrganizations();
  const [selectedOrg, setSelectedOrg] = useState<OrgData | null>(null);

  const handleSelectOrg = (org: OrgData) => {
    setSelectedOrg((prev) => (prev?.id === org.id ? null : org));
  };

  const handleSuccess = () => {
    fetchOrgs().then((orgs) => {
      setSelectedOrg((prev) => {
        if (!prev) return null;
        return orgs.find((o) => o.id === prev.id) ?? null;
      });
    });
  };

  const handleDeleted = () => {
    setSelectedOrg(null);
    fetchOrgs();
  };

  if (loading) {
    return (
      <div className="p-6 lg:p-8">
        <div className="flex items-center justify-center h-64">
          <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
        </div>
      </div>
    );
  }

  if (failed) return <ContentErrorState headingAs="h2" onRetry={() => void fetchOrgs()} />;

  return (
    <div className="p-6 lg:p-8">
      {/* Header */}
      <div className="mb-8">
        <div className="flex items-center justify-between">
          <div>
            <div className="flex items-center gap-3 mb-2">
              <Building2 className="h-7 w-7" />
              <Text as="h1" variant="headingLg" fontWeight="bold">
                {t("superAdmin.orgs.title")}
              </Text>
            </div>
            <p className="text-muted-foreground">
              {t("superAdmin.orgs.description")}
            </p>
          </div>
          <div className="flex items-center gap-4">
            <CreateOrgDialog onSuccess={handleSuccess} />
            <div className="text-right">
              <p className="text-2xl font-bold">{organizations.length}</p>
              <p className="text-sm text-muted-foreground">
                {t("superAdmin.orgs.totalOrgs")}
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Content: grid + detail panel */}
      <div className="flex gap-6 items-start">
        <div className="flex-1 min-w-0">
          <OrgList
            organizations={organizations}
            selectedOrgId={selectedOrg?.id}
            onSelectOrg={handleSelectOrg}
          />
          {!selectedOrg && organizations.length > 0 && (
            <p className="text-sm text-muted-foreground text-center mt-8">
              {t("superAdmin.orgs.selectOrgHint")}
            </p>
          )}
        </div>

        {selectedOrg && (
          <div className="w-80 flex-shrink-0 sticky top-6">
            <Card className="p-5">
              <OrgDetailPanel
                key={selectedOrg.id}
                org={selectedOrg}
                onClose={() => setSelectedOrg(null)}
                onSuccess={handleSuccess}
                onDeleted={handleDeleted}
              />
            </Card>
          </div>
        )}
      </div>
    </div>
  );
}
