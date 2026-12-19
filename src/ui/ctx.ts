import { createContext, useContext } from 'react';
import type { AppSettings, DatasetMeta } from '../types';
import type { Status } from '../data/angel';
export type Page = 'chat'|'history'|'saved'|'angel'|'data'|'settings';
export interface AppCtx {
  metas: DatasetMeta[]; refreshData: () => Promise<void>;
  settings: AppSettings; setSettings: (s: AppSettings) => void; theme: 'dark'|'light';
  status: Status; refreshStatus: () => Promise<Status>; go: (p: Page) => void;
}
export const Ctx = createContext<AppCtx>(null!);
export const useApp = () => useContext(Ctx) as AppCtx;
