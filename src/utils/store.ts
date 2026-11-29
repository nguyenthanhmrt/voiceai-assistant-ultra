import { useSyncExternalStore } from "react";

type Listener = () => void;

export interface Store<T> {
  get: () => T;
  set: (patch: Partial<T> | ((s: T) => Partial<T>)) => void;
  subscribe: (l: Listener) => () => void;
}

export function createStore<T extends object>(initial: T): Store<T> {
  let state = initial;
  const listeners = new Set<Listener>();
  return {
    get: () => state,
    set: (patch) => {
      const p = typeof patch === "function" ? (patch as (s: T) => Partial<T>)(state) : patch;
      state = { ...state, ...p };
      listeners.forEach((l) => l());
    },
    subscribe: (l) => {
      listeners.add(l);
      return () => {
        listeners.delete(l);
      };
    },
  };
}

export function useStore<T extends object>(store: Store<T>): T {
  return useSyncExternalStore(store.subscribe, store.get);
}

// ---------------- App store ----------------
export type ChatRole = "user" | "assistant" | "system" | "tool";
export interface ChatMessage {
  id: string;
  role: ChatRole;
  text: string;
  time: number;
  image?: string;
}

export type AssistantStatus = "idle" | "listening" | "thinking" | "acting" | "awaiting_password" | "speaking";

export interface Countdown {
  id: string;
  command: string;
  fireAt: number;
}

export interface ConfirmRequest {
  id: string;
  title: string;
  detail: string;
  resolve: (ok: boolean) => void;
}

export interface AppState {
  messages: ChatMessage[];
  status: AssistantStatus;
  step: number;
  maxSteps: number;
  interim: string;
  confirm: ConfirmRequest | null;
  countdowns: Countdown[];
  isAdmin: boolean;
  passwordPrompt: { pendingCommand: string | null; deadline: number } | null;
}

export const appStore = createStore<AppState>({
  messages: [],
  status: "idle",
  step: 0,
  maxSteps: 8,
  interim: "",
  confirm: null,
  countdowns: [],
  isAdmin: false,
  passwordPrompt: null,
});

export const uid = () => Math.random().toString(36).slice(2) + Date.now().toString(36);

export function pushMessage(role: ChatRole, text: string, image?: string) {
  appStore.set((s) => ({
    messages: [...s.messages.slice(-150), { id: uid(), role, text, time: Date.now(), image }],
  }));
}
