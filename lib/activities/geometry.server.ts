import "server-only";
import { sql } from "@/lib/db";
import type { ActivityLocation } from "./contracts";

export const locationSql = (point: ActivityLocation | null) => point ? sql<string>`ST_SetSRID(ST_MakePoint(${point.longitude}::float8, ${point.latitude}::float8), 4326)` : null;
export const locationOf = (row: { longitude: number | null; latitude: number | null }): ActivityLocation | null =>
  row.longitude === null || row.latitude === null ? null : { longitude: row.longitude, latitude: row.latitude };
