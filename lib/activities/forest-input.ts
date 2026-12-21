import { invalid } from "@/lib/content-model/errors";
import { optionalString, rejectUnknown, requireEnum, requireInt, requireNumber, requireRecord, requireString } from "@/lib/content-model/input";
import { DEFAULT_FOREST_CONFIG, FOREST_SPECIES, type ForestPointConfig } from "./contracts";

function forestDate(value: unknown, name: string) {
  const raw = requireString(value, name, { max: 40 });
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d{1,3})?)?(Z|[+-]\d\d:\d\d)$/.test(raw) || !Number.isFinite(Date.parse(raw))) {
    throw invalid("日期必须包含有效的时间和时区");
  }
  return new Date(raw).toISOString();
}

export function parseForestConfig(value: unknown, source: "stored" | "input" = "stored") {
  const body = requireRecord(value, "config");
  const fields = [...Object.keys(DEFAULT_FOREST_CONFIG), "ceremonyStart", "ceremonyEnd"];
  // Older activities may still contain these keys. Never emit or accept them on new writes.
  if (source === "stored") fields.push("initialSeeds", "repliesPerSeed");
  rejectUnknown(body, fields, "config");
  const number = (key: keyof typeof DEFAULT_FOREST_CONFIG, min: number, max: number) =>
    body[key] === undefined ? DEFAULT_FOREST_CONFIG[key] : requireInt(body[key], key, min, max);
  const start = body.ceremonyStart === undefined ? undefined : forestDate(body.ceremonyStart, "ceremonyStart");
  const end = body.ceremonyEnd === undefined ? undefined : forestDate(body.ceremonyEnd, "ceremonyEnd");
  if (!!start !== !!end || (start && end && end <= start)) throw invalid("请设置完整的典礼时间段，结束时间必须晚于开始时间");
  return {
    maxLength: number("maxLength", 1, 500), wiltDays: number("wiltDays", 1, 365),
    plantRadiusMeters: number("plantRadiusMeters", 5, 100), maxAccuracyMeters: number("maxAccuracyMeters", 1, 50),
    ...(start && end ? { ceremonyStart: start, ceremonyEnd: end } : {}),
  };
}

function forestTopic(body: Record<string, unknown>) {
  const species = requireEnum(body.species, "species", FOREST_SPECIES);
  const title = requireString(body.title, "title", { max: 60 });
  const hook = optionalString(body.hook, "hook", { max: 140 }) ?? null;
  if (species === "question" && !hook) throw invalid("问题树需要一个引导问题");
  return { species, title, hook };
}

export function parseForestOffset(value: unknown) {
  if (value === undefined) return null;
  const body = requireRecord(value, "ar_offset");
  rejectUnknown(body, ["east", "north"], "ar_offset");
  return {
    east: requireNumber(body.east, "ar_offset.east", -100, 100),
    north: requireNumber(body.north, "ar_offset.north", -100, 100),
  };
}

export function parseForestPoint(value: unknown): ForestPointConfig {
  const body = requireRecord(value, "forest");
  rejectUnknown(body, ["zone", "capacity", "radiusMeters", "starter"], "forest");
  const zone = requireEnum(body.zone, "zone", ["plant", "observe", "forbid"]);
  const starter = body.starter == null ? null : requireRecord(body.starter, "starter");
  if (starter) {
    rejectUnknown(starter, ["species", "title", "hook"], "starter");
    if (zone !== "plant") throw invalid("只有可种点能设置预置树");
  }
  return {
    zone, capacity: body.capacity === undefined ? 5 : requireInt(body.capacity, "capacity", 1, 50),
    radiusMeters: body.radiusMeters === undefined ? 30 : requireInt(body.radiusMeters, "radiusMeters", 5, 200),
    starter: starter && forestTopic(starter),
  };
}
