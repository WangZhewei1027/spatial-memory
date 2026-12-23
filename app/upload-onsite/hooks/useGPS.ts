import { useState, useEffect } from "react";

export interface GPSPosition {
  latitude: number;
  longitude: number;
  altitude: number | null;
  accuracy: number;
  timestamp: number;
}

/** Key under `onsite.gpsErrors`. */
export type GPSError = "unsupported" | "denied" | "unavailable" | "timeout";

export function useGPS() {
  const [gpsPosition, setGpsPosition] = useState<GPSPosition | null>(null);
  const [gpsError, setGpsError] = useState<GPSError | null>(null);
  const [gpsLoading, setGpsLoading] = useState(true);

  useEffect(() => {
    if (!navigator.geolocation) {
      setGpsError("unsupported");
      setGpsLoading(false);
      return;
    }

    const watchId = navigator.geolocation.watchPosition(
      (position) => {
        setGpsPosition({
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          altitude: position.coords.altitude,
          accuracy: position.coords.accuracy,
          timestamp: position.timestamp,
        });
        setGpsError(null);
        setGpsLoading(false);
      },
      (error) => {
        setGpsError(
          error.code === error.PERMISSION_DENIED ? "denied"
            : error.code === error.TIMEOUT ? "timeout"
              : "unavailable",
        );
        setGpsLoading(false);
      },
      {
        enableHighAccuracy: true,
        timeout: 10000,
        maximumAge: 0,
      }
    );

    return () => {
      navigator.geolocation.clearWatch(watchId);
    };
  }, []);

  return { gpsPosition, gpsError, gpsLoading };
}
