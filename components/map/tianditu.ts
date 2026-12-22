// Search drives the camera only. Never use a result as a placement or a GPS fix.
export interface MapPlace {
  name: string;
  address: string;
  longitude: number;
  latitude: number;
  offset: number;
}

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown> : null;
}

function numbers(value: unknown, count: number) {
  if (typeof value !== "string") return null;
  const parts = value.trim().split(/\s*,\s*|\s+/);
  if (parts.length !== count || parts.some((part) => !part)) return null;
  const values = parts.map(Number);
  return values.every((n, i) => Number.isFinite(n) && Math.abs(n) <= (i % 2 ? 90 : 180))
    ? values : null;
}

function place(value: unknown, area: boolean): MapPlace | null {
  const entry = record(value);
  if (!entry || typeof entry.name !== "string" || !entry.name.trim()) return null;
  let point = numbers(entry.lonlat, 2);
  let offset = area ? 30000 : 600;
  const box = area && numbers(entry.bound, 4);
  if (box) {
    const [west, south, east, north] = box;
    if (west < east && south < north) {
      point ??= [(west + east) / 2, (south + north) / 2];
      // Show the surrounding district rather than zooming to a building.
      offset = Math.min(20000000, Math.max(1000, Math.max(east - west, north - south) * 150000));
    }
  }
  if (!point) return null;
  const address = typeof entry.address === "string" ? entry.address.trim() : "";
  return { name: entry.name.trim(), address, longitude: point[0], latitude: point[1], offset };
}

export function parsePlaces(value: unknown): MapPlace[] {
  const data = record(value);
  const status = record(data?.status);
  if (!data || (data.status !== undefined && String(status?.infocode) !== "1000") ||
      (!status && !Array.isArray(data.pois) && !data.area && data.count == null)) {
    throw new Error("Invalid Tianditu response");
  }
  const results: MapPlace[] = [];
  const areas = Array.isArray(data.area) ? data.area : [data.area];
  const pois = Array.isArray(data.pois) ? data.pois : [];
  for (const entry of areas) {
    const result = place(entry, true);
    if (result) results.push(result);
  }
  for (const entry of pois) {
    const result = place(entry, false);
    if (result) results.push(result);
  }
  return results.slice(0, 10);
}

export async function searchPlaces(query: string, key: string, signal: AbortSignal) {
  const url = new URL("https://api.tianditu.gov.cn/v2/search");
  url.searchParams.set("type", "query");
  url.searchParams.set("tk", key);
  url.searchParams.set("postStr", JSON.stringify({
    keyWord: query.trim(), queryType: "1", start: "0", count: "10",
    level: "12", mapBound: "-180,-90,180,90",
  }));
  const response = await fetch(url, { signal, cache: "no-store", credentials: "omit" });
  if (!response.ok) throw new Error("Tianditu search unavailable");
  return parsePlaces(await response.json());
}
