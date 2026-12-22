"use client";

import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import { Loader2, MapPin, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Text } from "@/components/ui/typography";
import { cn } from "@/lib/utils";
import { type MapPlace, searchPlaces } from "./tianditu";

type Mode = "street" | "satellite";
type SearchState = "loading" | "error" | MapPlace[] | null;

function PlaceSearch({ mapKey, onFocus }: { mapKey: string; onFocus: (place: MapPlace) => void }) {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchState>(null);
  const request = useRef<AbortController | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => () => request.current?.abort(), []);

  const close = () => {
    request.current?.abort();
    request.current = null;
    setResults(null);
  };
  const search = async () => {
    if (!query.trim() || results === "loading") return;
    input.current?.focus();
    const controller = new AbortController();
    request.current = controller;
    setResults("loading");
    const timeout = window.setTimeout(() => controller.abort(), 8000);
    try {
      const places = await searchPlaces(query, mapKey, controller.signal);
      if (request.current === controller) setResults(places);
    } catch {
      if (request.current === controller) setResults("error");
    } finally {
      window.clearTimeout(timeout);
    }
  };
  const choose = (place: MapPlace) => {
    close();
    setQuery(place.name);
    input.current?.blur();
    onFocus(place);
  };

  return (
    <div className="pointer-events-auto min-w-0 flex-1" role="search"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) close();
      }}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === "Escape") {
          event.stopPropagation();
          close();
          input.current?.focus();
        }
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          const buttons = Array.from(list.current?.querySelectorAll("button") ?? []);
          if (!buttons.length) return;
          event.preventDefault();
          const index = buttons.findIndex((button) => button === event.target);
          const next = event.key === "ArrowDown" ? index + 1 : index - 1;
          if (next < 0 || next >= buttons.length) input.current?.focus();
          else buttons[next].focus();
        }
      }}>
      <div className="flex items-center rounded-lg border bg-background p-0.5 shadow-md focus-within:ring-2 focus-within:ring-ring">
        <Input ref={input} type="text" enterKeyHint="search" autoComplete="off" maxLength={100}
          className="min-w-0 flex-1 border-0 px-2 shadow-none focus-visible:ring-0"
          value={query} placeholder={t("mapTools.placeholder")} aria-label={t("mapTools.search")}
          onChange={(event) => { close(); setQuery(event.target.value); }}
          onKeyDown={(event) => {
            if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
            event.preventDefault();
            if (Array.isArray(results) && results.length) choose(results[0]);
            else void search();
          }} />
        {query && <Button type="button" size="icon" variant="ghost" className="w-7" aria-label={t("mapTools.clear")}
          onClick={() => { close(); setQuery(""); input.current?.focus(); }}><X aria-hidden /></Button>}
        <Button type="button" size="icon" variant="ghost" aria-label={t("common.search")}
          aria-disabled={!query.trim() || results === "loading"} onClick={() => void search()}>
          {results === "loading" ? <Loader2 aria-hidden className="animate-spin motion-reduce:animate-none" /> : <Search aria-hidden />}
        </Button>
      </div>
      {results !== null && (
        <div ref={list} className="absolute inset-x-0 top-12 max-h-[calc(100%-3.5rem)] max-w-sm overflow-y-auto overscroll-contain rounded-lg border bg-popover p-1 text-popover-foreground shadow-lg"
          onMouseDown={(event) => event.preventDefault()}
          aria-live="polite">
          {Array.isArray(results) && results.length > 0 ? results.map((place, index) => (
            <Button key={index} type="button" variant="ghost" className="h-auto min-h-12 w-full justify-start px-2 py-2 text-left"
              onClick={() => choose(place)}>
              <MapPin aria-hidden />
              <span className="min-w-0">
                <span className="block truncate" title={place.name}>{place.name}</span>
                {place.address && <span className="block truncate text-xs font-normal text-muted-foreground" title={place.address}>{place.address}</span>}
              </span>
            </Button>
          )) : (
            <Text as="p" variant="bodySm" className="px-2 py-2" tone={results === "error" ? "critical" : "subdued"}>
              {t(results === "loading" ? "common.loading" : results === "error" ? "mapTools.failed" : "mapTools.empty")}
            </Text>
          )}
        </div>
      )}
    </div>
  );
}

interface MapToolsProps {
  iframeRef: RefObject<HTMLIFrameElement | null>;
  mapKey: string;
  searchScope?: string | null;
}

export function MapTools({ iframeRef, mapKey, searchScope }: MapToolsProps) {
  const { t } = useTranslation();
  const [mode, setMode] = useState<Mode>("street");
  const [ready, setReady] = useState(false);
  const [region, setRegion] = useState<"local" | "mixed" | "world">("world");
  const [denied, setDenied] = useState(false);
  const post = useCallback((type: "SET_BASE_MAP" | "FOCUS_LOCATION", payload: object) => {
    iframeRef.current?.contentWindow?.postMessage({ source: "manage", version: 1, type, payload }, window.location.origin);
  }, [iframeRef]);

  useEffect(() => {
    // The viewer can reload itself after a WebGL context loss.
    let initialize: number | undefined;
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin || event.source !== iframeRef.current?.contentWindow ||
          event.data?.source !== "viewer" || event.data.version !== 1) return;
      if (event.data.type === "VIEWER_READY") {
        setDenied(false);
        setReady(true);
        // Let the other VIEWER_READY listeners post the team center and
        // pending focus first, even if this listener was registered first.
        window.clearTimeout(initialize);
        initialize = window.setTimeout(() => post("SET_BASE_MAP", { mode }), 0);
      } else if (event.data.type === "BASE_MAP_REGION") {
        setDenied(false);
        const { domestic, mixed } = event.data.payload ?? {};
        setRegion(domestic ? "local" : mixed ? "mixed" : "world");
      } else if (event.data.type === "BASE_MAP_ERROR" && event.data.payload?.mode === mode) {
        setDenied(true);
      }
    };
    window.addEventListener("message", onMessage);
    return () => {
      window.clearTimeout(initialize);
      window.removeEventListener("message", onMessage);
    };
  }, [iframeRef, mode, post]);

  if (!ready || region === "world") return null;
  const switchMap = (option: Mode) => {
    setDenied(false);
    setMode(option);
    post("SET_BASE_MAP", { mode: option });
  };
  return (
    <div className="pointer-events-none absolute inset-2 z-10 flex items-start justify-between gap-2" data-map-tools>
      <div className={cn("flex min-w-0 max-w-sm flex-1", region === "mixed" && "mr-24")}>
        <PlaceSearch key={searchScope} mapKey={mapKey}
          onFocus={({ longitude, latitude, offset }) => post("FOCUS_LOCATION", { longitude, latitude, offset })} />
      </div>
      {region === "local" && denied && (
        <Button size="sm" type="button" variant="outline" className="pointer-events-auto shrink-0 shadow-md"
          title={t("mapTools.denied")} onClick={() => switchMap(mode)}>
          {t("mapTools.retry")}
        </Button>
      )}
      {region === "local" && !denied && (
        <div role="group" aria-label={t("mapTools.layer")} className="pointer-events-auto flex shrink-0 rounded-lg border bg-background p-0.5 shadow-md">
          {(["street", "satellite"] as const).map((option) => (
            <Button key={option} type="button" size="sm" className="h-9 px-2" aria-pressed={mode === option}
              variant={mode === option ? "default" : "ghost"}
              onClick={() => switchMap(option)}>
              {t(`mapTools.${option}`)}
            </Button>
          ))}
        </div>
      )}
    </div>
  );
}
