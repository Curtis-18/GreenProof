import type { Action, EmissionFactor, Group, NewAction, Stats } from "../types.ts";
import { mockStore } from "./mock.ts";
import { notionStore } from "./notion.ts";

export interface Store {
  getGroupByCode(code: string): Promise<Group | null>;
  createAction(action: NewAction): Promise<Action>;
  getAction(id: string): Promise<Action | null>;
  listActions(): Promise<Action[]>;
  getStats(): Promise<Stats>;
  getFactor(name: string): Promise<EmissionFactor | null>;
}

const store = (): Store => (process.env.STORE === "notion" ? notionStore : mockStore);

export const getGroupByCode = (code: string) => store().getGroupByCode(code);
export const createAction = (action: NewAction) => store().createAction(action);
export const getAction = (id: string) => store().getAction(id);
export const listActions = () => store().listActions();
export const getStats = () => store().getStats();
export const getFactor = (name: string) => store().getFactor(name);
