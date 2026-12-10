import { CYCLING_FACTOR_NAME, VERIFIED_STATUSES } from "../types.ts";
import type { Action, EmissionFactor, Group, Stats } from "../types.ts";
import type { Store } from "./index.ts";

type MockGroup = Omit<Group, "verifiedActions" | "treesVerified" | "plasticCollected" | "kgCo2eAvoided">;

interface MockData {
  groups: MockGroup[];
  actions: Action[];
  factors: EmissionFactor[];
}

// Placeholder value so the maths is testable. The real factor lives in Notion (ticket C5).
const seed = (): MockData => ({
  groups: [
    { id: "group-techx", name: "TechX Riders", code: "TECHX", type: "Event", district: "Kampala", reportUrl: null },
    { id: "group-kyg", name: "Kyebando Youth Greeners", code: "KYG", type: "Community", district: "Kampala", reportUrl: null },
  ],
  actions: [],
  factors: [
    {
      id: "factor-car",
      name: CYCLING_FACTOR_NAME,
      value: 1,
      unit: "km",
      sourceUrl: "",
      sourceYear: 0,
      assumption: "MOCK FACTOR (1 kg per km). Not a real figure.",
    },
  ],
});

const g = globalThis as typeof globalThis & { __greenproofMock?: MockData };
const data = (): MockData => (g.__greenproofMock ??= seed());

const verified = (a: Action) => VERIFIED_STATUSES.includes(a.status);

const withTotals = (group: MockGroup): Group => {
  const mine = data().actions.filter((a) => a.groupId === group.id && verified(a));
  return {
    ...group,
    verifiedActions: mine.length,
    treesVerified: mine.filter((a) => a.actionType === "Tree planted").reduce((n, a) => n + a.quantity, 0),
    plasticCollected: mine.filter((a) => a.actionType === "Plastic collected").reduce((n, a) => n + a.quantity, 0),
    kgCo2eAvoided: mine.reduce((n, a) => n + a.emissionsAvoidedKg, 0),
  };
};

export const mockStore: Store = {
  async getGroupByCode(code) {
    const group = data().groups.find((x) => x.code === code.trim().toUpperCase());
    return group ? withTotals(group) : null;
  },

  async createAction(action) {
    const d = data();
    const n = d.actions.length + 1;
    const factor = action.actionType === "Cycled to TechX" ? d.factors[0].value : 0;
    const created: Action = {
      ...action,
      id: `mock-${n}`,
      actionId: `GP-${String(n).padStart(4, "0")}`,
      emissionsAvoidedKg: action.quantity * factor,
    };
    d.actions.push(created);
    return created;
  },

  async getAction(id) {
    return data().actions.find((a) => a.id === id) ?? null;
  },

  async listActions() {
    return [...data().actions];
  },

  async getStats(): Promise<Stats> {
    const d = data();
    const groups = d.groups.map(withTotals);
    const sum = (key: "verifiedActions" | "treesVerified" | "plasticCollected" | "kgCo2eAvoided") =>
      groups.reduce((n, x) => n + x[key], 0);
    return {
      totals: {
        verifiedActions: sum("verifiedActions"),
        treesVerified: sum("treesVerified"),
        plasticCollected: sum("plasticCollected"),
        kgCo2eAvoided: sum("kgCo2eAvoided"),
      },
      leaderboard: groups
        .map(({ id, name, verifiedActions, treesVerified, plasticCollected, kgCo2eAvoided }) => ({
          groupId: id,
          name,
          verifiedActions,
          treesVerified,
          plasticCollected,
          kgCo2eAvoided,
        }))
        .sort((a, b) => b.verifiedActions - a.verifiedActions),
      mapPoints: d.actions.filter(verified).flatMap((a) =>
        a.latitude === null || a.longitude === null
          ? []
          : [
              {
                actionId: a.actionId,
                actionType: a.actionType,
                groupName: d.groups.find((x) => x.id === a.groupId)?.name ?? "",
                latitude: a.latitude,
                longitude: a.longitude,
              },
            ],
      ),
      factor: d.factors[0],
    };
  },

  async getFactor(name) {
    return data().factors.find((f) => f.name === name) ?? null;
  },
};
