import { useEffect, useState } from "react";
import type { OrgData } from "../types";

export function useOrganizations() {
  const [organizations, setOrganizations] = useState<OrgData[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  const fetchOrgs = async (): Promise<OrgData[]> => {
    try {
      const res = await fetch("/api/admin/organizations");
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      setOrganizations(data.data);
      setFailed(false);
      return data.data;
    } catch (error) {
      console.error("Fetch orgs failed:", error);
      setFailed(true);
    } finally {
      setLoading(false);
    }
    return [];
  };

  useEffect(() => {
    fetchOrgs();
  }, []);

  return { organizations, loading, failed, fetchOrgs };
}
