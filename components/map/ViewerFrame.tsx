"use client";

import type { RefObject } from "react";
import { MapTools } from "./MapTools";

const mapKey = process.env.NEXT_PUBLIC_TIANDITU_KEY?.trim();

interface ViewerFrameProps {
  iframeRef: RefObject<HTMLIFrameElement | null>;
  title?: string;
  organizationId?: string;
  searchScope?: string | null;
}

// The viewer is a static page; it learns where the Cesium build / 3D tiles
// live from its query string. Keep the optional browser key out of server logs.
// See public/js/viewer/src/utils/config.js.
function viewerSrc(organizationId?: string): string {
  const params = new URLSearchParams();
  if (organizationId) params.set("organizationId", organizationId);
  const media = process.env.NEXT_PUBLIC_MEDIA_BASE_URL;
  if (media) params.set("media", media);
  const query = params.toString();
  const fragment = mapKey ? `#tdt=${encodeURIComponent(mapKey)}` : "";
  return `/js/viewer/index.html${query ? `?${query}` : ""}${fragment}`;
}

export function ViewerFrame({ iframeRef, title = "3D Viewer", organizationId, searchScope }: ViewerFrameProps) {
  return (
    <div className="relative h-full w-full">
      <iframe
        ref={iframeRef}
        src={viewerSrc(organizationId)}
        className="w-full h-full border-0"
        title={title}
      />
      {mapKey && <MapTools iframeRef={iframeRef} mapKey={mapKey} searchScope={searchScope} />}
    </div>
  );
}
