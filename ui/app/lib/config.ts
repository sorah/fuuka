import { useCallback, useState } from "react";

export type SoloMode = "gray" | "hide";

export type MapCenter = { latitude: number; longitude: number };

export type ViewConfig = {
  hidden: string[];
  solo: string[];
  tracking: boolean;
  soloMode: SoloMode;
  // false hides the panes, for embedding (e.g. as an OBS source).
  controls: boolean;
  // Opens the map on a fixed view instead of framing users.
  center: MapCenter | null;
  zoom: number | null;
  // User selected on load, whose details and history track are shown.
  focus: string | null;
};

export const DEFAULT_CONFIG: ViewConfig = {
  hidden: [],
  solo: [],
  tracking: true,
  soloMode: "gray",
  controls: true,
  center: null,
  zoom: null,
  focus: null,
};

// A fixed center means the map stays put unless follow is asked for explicitly.
function defaultTracking(center: MapCenter | null): boolean {
  return center === null ? DEFAULT_CONFIG.tracking : false;
}

function splitList(value: string | null): string[] {
  if (!value) return [];
  return value.split(",").filter((s) => s.length > 0);
}

function parseCenter(value: string | null): MapCenter | null {
  if (!value) return null;
  const parts = value.split(",");
  if (parts.length !== 2) return null;
  const [latitude, longitude] = parts.map(Number);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  if (Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return null;
  return { latitude, longitude };
}

function parseZoom(value: string | null): number | null {
  if (!value) return null;
  const zoom = Number(value);
  return Number.isFinite(zoom) && zoom >= 0 && zoom <= 22 ? zoom : null;
}

export function parseConfig(search: string): ViewConfig {
  const params = new URLSearchParams(search);
  const track = params.get("track");
  const soloMode = params.get("solo_mode") === "hide" ? "hide" : "gray";
  const center = parseCenter(params.get("center"));
  return {
    hidden: splitList(params.get("hidden")),
    solo: splitList(params.get("solo")),
    tracking: track === null ? defaultTracking(center) : track === "1",
    soloMode,
    controls: params.get("control") !== "off",
    center,
    zoom: parseZoom(params.get("zoom")),
    focus: params.get("focus") || null,
  };
}

// Serialize to a query string, omitting keys at their default to keep URLs clean.
export function serializeConfig(config: ViewConfig): string {
  const params = new URLSearchParams();
  if (config.hidden.length > 0) params.set("hidden", config.hidden.join(","));
  if (config.solo.length > 0) params.set("solo", config.solo.join(","));
  if (config.tracking !== defaultTracking(config.center)) {
    params.set("track", config.tracking ? "1" : "0");
  }
  if (config.soloMode !== DEFAULT_CONFIG.soloMode) {
    params.set("solo_mode", config.soloMode);
  }
  if (!config.controls) params.set("control", "off");
  if (config.center) {
    params.set("center", `${config.center.latitude},${config.center.longitude}`);
  }
  if (config.zoom !== null) params.set("zoom", String(config.zoom));
  if (config.focus !== null) params.set("focus", config.focus);
  return params.toString();
}

type ConfigPatch =
  | Partial<ViewConfig>
  | ((prev: ViewConfig) => Partial<ViewConfig>);

export function useViewConfig(): [ViewConfig, (patch: ConfigPatch) => void] {
  const [config, setConfig] = useState<ViewConfig>(() =>
    typeof window === "undefined"
      ? DEFAULT_CONFIG
      : parseConfig(window.location.search),
  );

  const update = useCallback((patch: ConfigPatch) => {
    setConfig((prev) => {
      const resolved = typeof patch === "function" ? patch(prev) : patch;
      const next = { ...prev, ...resolved };
      if (typeof window !== "undefined") {
        const query = serializeConfig(next);
        const url = query ? `${window.location.pathname}?${query}` : window.location.pathname;
        window.history.replaceState(window.history.state, "", url);
      }
      return next;
    });
  }, []);

  return [config, update];
}
