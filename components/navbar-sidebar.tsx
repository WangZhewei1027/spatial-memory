"use client";

import Link from "next/link";
import { LogOut, Settings } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTranslation } from "react-i18next";
import {
  Drawer,
  DrawerClose,
  DrawerContent,
  DrawerFooter,
  DrawerTrigger,
} from "@/components/ui/drawer";
import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth/client";
import { useManageStore } from "@/app/manage/store";
import { useModuleLinks } from "@/components/use-module-links";
import { useDisplayName } from "@/hooks/useDisplayName";
import { displayAccount } from "@/lib/phone-email";

export function NavbarSidebar() {
  const { t } = useTranslation();
  // Better Auth 的 session store：登录 / 登出后自动更新
  const { data: session } = authClient.useSession();
  const user = session?.user ?? null;
  const name = useDisplayName(user);
  const router = useRouter();
  const reset = useManageStore((state) => state.reset);
  const moduleLinks = useModuleLinks(!!user);

  const handleLogout = async () => {
    await authClient.signOut();
    reset();
    router.refresh();
    router.push("/auth/login");
  };

  return (
    <Drawer>
      <DrawerTrigger asChild>
        <button
          className="-m-1.5 rounded-full p-1.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
          aria-label={t("account.userMenu")}
        >
          {user ? (
            <span className="h-8 w-8 rounded-full bg-primary text-primary-foreground flex items-center justify-center text-sm font-medium select-none">
              {(name || user.email || "?").charAt(0).toUpperCase()}
            </span>
          ) : (
            <span className="h-8 w-8 rounded-full border border-border bg-muted flex items-center justify-center text-muted-foreground">
              <svg
                className="h-4 w-4"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z"
                />
              </svg>
            </span>
          )}
        </button>
      </DrawerTrigger>
      <DrawerContent>
        <div className="px-5 pt-5 pb-2">
          {user ? (
            <div className="flex flex-col gap-5">
              {/* User info */}
              <div className="flex items-center gap-4">
                <span className="h-12 w-12 rounded-full bg-primary text-primary-foreground flex items-center justify-center text-lg font-semibold select-none flex-shrink-0">
                  {(name || user.email || "?").charAt(0).toUpperCase()}
                </span>
                <div className="min-w-0">
                  <p className="text-base font-semibold truncate leading-tight">
                    {name || displayAccount(user.email).split("@")[0] || t("account.defaultName")}
                  </p>
                  <p className="text-sm text-muted-foreground mt-1 truncate leading-tight">
                    {displayAccount(user.email)}
                  </p>
                </div>
              </div>
              {/* Module entries, gated by permission matrix */}
              {moduleLinks.length > 0 && (
                <div className="flex flex-col gap-2">
                  {moduleLinks.map(({ href, label, Icon }) => (
                    <DrawerClose asChild key={href}>
                      <Button
                        variant="outline"
                        className="w-full justify-start gap-2"
                        onClick={() => router.push(href)}
                      >
                        <Icon className="h-4 w-4" />
                        {label}
                      </Button>
                    </DrawerClose>
                  ))}
                </div>
              )}
              {/* Actions */}
              <div className="flex flex-col gap-2">
                <DrawerClose asChild>
                  <Button
                    variant="outline"
                    className="w-full justify-start gap-2"
                    onClick={() => router.push("/settings")}
                  >
                    <Settings className="h-4 w-4" />
                    {t("settings.title")}
                  </Button>
                </DrawerClose>
                <DrawerClose asChild>
                  <Button
                    variant="destructive"
                    className="w-full justify-start gap-2"
                    onClick={handleLogout}
                  >
                    <LogOut className="h-4 w-4" />
                    {t("account.logout")}
                  </Button>
                </DrawerClose>
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              <p className="text-sm text-muted-foreground">
                {t("account.signInPrompt")}
              </p>
              <DrawerClose asChild>
                <Button asChild className="w-full">
                  <Link href="/auth/login">{t("account.signIn")}</Link>
                </Button>
              </DrawerClose>
              <DrawerClose asChild>
                <Button asChild variant="outline" className="w-full">
                  <Link href="/auth/sign-up">{t("account.signUp")}</Link>
                </Button>
              </DrawerClose>
            </div>
          )}
        </div>
        <DrawerFooter>
          <DrawerClose asChild>
            <Button variant="outline">{t("common.close")}</Button>
          </DrawerClose>
        </DrawerFooter>
      </DrawerContent>
    </Drawer>
  );
}
