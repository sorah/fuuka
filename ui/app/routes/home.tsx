import { useMemo, useState } from "react";
import useSWR from "swr";

import { ControlPane } from "~/components/ControlPane";
import { DetailPane } from "~/components/DetailPane";
import {
  type FixedView,
  INITIAL_ZOOM,
  LocationMap,
  type RenderUser,
} from "~/components/LocationMap";
import {
  type ConfigResponse,
  type LocationsResponse,
  type UserLocation,
  fetcher,
} from "~/lib/api";
import { useViewConfig } from "~/lib/config";
import {
  DEFAULT_RANGE_MS,
  filterHistoryByRange,
  useUserHistory,
} from "~/lib/history";
import { usePageVisible } from "~/lib/visibility";
import { useWakeLock } from "~/lib/wakeLock";

export function meta() {
  return [{ title: "Fuuka" }];
}

export default function Home() {
  const [config, updateConfig] = useViewConfig();
  // Seeded from `focus`; the URL only records the selection when a view is captured.
  const [selectedId, setSelectedId] = useState<string | null>(config.focus);
  const [framed, setFramed] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [rangeMs, setRangeMs] = useState(DEFAULT_RANGE_MS);
  const visible = usePageVisible();
  const wakeLock = useWakeLock();

  // History of the selected user: the recent tail always loads (drives the
  // default track); the 24h baseline only loads once the chart is expanded.
  const history = useUserHistory(selectedId, { day: historyOpen });
  const trackPoints = useMemo(
    () => filterHistoryByRange(history.points, rangeMs),
    [history.points, rangeMs],
  );

  const { data: mapConfig, error: configError } = useSWR<ConfigResponse>(
    "/api/config",
    fetcher,
  );
  const { data: locations, error: locationsError } = useSWR<LocationsResponse>(
    "/api/locations",
    fetcher,
    // Suspend polling while the tab is hidden; resume (and revalidate) on return.
    { refreshInterval: visible ? 1000 : 0 },
  );

  const fixedView = useMemo<FixedView | null>(
    () =>
      config.center && {
        ...config.center,
        zoom: config.zoom ?? INITIAL_ZOOM,
      },
    [config.center, config.zoom],
  );

  const users = useMemo<UserLocation[]>(
    () =>
      [...(locations?.users ?? [])].sort((a, b) => a.name.localeCompare(b.name)),
    [locations],
  );

  const { renderList, fitUsers } = useMemo(() => {
    // Solo focuses an explicit set of users and ignores hidden state, so a
    // soloed user still shows even if it was hidden.
    if (config.solo.length > 0) {
      const focused = (u: UserLocation) => config.solo.includes(u.userid);
      const fit = users.filter(focused);
      const render: RenderUser[] =
        config.soloMode === "hide"
          ? fit.map((user) => ({ user, dimmed: false }))
          : users.map((user) => ({ user, dimmed: !focused(user) }));
      return { renderList: render, fitUsers: fit };
    }

    const visible = users.filter((u) => !config.hidden.includes(u.userid));
    return {
      renderList: visible.map((user) => ({ user, dimmed: false })),
      fitUsers: visible,
    };
  }, [users, config]);

  // Only block the whole screen before we have ever loaded a map token; after
  // that, keep showing the (possibly stale) map and surface failures as a badge.
  if (!mapConfig?.mapboxToken) {
    return (
      <div className="fuuka-error">
        {configError ? `Failed to load: ${String(configError)}` : "Loading…"}
      </div>
    );
  }

  const reloadError = locationsError ?? configError;
  // Resolve against the live list so the detail pane updates as data refreshes.
  const selectedUser = users.find((u) => u.userid === selectedId) ?? null;

  const toggleHidden = (userid: string) =>
    updateConfig({
      hidden: config.hidden.includes(userid)
        ? config.hidden.filter((id) => id !== userid)
        : [...config.hidden, userid],
    });

  const toggleSolo = (userid: string) => {
    const nextSolo = config.solo.includes(userid)
      ? config.solo.filter((id) => id !== userid)
      : [...config.solo, userid];
    // Re-engage tracking when entering solo, so the focused user is framed.
    const startingSolo = config.solo.length === 0 && nextSolo.length > 0;
    updateConfig(startingSolo ? { solo: nextSolo, tracking: true } : { solo: nextSolo });
  };

  return (
    <>
      <LocationMap
        token={mapConfig.mapboxToken}
        users={renderList}
        fitUsers={fitUsers}
        track={selectedUser ? trackPoints : []}
        tracking={config.tracking}
        selectedId={selectedId}
        onManualInteraction={() => {
          // While the screen is kept awake (Follow held green), a manual pan
          // shouldn't drop follow — only an explicit Follow toggle does.
          if (!wakeLock.active && config.tracking) {
            updateConfig({ tracking: false });
          }
        }}
        onSelect={setSelectedId}
        detailOpen={selectedUser !== null}
        onInitialFit={() => setFramed(true)}
        fixedView={fixedView}
        onCaptureView={({ latitude, longitude, zoom }) =>
          updateConfig({
            center: { latitude, longitude },
            zoom,
            tracking: false,
            focus: selectedId,
          })
        }
      />
      {config.controls && (
        <div className="fuuka-panes">
          <ControlPane
            users={users}
            config={config}
            wakeLock={wakeLock}
            selectedId={selectedId}
            onSelect={setSelectedId}
            onToggleHidden={toggleHidden}
            onSelectAll={() => updateConfig({ hidden: [] })}
            onUnselectAll={() => updateConfig({ hidden: users.map((u) => u.userid) })}
            onToggleSolo={toggleSolo}
            onClearSolo={() => updateConfig({ solo: [] })}
            onToggleTracking={() =>
              updateConfig((prev) => ({ tracking: !prev.tracking }))
            }
            onSetSoloMode={(soloMode) => updateConfig({ soloMode })}
          />
          {selectedUser && (
            <DetailPane
              user={selectedUser}
              soloed={config.solo.includes(selectedUser.userid)}
              historyOpen={historyOpen}
              onToggleHistory={() => setHistoryOpen((open) => !open)}
              historyPoints={trackPoints}
              historyLoading={history.isLoading}
              rangeMs={rangeMs}
              onRangeChange={setRangeMs}
              onClose={() => setSelectedId(null)}
              onHide={(userid) => {
                toggleHidden(userid);
                setSelectedId(null);
              }}
              onToggleSolo={toggleSolo}
            />
          )}
        </div>
      )}
      {/* A fixed view never frames, so it waits only for the first data. */}
      {!locationsError &&
        (fixedView ? !locations : !framed) &&
        (!locations || users.length > 0) && (
          <div className="fuuka-loading" role="status">
            <span className="fuuka-spinner" aria-hidden="true" /> Loading locations…
          </div>
        )}
      {reloadError && (
        <div
          className="fuuka-warning"
          title={`Failed to refresh — showing last known data.\n${String(reloadError)}`}
          role="status"
        >
          ⚠ Reconnecting…
        </div>
      )}
    </>
  );
}
