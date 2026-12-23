"use client";

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Check, Loader2 } from "lucide-react";
import { AuthPasswordFields } from "@/components/auth-password-fields";
import { AuthPasswordInput } from "@/components/auth-password-input";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { formatAuthError } from "@/lib/auth/auth-error";
import { authClient } from "@/lib/auth/client";

/** The only way for an email account to change its password: recovery is SMS-only. */
export function PasswordCard() {
  const { t } = useTranslation();
  const [current, setCurrent] = useState("");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const edit = (set: (value: string) => void) => (value: string) => {
    set(value);
    setError(null);
    setSaved(false);
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (password.length < 8) return setError(t("auth.passwordTooShort"));
    if (password !== confirmation) return setError(t("auth.passwordsMustMatch"));
    if (password === current) return setError(t("settings.password.same"));
    setSaving(true);
    setError(null);
    try {
      const { error: failure } = await authClient.changePassword({
        currentPassword: current,
        newPassword: password,
        revokeOtherSessions: true,
      });
      if (failure) {
        setError(
          failure.code === "INVALID_PASSWORD"
            ? t("settings.password.wrong")
            : formatAuthError(t, failure),
        );
        return;
      }
      setCurrent("");
      setPassword("");
      setConfirmation("");
      setSaved(true);
    } catch (failure) {
      setError(formatAuthError(t, failure));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{t("settings.password.title")}</CardTitle>
        <CardDescription>{t("settings.password.description")}</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={submit} className="flex flex-col gap-5">
          <div className="grid gap-2">
            <Label htmlFor="current-password">{t("settings.password.current")}</Label>
            <AuthPasswordInput
              id="current-password"
              autoComplete="current-password"
              required
              value={current}
              onChange={(event) => edit(setCurrent)(event.target.value)}
            />
          </div>
          <AuthPasswordFields
            password={password}
            confirmation={confirmation}
            onPasswordChange={edit(setPassword)}
            onConfirmationChange={edit(setConfirmation)}
          />
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <div className="flex items-center gap-3">
            <Button type="submit" disabled={saving}>
              {saving && <Loader2 className="h-4 w-4 animate-spin" />}
              {t("settings.password.submit")}
            </Button>
            {saved && (
              <span role="status" className="flex items-center gap-1.5 text-sm text-success">
                <Check className="h-4 w-4" />
                {t("settings.password.saved")}
              </span>
            )}
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
