"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { createClient } from "@/lib/supabase/client";
import { logActivity } from "@/lib/activity-log";

type ArchivedIncident = {
  id: number;
  barangay_code: string | null;
  incident_type: string;
  status: string;
  etr: string | null;
  reported_at: string;
  archived_at: string;
  description: string | null;
  pumping_station_id: number | null;
  affected_area: string | null;
};

type Barangay = { name: string; code: string };
type PumpingStation = {
  id: number;
  name: string;
  location: string | null;
};
type IncidentBarangay = {
  incident_id: number;
  barangay_code: string;
};

// Must match the interval in archive-retention.sql.
const RETENTION_YEARS = 3;
const WARN_DAYS = 30;

const btnSecondary =
  "rounded-none border border-slate-300 bg-white px-4 py-2.5 text-base font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 sm:px-5 sm:py-3";
const btnPrimary =
  "rounded-none bg-[#123D73] px-4 py-2.5 text-base font-medium text-white hover:bg-[#0D2F59] disabled:cursor-not-allowed disabled:opacity-50 sm:px-5 sm:py-3";
const inputClass =
  "w-full rounded-none border border-slate-300 bg-white px-3 py-2.5 text-base text-slate-800 shadow-sm placeholder:text-slate-400 transition-colors focus:border-[#123D73] focus:outline-none focus:ring-2 focus:ring-[#123D73]/20 sm:px-4 sm:py-3";
const labelClass = "mb-1.5 block text-sm font-bold text-slate-800 sm:mb-2";

function getExpiry(archivedAt: string) {
  const date = new Date(archivedAt);
  date.setFullYear(date.getFullYear() + RETENTION_YEARS);

  const daysLeft = Math.ceil(
    (date.getTime() - Date.now()) / (24 * 60 * 60 * 1000)
  );

  return { date, daysLeft };
}

function formatDateOnly(value: string | Date | null | undefined) {
  if (!value) return "Not set";
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleDateString("en-PH", { dateStyle: "medium" });
}

