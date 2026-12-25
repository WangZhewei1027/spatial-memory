"use client";
import { useCallback } from "react";
import { useTranslation } from "react-i18next";
import { getOrCreateSceneQRCode } from "@/app/manage/actions/wechat-qr";
import { WeChatQrButton } from "./wechat-qr-button";
import { useWeChatQrEnvironment } from "@/hooks/use-wechat-qr-environment";
export function SceneQrButton({ sceneId, dirty = false, portalContainer }: { sceneId: string; dirty?: boolean; portalContainer?: HTMLElement | null }) {
  const { t } = useTranslation();
  const [environment] = useWeChatQrEnvironment();
  const load = useCallback(() => getOrCreateSceneQRCode(sceneId, environment), [sceneId, environment]);
  const version = t(`admin.settings.wechatQr.versions.${environment}`);
  return <WeChatQrButton key={`${sceneId}:${environment}`} portalContainer={portalContainer} label={t("sceneEditor.qrButton")} title={t("sceneEditor.qrTitle")} description={`${t("admin.settings.wechatQr.currentVersion", { version })} ${t(dirty ? "sceneEditor.qrUnsaved" : "sceneEditor.qrHint")}`} plainDescription={t(dirty ? "sceneEditor.qrUnsaved" : "sceneEditor.qrHint")} load={load} />;
}
