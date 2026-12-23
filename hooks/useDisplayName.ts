"use client";

import { useEffect, useState } from "react";
import type { SessionUser } from "@/lib/auth/client";

const RENAMED = "sm:display-name";

/** Called after the settings page saves, so open menus show the new name at once. */
export function announceDisplayName(name: string) {
  window.dispatchEvent(new CustomEvent(RENAMED, { detail: name }));
}

/** The name from the user's profile; the session only knows the one given at sign-up. */
export function useDisplayName(user: SessionUser | null): string | null {
  const userId = user?.id ?? null;
  const [profile, setProfile] = useState<{ userId: string; name: string | null } | null>(null);

  useEffect(() => {
    if (!userId) return;
    let active = true;
    fetch("/api/users/me")
      .then((response) => (response.ok ? response.json() : null))
      .then((body) => {
        if (active && body) setProfile({ userId, name: body.data?.name ?? null });
      })
      .catch(() => {});
    const rename = (event: Event) => setProfile({ userId, name: (event as CustomEvent<string>).detail });
    window.addEventListener(RENAMED, rename);
    return () => {
      active = false;
      window.removeEventListener(RENAMED, rename);
    };
  }, [userId]);

  return (profile?.userId === userId ? profile?.name?.trim() : null) || user?.name || null;
}
