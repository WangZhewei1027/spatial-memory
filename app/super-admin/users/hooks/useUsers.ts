import { useCallback, useEffect, useState } from "react";
import type { UserData } from "../types";

async function load<T>(url: string): Promise<T> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

export function useUsers() {
  const [users, setUsers] = useState<UserData[]>([]);
  const [currentUserId, setCurrentUserId] = useState("");
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  const refetch = useCallback(async () => {
    try {
      // The signed-in admin's id decides which rows can be changed, so the two load together.
      const [role, list] = await Promise.all([
        load<{ userId?: string }>("/api/auth/role"),
        load<{ data: UserData[] }>("/api/users"),
      ]);
      setCurrentUserId(role.userId ?? "");
      setUsers(list.data);
      setFailed(false);
    } catch (error) {
      console.error("Loading users failed:", error);
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void refetch(); }, [refetch]);

  return { users, currentUserId, loading, failed, refetch };
}