function formatDateTime(value: string | null | undefined) {
  if (!value) return "Not set";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString("en-PH", {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

export default function Archive() {
  const [incidents, setIncidents] = useState<ArchivedIncident[]>([]);
  const [barangays, setBarangays] = useState<Barangay[]>([]);
  const [stations, setStations] = useState<PumpingStation[]>([]);
  const [incidentBarangays, setIncidentBarangays] = useState<
    IncidentBarangay[]
  >([]);

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [search, setSearch] = useState("");
  const [year, setYear] = useState("all");
  const [page, setPage] = useState(1);

  const [selected, setSelected] = useState<ArchivedIncident | null>(null);
  const [restoreTarget, setRestoreTarget] =
    useState<ArchivedIncident | null>(null);
  const [restoring, setRestoring] = useState(false);
  const [actionError, setActionError] = useState("");

  const loadData = useCallback(async (silent = false) => {
    if (!silent) {
      setLoading(true);
      setLoadError("");
    }

    const supabase = createClient();

    const [incidentResult, affectedResult, stationResult] =
      await Promise.all([
        supabase
          .from("incidents")
          .select(
            "id, barangay_code, incident_type, status, etr, reported_at, archived_at, description, pumping_station_id, affected_area"
          )
          .not("archived_at", "is", null)
          .order("archived_at", { ascending: false }),

        supabase
          .from("incident_barangays")
          .select("incident_id, barangay_code"),

        supabase
          .from("pumping_stations")
          .select("id, name, location"),
      ]);

    if (incidentResult.error) {
      console.error("Error loading archive:", incidentResult.error);

      if (!silent) {
        setLoadError(
          `Could not load archived reports: ${incidentResult.error.message}`
        );
        setIncidents([]);
        setLoading(false);
      }
      return;
    }

    setIncidents((incidentResult.data ?? []) as ArchivedIncident[]);

    if (affectedResult.error) {
      console.error(
        "Error loading incident_barangays:",
        affectedResult.error
      );
      if (!silent) setIncidentBarangays([]);
    } else {
      setIncidentBarangays(
        (affectedResult.data ?? []) as IncidentBarangay[]
      );
    }

    if (stationResult.error) {
      console.error(
        "Error loading pumping_stations:",
        stationResult.error
      );
      if (!silent) setStations([]);
    } else {
      setStations((stationResult.data ?? []) as PumpingStation[]);
    }

    if (!silent) {
      try {
        const response = await fetch("/data/tanza-barangays.geojson");
        if (!response.ok) throw new Error("Could not load barangay GeoJSON");

        const geojson = await response.json();

        setBarangays(
          (geojson.features ?? []).map((feature: any) => ({
            name: String(
              feature.properties?.brgy_name ?? "Unknown barangay"
            ),
            code: String(feature.properties?.brgy_code ?? ""),
          }))
        );
      } catch (error) {
        console.error("Error loading barangays:", error);
      }
    }

    if (!silent) setLoading(false);
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useAutoRefresh(() => void loadData(true), !restoring);

  useEffect(() => {
    setPage(1);
  }, [search, year]);

  const getBarangayName = (code: string | null | undefined) => {
    if (!code) return "—";
    return barangays.find((item) => item.code === code)?.name ?? code;
  };

  const getStationName = (id: number | null | undefined) => {
    if (id == null) return "Barangay-based incident";
    return (
      stations.find((item) => item.id === id)?.name ??
      `Pumping Station #${id}`
    );
  };

  const getAffectedCodes = (incident: ArchivedIncident): string[] => {
    const codes = incidentBarangays
      .filter((item) => item.incident_id === incident.id)
      .map((item) => item.barangay_code);

    if (codes.length > 0) return [...new Set(codes)];
    if (incident.barangay_code) return [incident.barangay_code];
    return [];
  };

  const years = useMemo(
    () =>
      Array.from(
        new Set(
          incidents
            .map((item) => {
              const date = new Date(item.reported_at);
              return Number.isNaN(date.getTime())
                ? ""
                : String(date.getFullYear());
            })
            .filter(Boolean)
        )
      ).sort((a, b) => Number(b) - Number(a)),
    [incidents]
  );

  const visibleIncidents = useMemo(() => {
    const term = search.trim().toLowerCase();

    return incidents.filter((incident) => {
      if (
        year !== "all" &&
        String(new Date(incident.reported_at).getFullYear()) !== year
      ) {
        return false;
      }

      if (!term) return true;

      const haystack = [
        String(incident.id),
        `inc-${String(incident.id).padStart(4, "0")}`,
        incident.incident_type,
        getStationName(incident.pumping_station_id),
        getBarangayName(incident.barangay_code),
        getAffectedCodes(incident).map(getBarangayName).join(" "),
        incident.affected_area ?? "",
        incident.description ?? "",
      ]
        .join(" ")
        .toLowerCase();

      return haystack.includes(term);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [incidents, search, year, barangays, stations, incidentBarangays]);

  const {
    pageItems: pagedIncidents,
    page: currentPage,
    totalPages,
  } = paginate(visibleIncidents, page);

  const restoreIncident = async () => {
    if (!restoreTarget) return;

    setRestoring(true);
    setActionError("");

    const supabase = createClient();
    const target = restoreTarget;

    const { data, error } = await supabase
      .from("incidents")
      .update({ archived_at: null })
      .eq("id", target.id)
      .select("id");

    if (error || !data || data.length === 0) {
      console.error("Error restoring incident:", error);
      setActionError(
        error
          ? `Could not restore the report: ${error.message}`
          : "Could not restore the report. You may not have permission."
      );
      setRestoring(false);
      setRestoreTarget(null);
      return;
    }

    await logActivity({
      action: "report.restore",
      entityType: "incident",
      entityId: target.id,
      details: `restored incident report INC-${String(target.id).padStart(
        4,
        "0"
      )} from the archive.`,
    });

    setIncidents((current) =>
      current.filter((item) => item.id !== target.id)
    );

    if (selected?.id === target.id) setSelected(null);

    setRestoreTarget(null);
    setRestoring(false);
  };

  const renderExpiry = (incident: ArchivedIncident) => {
    const expiry = getExpiry(incident.archived_at);
    const soon = expiry.daysLeft <= WARN_DAYS;

    return (
      <>
        <p className="text-base text-slate-900">
          {formatDateOnly(expiry.date)}
        </p>
        {soon && (
          <p className="mt-1 text-xs font-semibold text-red-700">
            {expiry.daysLeft > 0
              ? `Deletes in ${expiry.daysLeft} ${
                  expiry.daysLeft === 1 ? "day" : "days"
                }`
              : "Scheduled for deletion"}
          </p>
        )}
      </>
    );
  };

  return (
    <div className="space-y-4 border border-[#4438A8] bg-white p-3 text-slate-900 sm:space-y-6 sm:p-8">
      <div className="border border-[#4438A8] bg-linear-to-r from-[#241C70] via-[#342992] to-[#5366C8] px-4 py-4 sm:px-8 sm:py-6">
        <div className="flex items-start justify-between gap-3 sm:items-center">
          <div className="min-w-0">
            <p className="text-xs font-bold text-indigo-100 sm:text-sm">
              Archive
            </p>
            <h2 className="mt-1 text-xl font-bold text-white sm:mt-2 sm:text-2xl">
              Archived Reports
            </h2>
            <p className="mt-2 hidden text-base text-indigo-100 sm:block">
              Resolved incident reports that were moved out of Submissions.
            </p>
          </div>

          <button
            onClick={() => void loadData()}
            className="shrink-0 border border-white/30 bg-white/10 px-3 py-2 text-sm font-medium text-white transition hover:bg-white/20 focus:outline-none focus:ring-2 focus:ring-white/40 sm:px-5 sm:py-2.5 sm:text-base"
          >
            Refresh
          </button>
        </div>
      </div>

      <div className="border border-slate-300 bg-slate-50 p-4 text-sm leading-6 text-slate-700 sm:p-5 sm:text-base">
        <span className="font-semibold text-slate-900">Data retention.</span>{" "}
        Archived reports are kept for {RETENTION_YEARS} years from the date
        they were archived, then permanently deleted. Restore a report
        before its deletion date to keep it.
      </div>

      <section className="border border-slate-300 bg-white p-4 sm:p-8">
        <div className="flex flex-col gap-3 sm:gap-5 lg:flex-row lg:items-end">
          <div className="min-w-0 flex-1">
            <label htmlFor="archive-search" className={labelClass}>
              Search
            </label>

            <input
              id="archive-search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="ID, incident, station, barangay, description"
              className={inputClass}
            />
          </div>

          <div className="min-w-0">
            <p className={labelClass}>Year reported</p>

            <div
              role="group"
              aria-label="Filter by year reported"
              className="-mx-1 flex overflow-x-auto px-1 lg:mx-0 lg:overflow-visible lg:px-0"
            >
              {["all", ...years].map((value) => {
                const active = year === value;

                return (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setYear(value)}
                    className={`-ml-px shrink-0 whitespace-nowrap border px-4 py-2.5 text-sm font-medium transition-colors first:ml-0 sm:px-5 sm:py-3 sm:text-base ${
                      active
                        ? "border-[#123D73] bg-[#123D73] text-white"
                        : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    {value === "all" ? "All years" : value}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-4 text-sm text-slate-600 sm:mt-6 sm:gap-3 sm:pt-5 sm:text-base">
          <span>
            {visibleIncidents.length}{" "}
            {visibleIncidents.length === 1 ? "report" : "reports"} shown
            <span className="hidden sm:inline">
              <span className="mx-2 text-slate-300">|</span>
              Most recently archived first
            </span>
          </span>

          <button
            onClick={() => {
              setSearch("");
              setYear("all");
            }}
            className="border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            Clear filters
          </button>
        </div>
      </section>

      <section className="overflow-hidden border border-[#4438A8] bg-white">
        {(loadError || actionError) && (
          <div
            role="alert"
            className="m-4 border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800 sm:m-6 sm:text-base"
          >
            {loadError || actionError}
          </div>
        )}

        {/* Desktop table */}
        <div className="hidden lg:block">
          <table className="w-full table-fixed text-left [&_td]:wrap-break-word [&_td]:border-r [&_td]:border-slate-200 [&_th]:border-r [&_th]:border-white/20 [&_td:last-child]:border-r-0 [&_th:last-child]:border-r-0">
            <colgroup>
              <col className="w-[24%]" />
              <col className="w-[19%]" />
              <col className="w-[13%]" />
              <col className="w-[13%]" />
              <col className="w-[14%]" />
              <col className="w-[17%]" />
            </colgroup>
            <thead className="border-b border-[#4438A8] bg-linear-to-r from-[#241C70] via-[#342992] to-[#5366C8]">
              <tr>
                {[
                  { label: "Report", center: false },
                  { label: "Location", center: false },
                  { label: "Reported At", center: false },
                  { label: "Archived On", center: false },
                  { label: "Deleted On", center: false },
                  { label: "Actions", center: true },
                ].map(({ label, center }) => (
                  <th
                    key={label}
                    className={`px-4 py-4 text-xs font-semibold uppercase tracking-wide text-indigo-50 xl:text-sm ${
                      center ? "text-center" : ""
                    }`}
                  >
                    {label}
                  </th>
                ))}
              </tr>
            </thead>

            <tbody className="divide-y divide-slate-300">
              {loading ? (
                Array.from({ length: 5 }).map((_, i) => (
                  <tr key={i}>
                    <td className="px-4 py-5">
                      <Skeleton className="h-5 w-3/4" />
                      <Skeleton className="mt-2 h-4 w-1/3" />
                    </td>
                    <td className="px-4 py-5">
                      <Skeleton className="h-5 w-4/5" />
                    </td>
                    <td className="px-4 py-5">
                      <Skeleton className="h-5 w-20" />
                    </td>
                    <td className="px-4 py-5">
                      <Skeleton className="h-5 w-20" />
                    </td>
                    <td className="px-4 py-5">
                      <Skeleton className="h-5 w-20" />
                    </td>
                    <td className="px-2 py-5">
                      <div className="flex justify-center gap-2">
                        <Skeleton className="h-9 w-16" />
                        <Skeleton className="h-9 w-16" />
                      </div>
                    </td>
                  </tr>
                ))
              ) : visibleIncidents.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-6 py-16 text-center">
                    <p className="text-base font-semibold text-slate-900">
                      No archived reports
                    </p>
                    <p className="mt-2 text-base text-slate-500">
                      Resolved reports archived from Submissions will
                      appear here.
                    </p>
                  </td>
                </tr>
              ) : (
                pagedIncidents.map((incident) => (
                  <tr
                    key={incident.id}
                    className="align-middle hover:bg-slate-50"
                  >
                    <td className="px-4 py-5">
                      <p className="text-base font-semibold text-slate-900">
                        {incident.incident_type}
                      </p>
                      <p className="mt-1 font-mono text-sm text-slate-500">
                        INC-{String(incident.id).padStart(4, "0")}
                      </p>
                      {incident.description && (
                        <p className="mt-3 line-clamp-2 text-sm leading-6 text-slate-600">
                          {incident.description}
                        </p>
                      )}
                    </td>

                    <td className="px-4 py-5">
                      <p className="text-base text-slate-900">
                        {getStationName(incident.pumping_station_id)}
                      </p>
                      {incident.pumping_station_id == null &&
                        incident.barangay_code && (
                          <p className="mt-1 text-sm text-slate-500">
                            {getBarangayName(incident.barangay_code)}
                          </p>
                        )}
                    </td>

                    <td className="px-4 py-5">
                      <p className="text-base text-slate-900">
                        {formatDateOnly(incident.reported_at)}
                      </p>
                    </td>

                    <td className="px-4 py-5">
                      <p className="text-base text-slate-900">
                        {formatDateOnly(incident.archived_at)}
                      </p>
                    </td>

                    <td className="px-4 py-5">{renderExpiry(incident)}</td>

                    <td className="px-2 py-5">
                      <div className="flex flex-wrap items-center justify-center gap-2">
                        <button
                          onClick={() => setSelected(incident)}
                          className="h-9 w-16 border border-slate-300 bg-white text-center text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50"
                        >
                          View
                        </button>
                        <button
                          onClick={() => {
                            setActionError("");
                            setRestoreTarget(incident);
                          }}
                          className="h-9 w-20 bg-[#123D73] text-center text-sm font-medium text-white transition-colors hover:bg-[#0D2F59]"
                        >
                          Restore
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Mobile card list */}
        <div className="divide-y divide-slate-300 lg:hidden">
          {loading ? (
            Array.from({ length: 3 }).map((_, i) => (
              <div key={i} className="space-y-2 p-4">
                <Skeleton className="h-5 w-2/3" />
                <Skeleton className="h-4 w-1/4" />
                <Skeleton className="h-4 w-full" />
                <div className="flex gap-2 pt-1">
                  <Skeleton className="h-10 flex-1" />
                  <Skeleton className="h-10 flex-1" />
                </div>
              </div>
            ))
          ) : visibleIncidents.length === 0 ? (
            <div className="px-4 py-12 text-center">
              <p className="text-base font-semibold text-slate-900">
                No archived reports
              </p>
              <p className="mt-2 text-sm text-slate-500">
                Resolved reports archived from Submissions will appear
                here.
              </p>
            </div>
          ) : (
            pagedIncidents.map((incident) => (
              <article key={incident.id} className="p-4">
                <p className="text-base font-semibold leading-snug text-slate-900">
                  {incident.incident_type}
                </p>
                <p className="mt-0.5 font-mono text-xs text-slate-500">
                  INC-{String(incident.id).padStart(4, "0")}
                </p>

                <dl className="mt-3 space-y-1.5 text-sm">
                  <div className="flex gap-3">
                    <dt className="w-20 shrink-0 font-semibold text-slate-500">
                      Location
                    </dt>
                    <dd className="min-w-0 text-slate-900">
                      {getStationName(incident.pumping_station_id)}
                    </dd>
                  </div>
                  <div className="flex gap-3">
                    <dt className="w-20 shrink-0 font-semibold text-slate-500">
                      Reported
                    </dt>
                    <dd className="min-w-0 text-slate-900">
                      {formatDateOnly(incident.reported_at)}
                    </dd>
                  </div>
                  <div className="flex gap-3">
                    <dt className="w-20 shrink-0 font-semibold text-slate-500">
                      Archived
                    </dt>
                    <dd className="min-w-0 text-slate-900">
                      {formatDateOnly(incident.archived_at)}
                    </dd>
                  </div>
                  <div className="flex gap-3">
                    <dt className="w-20 shrink-0 font-semibold text-slate-500">
                      Deleted
                    </dt>
                    <dd className="min-w-0">{renderExpiry(incident)}</dd>
                  </div>
                </dl>

                <div className="mt-3 grid grid-cols-2 gap-2">
                  <button
                    onClick={() => setSelected(incident)}
                    className="h-10 border border-slate-300 bg-white text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50"
                  >
                    View
                  </button>
                  <button
                    onClick={() => {
                      setActionError("");
                      setRestoreTarget(incident);
                    }}
                    className="h-10 bg-[#123D73] text-sm font-medium text-white transition-colors hover:bg-[#0D2F59]"
                  >
                    Restore
                  </button>
                </div>
              </article>
            ))
          )}
        </div>

        {!loading && (
          <Pagination
            page={currentPage}
            totalPages={totalPages}
            total={visibleIncidents.length}
            onPageChange={setPage}
          />
        )}
      </section>

      {/* VIEW MODAL (read only) */}
      {selected &&
        createPortal(
          <div
            className="fixed inset-0 z-1000 flex items-center justify-center bg-slate-900/40 p-2 sm:p-4"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) setSelected(null);
            }}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="archive-modal-title"
              className="flex max-h-[calc(100dvh-1rem)] w-full max-w-3xl flex-col overflow-hidden border border-[#4438A8] bg-white shadow-lg sm:max-h-[calc(100dvh-2rem)]"
            >
              <div className="flex shrink-0 items-start justify-between border-b border-[#4438A8] bg-linear-to-r from-[#241C70] via-[#342992] to-[#5366C8] px-4 py-4 sm:px-8 sm:py-5">
                <div>
                  <h2
                    id="archive-modal-title"
                    className="text-xl font-bold text-white"
                  >
                    Archived Incident Report
                  </h2>
                  <p className="mt-1 font-mono text-sm text-indigo-100">
                    INC-{String(selected.id).padStart(4, "0")}
                  </p>
                </div>

                <button
                  aria-label="Close modal"
                  onClick={() => setSelected(null)}
                  className="rounded-md px-3 py-1 text-2xl leading-none text-indigo-100 hover:bg-white/10 hover:text-white"
                >
                  ×
                </button>
              </div>

              <div className="space-y-5 overflow-y-auto p-4 sm:space-y-7 sm:p-8">
                <dl className="grid gap-x-8 gap-y-4 sm:grid-cols-2 sm:gap-y-6">
                  <div>
                    <dt className="text-sm font-semibold text-slate-500">
                      Incident type
                    </dt>
                    <dd className="mt-1.5 text-base text-slate-900">
                      {selected.incident_type}
                    </dd>
                  </div>

                  <div>
                    <dt className="text-sm font-semibold text-slate-500">
                      Location
                    </dt>
                    <dd className="mt-1.5 text-base text-slate-900">
                      {selected.pumping_station_id != null
                        ? getStationName(selected.pumping_station_id)
                        : getBarangayName(selected.barangay_code)}
                    </dd>
                  </div>

                  <div>
                    <dt className="text-sm font-semibold text-slate-500">
                      Reported at
                    </dt>
                    <dd className="mt-1.5 text-base text-slate-900">
                      {formatDateTime(selected.reported_at)}
                    </dd>
                  </div>

                  <div>
                    <dt className="text-sm font-semibold text-slate-500">
                      Archived on
                    </dt>
                    <dd className="mt-1.5 text-base text-slate-900">
                      {formatDateTime(selected.archived_at)}
                    </dd>
                  </div>

                  <div>
                    <dt className="text-sm font-semibold text-slate-500">
                      Scheduled deletion
                    </dt>
                    <dd className="mt-1.5 text-base text-slate-900">
                      {formatDateOnly(getExpiry(selected.archived_at).date)}
                    </dd>
                  </div>
                </dl>

                <div className="border-t border-slate-200 pt-5">
                  <p className="text-sm font-semibold text-slate-500">
                    Affected barangays
                  </p>

                  <div className="mt-2 flex flex-wrap gap-2">
                    {getAffectedCodes(selected).length > 0 ? (
                      getAffectedCodes(selected).map((code) => (
                        <span
                          key={code}
                          className="rounded border border-slate-200 bg-slate-50 px-3 py-1.5 text-base text-slate-700"
                        >
                          {getBarangayName(code)}
                        </span>
                      ))
                    ) : (
                      <span className="text-base text-slate-500">
                        No affected barangays recorded.
                      </span>
                    )}
                  </div>
                </div>

                <div>
                  <p className="text-sm font-semibold text-slate-500">
                    Affected area
                  </p>
                  <div className="mt-2 whitespace-pre-wrap rounded-md border border-slate-200 bg-slate-50 p-4 text-base leading-7 text-slate-700">
                    {selected.affected_area || "No affected area specified."}
                  </div>
                </div>

                <div>
                  <p className="text-sm font-semibold text-slate-500">
                    Description
                  </p>
                  <div className="mt-2 min-h-20 whitespace-pre-wrap rounded-md border border-slate-200 bg-slate-50 p-4 text-base leading-7 text-slate-700">
                    {selected.description || "No description provided."}
                  </div>
                </div>

                <div className="flex gap-2 border-t border-slate-200 pt-4 sm:justify-between">
                  <button
                    onClick={() => setSelected(null)}
                    className={`${btnSecondary} flex-1 sm:flex-none`}
                  >
                    Close
                  </button>

                  <button
                    onClick={() => {
                      setActionError("");
                      setRestoreTarget(selected);
                    }}
                    className={`${btnPrimary} flex-1 sm:flex-none`}
                  >
                    Restore Report
                  </button>
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* RESTORE CONFIRMATION */}
      {restoreTarget &&
        createPortal(
          <div
            className="fixed inset-0 z-1100 flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-[2px]"
            role="presentation"
          >
            <div
              role="alertdialog"
              aria-modal="true"
              aria-labelledby="restore-title"
              aria-describedby="restore-message"
              className="w-full max-w-md border border-[#DCD6FF] bg-white p-6 shadow-2xl sm:p-8"
            >
              <h2
                id="restore-title"
                className="text-center text-xl font-bold text-[#27205C]"
              >
                Restore this report?
              </h2>

              <p
                id="restore-message"
                className="mt-2 text-center text-sm leading-6 text-slate-600"
              >
                INC-{String(restoreTarget.id).padStart(4, "0")} will be
                moved back to Submissions and will no longer be scheduled
                for deletion.
              </p>

              <div className="mt-6 grid grid-cols-2 gap-3">
                <button
                  type="button"
                  disabled={restoring}
                  onClick={() => setRestoreTarget(null)}
                  className="border border-[#D9D4EE] px-4 py-3 text-sm font-semibold text-[#5145B5] transition hover:bg-indigo-50 disabled:opacity-50"
                >
                  Cancel
                </button>

                <button
                  type="button"
                  disabled={restoring}
                  onClick={() => void restoreIncident()}
                  className="bg-linear-to-r from-[#342992] to-[#5366C8] px-4 py-3 text-sm font-semibold text-white shadow-sm transition hover:brightness-110 disabled:opacity-50"
                >
                  {restoring ? "Restoring..." : "Yes, restore"}
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}

/* -------------------------
   SHARED HELPERS
   (same as the other admin modules)
------------------------- */

const PAGE_SIZE = 10;
const REFRESH_MS = 30_000;

function paginate<T>(items: T[], page: number, pageSize = PAGE_SIZE) {
  const totalPages = Math.max(1, Math.ceil(items.length / pageSize));
  const safePage = Math.min(Math.max(page, 1), totalPages);
  const start = (safePage - 1) * pageSize;

  return {
    pageItems: items.slice(start, start + pageSize),
    page: safePage,
    totalPages,
  };
}

function useAutoRefresh(
  refresh: () => void,
  enabled = true,
  intervalMs = REFRESH_MS
) {
  const latest = useRef(refresh);

  useEffect(() => {
    latest.current = refresh;
  });

  useEffect(() => {
    if (!enabled) return;

    const run = () => {
      if (document.visibilityState === "visible") latest.current();
    };

    const id = window.setInterval(run, intervalMs);
    document.addEventListener("visibilitychange", run);

    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", run);
    };
  }, [enabled, intervalMs]);
}

function Skeleton({ className = "" }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={`animate-pulse bg-slate-200 ${className}`}
    />
  );
}

function Pagination({
  page,
  totalPages,
  total,
  pageSize = PAGE_SIZE,
  onPageChange,
}: {
  page: number;
  totalPages: number;
  total: number;
  pageSize?: number;
  onPageChange: (page: number) => void;
}) {
  if (total <= pageSize) return null;

  const from = (page - 1) * pageSize + 1;
  const to = Math.min(page * pageSize, total);

  const btn =
    "border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 sm:px-4";

  return (
    <div className="flex flex-col gap-2 border-t border-slate-300 bg-slate-50 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-3 sm:px-8 sm:py-4">
      <p className="text-center text-sm text-slate-600 sm:text-left">
        Showing{" "}
        <span className="font-semibold text-slate-900">
          {from}–{to}
        </span>{" "}
        of <span className="font-semibold text-slate-900">{total}</span>
      </p>

      <div className="flex items-center justify-between gap-2 sm:justify-end">
        <button
          type="button"
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
          className={btn}
        >
          Previous
        </button>

        <span className="px-1 text-sm font-semibold text-slate-700 sm:px-3">
          Page {page} of {totalPages}
        </span>

        <button
          type="button"
          disabled={page >= totalPages}
          onClick={() => onPageChange(page + 1)}
          className={btn}
        >
          Next
        </button>
      </div>
    </div>
  );
}