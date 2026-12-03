import { create } from "zustand";
import { apiFetch, UserSession } from "@/lib/api";

const TTL = {
  user: 5 * 60 * 1000, // 5 minutes
  containers: 15 * 1000, // 15 seconds
  cicd: 10 * 1000, // 10 seconds
  traffic: 30 * 1000, // 30 seconds
  health: 30 * 1000, // 30 seconds
  admin: 30 * 1000, // 30 seconds
};

// In-flight promise deduplication map to prevent duplicate concurrent requests
const inFlight: Record<string, Promise<unknown> | undefined> = {};

function dedupe<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const existing = inFlight[key] as Promise<T> | undefined;
  if (existing) return existing;
  const p = fn().finally(() => {
    delete inFlight[key];
  });
  inFlight[key] = p;
  return p;
}

interface DevOpsState {
  // Server data
  user: UserSession | null;
  containers: any[];
  cicdRepos: any[];
  cicdRuns: any[];
  runnerOnline: boolean;
  traffic: any | null;
  healthEndpoints: any[];
  tunnel: any | null;
  adminUsers: any[];
  adminDevices: any[];
  allowedIps: any[];
  gameWhitelist: any[];
  auditLogs: any[];

  // Cache timestamps
  lastFetched: Record<string, number>;

  // Loading flags
  loading: Record<string, boolean>;

  // Persistent UI state across tab switches
  selectedRunId: number | null;
  deployingRepoIds: number[];
  logContainer: string;
  logLevel: string;
  logTail: string;
  logFilter: string;
  trafficSubdomainFilter: string;
  trafficSearch: string;
  containerSearch: string;

  // UI setters
  setSelectedRunId: (id: number | null) => void;
  addDeployingRepo: (id: number) => void;
  removeDeployingRepo: (id: number) => void;
  setLogState: (patch: Partial<Pick<DevOpsState, "logContainer" | "logLevel" | "logTail" | "logFilter">>) => void;
  setTrafficFilter: (patch: Partial<Pick<DevOpsState, "trafficSubdomainFilter" | "trafficSearch">>) => void;
  setContainerSearch: (q: string) => void;

  // Actions
  fetchUser: (force?: boolean) => Promise<void>;
  fetchContainers: (force?: boolean) => Promise<void>;
  fetchCicd: (force?: boolean) => Promise<void>;
  fetchTraffic: (force?: boolean) => Promise<void>;
  fetchHealthAndTunnel: (force?: boolean) => Promise<void>;
  fetchAdminData: (force?: boolean) => Promise<void>;
  fetchOverview: (force?: boolean) => Promise<void>;
  clearSession: () => void;
}

