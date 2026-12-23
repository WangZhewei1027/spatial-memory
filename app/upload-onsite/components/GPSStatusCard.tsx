import { Card } from "@/components/ui/card";
import { Text } from "@/components/ui/typography";
import { cn } from "@/lib/utils";
import { AlertCircle, Loader2, MapPin } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { GPSError } from "../hooks/useGPS";

interface GPSPosition {
  latitude: number;
  longitude: number;
  altitude: number | null;
  accuracy: number;
  timestamp: number;
}

interface GPSStatusCardProps {
  gpsPosition: GPSPosition | null;
  gpsError: GPSError | null;
  gpsLoading: boolean;
  /** Optional footer, e.g. the explicit location confirmation of the path. */
  children?: ReactNode;
}

export function GPSStatusCard({
  gpsPosition,
  gpsError,
  gpsLoading,
  children,
}: GPSStatusCardProps) {
  const { t } = useTranslation();

  const ready = !!gpsPosition && !gpsError;
  const state = gpsError ? "error" : ready ? "ready" : "loading";

  const tone = {
    ready: {
      ring: "bg-success/15 text-success",
      dot: "bg-success",
    },
    loading: {
      ring: "bg-warning/15 text-warning",
      dot: "bg-warning",
    },
    error: {
      ring: "bg-destructive/10 text-destructive",
      dot: "bg-destructive",
    },
  }[state];

  return (
    <Card className="space-y-3 p-4">
      <div className="flex items-center gap-2">
        <MapPin className="h-4 w-4 text-muted-foreground" />
        <Text as="h2" variant="bodySm" fontWeight="medium">{t("onsite.gpsStatus")}</Text>
      </div>

      <div className="flex items-center gap-3">
        <div
          className={cn(
            "flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full",
            tone.ring,
          )}
        >
          {gpsLoading && !gpsPosition ? (
            <Loader2 className="h-5 w-5 animate-spin" />
          ) : gpsError ? (
            <AlertCircle className="h-5 w-5" />
          ) : (
            <MapPin className="h-5 w-5" />
          )}
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span
              className={cn(
                "h-2 w-2 flex-shrink-0 rounded-full",
                tone.dot,
                ready && "animate-pulse",
              )}
            />
            <span className="text-sm font-medium">
              {gpsError
                ? t(`onsite.gpsErrors.${gpsError}`)
                : ready
                  ? `${gpsPosition.latitude.toFixed(5)}, ${gpsPosition.longitude.toFixed(5)}`
                  : t("onsite.gettingLocation")}
            </span>
          </div>

          {ready && (
            <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
              <span>
                {t("onsite.accuracy")}±{gpsPosition.accuracy.toFixed(0)}m
              </span>
              {gpsPosition.altitude !== null && (
                <span>
                  {t("onsite.altitude")}
                  {gpsPosition.altitude.toFixed(0)}m
                </span>
              )}
            </div>
          )}
        </div>
      </div>
      {children}
    </Card>
  );
}
