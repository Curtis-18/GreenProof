import type { Store } from "./index.ts";

const todo = (): never => {
  throw new Error("Notion store is not implemented yet (ticket C3). Set STORE=mock.");
};

export const notionStore: Store = {
  getGroupByCode: async () => todo(),
  createAction: async () => todo(),
  getAction: async () => todo(),
  listActions: async () => todo(),
  getStats: async () => todo(),
  getFactor: async () => todo(),
};