export const useDevOpsStore = create<DevOpsState>((set, get) => ({
  user: null,
  containers: [],
  cicdRepos: [],
  cicdRuns: [],
  runnerOnline: false,
  traffic: null,
  healthEndpoints: [],
  tunnel: null,
  adminUsers: [],
  adminDevices: [],
  allowedIps: [],
  gameWhitelist: [],
  auditLogs: [],

  lastFetched: {},
  loading: {},

  selectedRunId: null,
  deployingRepoIds: [],
  logContainer: "elevator-api-server",
  logLevel: "ALL",
  logTail: "250",
  logFilter: "",
  trafficSubdomainFilter: "",
  trafficSearch: "",
  containerSearch: "",

  setSelectedRunId: (id) => set({ selectedRunId: id }),
  addDeployingRepo: (id) =>
    set((s) => ({
      deployingRepoIds: s.deployingRepoIds.includes(id)
        ? s.deployingRepoIds
        : [...s.deployingRepoIds, id],
    })),
  removeDeployingRepo: (id) =>
    set((s) => ({
      deployingRepoIds: s.deployingRepoIds.filter((x) => x !== id),
    })),
  setLogState: (patch) => set(patch),
  setTrafficFilter: (patch) => set(patch),
  setContainerSearch: (containerSearch) => set({ containerSearch }),

  clearSession: () =>
    set({
      user: null,
      lastFetched: {},
    }),

  fetchUser: async (force = false) => {
    const now = Date.now();
    const last = get().lastFetched.user || 0;
    if (!force && get().user && now - last < TTL.user) return;

    return dedupe("user", async () => {
      try {
        const res = await apiFetch<{ status: string; user: UserSession }>("/api/auth/me");
        if (res.status === "OK") {
          set((s) => ({
            user: res.user,
            lastFetched: { ...s.lastFetched, user: Date.now() },
          }));
        }
      } catch {
        // Handled by apiFetch redirect
      }
    });
  },

  fetchContainers: async (force = false) => {
    const now = Date.now();
    const last = get().lastFetched.containers || 0;
    if (!force && get().containers.length > 0 && now - last < TTL.containers) return;

    return dedupe("containers", async () => {
      set((s) => ({ loading: { ...s.loading, containers: true } }));
      try {
        const res = await apiFetch("/api/containers");
        if (res.status === "OK") {
          set((s) => ({
            containers: res.containers || [],
            lastFetched: { ...s.lastFetched, containers: Date.now() },
          }));
        }
      } finally {
        set((s) => ({ loading: { ...s.loading, containers: false } }));
      }
    });
  },

  fetchCicd: async (force = false) => {
    const now = Date.now();
    const last = get().lastFetched.cicd || 0;
    if (!force && get().cicdRepos.length > 0 && now - last < TTL.cicd) return;

    return dedupe("cicd", async () => {
      set((s) => ({ loading: { ...s.loading, cicd: true } }));
      try {
        const [repoRes, runsRes] = await Promise.all([
          apiFetch("/api/cicd/repos"),
          apiFetch("/api/cicd/runs?limit=30"),
        ]);
        set((s) => {
          const fetchedRuns = runsRes.status === "OK" ? runsRes.runs || [] : s.cicdRuns;
          const nextSelected =
            s.selectedRunId === null && fetchedRuns.length > 0
              ? Number(fetchedRuns[0].id)
              : s.selectedRunId;
          return {
            cicdRepos: repoRes.status === "OK" ? repoRes.repos || [] : s.cicdRepos,
            runnerOnline: repoRes.status === "OK" ? Boolean(repoRes.runnerOnline) : s.runnerOnline,
            cicdRuns: fetchedRuns,
            selectedRunId: nextSelected,
            lastFetched: { ...s.lastFetched, cicd: Date.now() },
          };
        });
      } finally {
        set((s) => ({ loading: { ...s.loading, cicd: false } }));
      }
    });
  },

  fetchTraffic: async (force = false) => {
    const now = Date.now();
    const last = get().lastFetched.traffic || 0;
    if (!force && get().traffic && now - last < TTL.traffic) return;

    return dedupe("traffic", async () => {
      set((s) => ({ loading: { ...s.loading, traffic: true } }));
      try {
        const res = await apiFetch("/api/traffic");
        if (res.status === "OK") {
          set((s) => ({
            traffic: res,
            lastFetched: { ...s.lastFetched, traffic: Date.now() },
          }));
        }
      } finally {
        set((s) => ({ loading: { ...s.loading, traffic: false } }));
      }
    });
  },

  fetchHealthAndTunnel: async (force = false) => {
    const now = Date.now();
    const last = get().lastFetched.health || 0;
    if (!force && get().healthEndpoints.length > 0 && now - last < TTL.health) return;

    return dedupe("health", async () => {
      set((s) => ({ loading: { ...s.loading, health: true } }));
      try {
        const res = await apiFetch("/api/health-overview");
        if (res.status === "OK") {
          set((s) => ({
            healthEndpoints: res.endpoints || [],
            tunnel: res.tunnel || null,
            lastFetched: { ...s.lastFetched, health: Date.now() },
          }));
        }
      } finally {
        set((s) => ({ loading: { ...s.loading, health: false } }));
      }
    });
  },

  fetchAdminData: async (force = false) => {
    const now = Date.now();
    const last = get().lastFetched.admin || 0;
    if (!force && get().auditLogs.length > 0 && now - last < TTL.admin) return;

    return dedupe("admin", async () => {
      set((s) => ({ loading: { ...s.loading, admin: true } }));
      try {
        const [uRes, dRes, ipRes, gwRes, aRes] = await Promise.all([
          apiFetch("/api/admin/users").catch(() => ({ status: "FORBIDDEN" })),
          apiFetch("/api/admin/devices").catch(() => ({ status: "FORBIDDEN" })),
          apiFetch("/api/admin/allowed-ips").catch(() => ({ status: "FORBIDDEN" })),
          apiFetch("/api/admin/game-whitelist").catch(() => ({ status: "FORBIDDEN" })),
          apiFetch("/api/admin/audit-logs?limit=80"),
        ]);
        set((s) => ({
          adminUsers: uRes.status === "OK" ? uRes.users || [] : s.adminUsers,
          adminDevices: dRes.status === "OK" ? dRes.devices || [] : s.adminDevices,
          allowedIps: ipRes.status === "OK" ? ipRes.ips || [] : s.allowedIps,
          gameWhitelist: gwRes.status === "OK" ? gwRes.emails || [] : s.gameWhitelist,
          auditLogs: aRes.status === "OK" ? aRes.logs || [] : s.auditLogs,
          lastFetched: { ...s.lastFetched, admin: Date.now() },
        }));
      } finally {
        set((s) => ({ loading: { ...s.loading, admin: false } }));
      }
    });
  },

  fetchOverview: async (force = false) => {
    await Promise.all([
      get().fetchContainers(force),
      get().fetchTraffic(force),
      get().fetchHealthAndTunnel(force),
    ]);
  },
}));
