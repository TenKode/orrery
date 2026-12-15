import { create } from 'zustand';

/**
 * Subjects handed to programs when they are opened, e.g. `open archive INC-1983-0001`
 * or a map node linking to its case files. Each request carries a sequence number so a
 * program reacts to a repeated request for the same subject.
 */
export interface AppRequest {
  readonly arg: string;
  readonly seq: number;
}

interface RequestStore {
  readonly byApp: Readonly<Record<string, AppRequest>>;
  readonly seq: number;
  post(appId: string, arg: string): void;
}

export const useRequests = create<RequestStore>()((set) => ({
  byApp: {},
  seq: 0,
  post: (appId, arg) => set((s) => ({ seq: s.seq + 1, byApp: { ...s.byApp, [appId]: { arg, seq: s.seq + 1 } } })),
}));

/** The latest subject requested for an application, if any. */
export function useAppRequest(appId: string): AppRequest | undefined {
  return useRequests((s) => s.byApp[appId]);
}
