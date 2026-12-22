"use client";

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { MapPin } from "lucide-react";
import { Button } from "@/components/ui/button";
import { LocationMap } from "@/components/map/LocationMap";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SectionHeader } from "./SectionHeader";
import { Text } from "@/components/ui/typography";

interface MapCenterSectionProps {
  lat: string;
  setLat: (v: string) => void;
  lng: string;
  setLng: (v: string) => void;
}

export function MapCenterSection({
  lat,
  setLat,
  lng,
  setLng,
}: MapCenterSectionProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const title = t("superAdmin.orgs.section.mapCenter");
  const location = lat.trim() && lng.trim() ? { latitude: Number(lat), longitude: Number(lng) } : null;

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <SectionHeader icon={MapPin} label={title} />
        <Button type="button" size="sm" variant="outline" aria-expanded={open} onClick={() => setOpen(!open)}>
          {t(open ? "mapTools.hide" : "mapTools.pick")}
        </Button>
      </div>
      {open && (
        <>
          <LocationMap title={title} selectedId="center" disabled={false}
            markers={[{ id: "center", name: title, location }]} onSelect={() => {}}
            onLocationChange={(_, point) => {
              setLat(String(point.latitude));
              setLng(String(point.longitude));
            }} />
          <Text as="p" variant="bodySm" tone="subdued">{t("mapTools.centerHint")}</Text>
        </>
      )}
      <div className="grid grid-cols-2 gap-2">
        <div className="space-y-1.5">
          <Label htmlFor="org-lat" className="text-xs text-muted-foreground">
            {t("superAdmin.orgs.mapCenter.lat", "Latitude")}
          </Label>
          <Input
            id="org-lat"
            type="number"
            step="any"
            value={lat}
            onChange={(e) => setLat(e.target.value)}
            placeholder="31.2304"
            className="h-8 text-sm"
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="org-lng" className="text-xs text-muted-foreground">
            {t("superAdmin.orgs.mapCenter.lng", "Longitude")}
          </Label>
          <Input
            id="org-lng"
            type="number"
            step="any"
            value={lng}
            onChange={(e) => setLng(e.target.value)}
            placeholder="121.4737"
            className="h-8 text-sm"
          />
        </div>
      </div>
      {(lat || lng) && (
        <Text as="p" variant="bodySm" tone="subdued">
          {lat && lng
            ? `${lat}, ${lng}`
            : t(
                "superAdmin.orgs.mapCenter.incomplete",
                "Both lat and lng are required",
              )}
        </Text>
      )}
    </section>
  );
}
