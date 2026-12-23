"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { create } from "zustand";
import { buildBreadcrumbItems } from "@/components/breadcrumb-routes";

const SITE = "Spatial Memory";

// Routes without a breadcrumb label of their own.
const TITLES: Record<string, string> = {
  "/auth/login": "pageTitles.login",
  "/auth/sign-up": "pageTitles.signUp",
  "/auth/forgot-password": "pageTitles.forgotPassword",
  "/auth/update-password": "pageTitles.updatePassword",
  "/instructions": "pageTitles.guide",
};

const useOpenDocument = create<{ name: string | null }>(() => ({ name: null }));

/** Names the browser tab after the open document instead of the route while mounted. */
export function usePageTitle(name?: string | null) {
  useEffect(() => {
    if (!name) return;
    useOpenDocument.setState({ name });
    return () => useOpenDocument.setState({ name: null });
  }, [name]);
}

/** Names the browser tab in the interface language. */
export function PageTitle() {
  const { t, i18n } = useTranslation();
  const pathname = usePathname();
  const crumbs = buildBreadcrumbItems(pathname, t, i18n.language);
  const route = crumbs.length > 1 ? crumbs[crumbs.length - 1].label : TITLES[pathname] ? t(TITLES[pathname]) : null;
  const name = useOpenDocument((state) => state.name) ?? route;
  const title = name ? `${name} · ${SITE}` : SITE;
  useEffect(() => {
    const apply = () => { if (document.title !== title) document.title = title; };
    apply();
    // Next inserts the static metadata title again whenever it refreshes the route.
    const observer = new MutationObserver(apply);
    observer.observe(document.head, { childList: true, subtree: true, characterData: true });
    return () => observer.disconnect();
  }, [title]);
  return null;
}
