import { useEffect, useRef } from 'react';

export interface HistoryNavSnapshot {
  tab: string;
  placeId: string | null;
}

interface TgHistoryState {
  tgNav?: HistoryNavSnapshot;
  tgDepth?: number;
  tgOverlayId?: number;
  [key: string]: unknown;
}

interface OverlayEntry {
  id: number;
  getOnClose: () => () => void;
  closedByPopstate: boolean;
}

type AppPopListener = (nav: HistoryNavSnapshot, depth: number) => void;
type DeferredHistoryOp = () => void;

const overlayStack: OverlayEntry[] = [];
const pushedOverlayIds: number[] = [];
const pendingUnmountedOverlayIds = new Set<number>();
const deferredHistoryOps: DeferredHistoryOp[] = [];

let nextOverlayId = 1;
let pendingOverlayFlushTimer: number | null = null;
let pendingNavBackCount = 0;
let pendingNavBackTimer: number | null = null;
let inFlightTraversal = false;
let inFlightSafetyTimer: number | null = null;
let appPopListener: AppPopListener | null = null;
let globalListenerAttached = false;

function hasHistoryApi(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.history !== 'undefined' &&
    typeof window.history.pushState === 'function' &&
    typeof window.history.replaceState === 'function'
  );
}

function readState(): TgHistoryState {
  if (!hasHistoryApi()) return {};
  const raw = window.history.state;
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    return raw as TgHistoryState;
  }
  return {};
}

export function readHistoryNavState(): { nav: HistoryNavSnapshot; depth: number } | null {
  if (!hasHistoryApi()) return null;
  const state = readState();
  const nav = state.tgNav;
  if (
    nav &&
    typeof nav === 'object' &&
    typeof nav.tab === 'string' &&
    (typeof nav.placeId === 'string' || nav.placeId === null)
  ) {
    const depth =
      typeof state.tgDepth === 'number' && Number.isFinite(state.tgDepth) && state.tgDepth >= 0
        ? state.tgDepth
        : 0;
    return { nav: { tab: nav.tab, placeId: nav.placeId }, depth };
  }
  return null;
}

function cancelPendingOverlayFlush(): void {
  if (pendingOverlayFlushTimer !== null && typeof window !== 'undefined') {
    window.clearTimeout(pendingOverlayFlushTimer);
  }
  pendingOverlayFlushTimer = null;
}

function cancelPendingNavBack(): void {
  if (pendingNavBackTimer !== null && typeof window !== 'undefined') {
    window.clearTimeout(pendingNavBackTimer);
  }
  pendingNavBackTimer = null;
}

function clearInFlightSafetyTimer(): void {
  if (inFlightSafetyTimer !== null && typeof window !== 'undefined') {
    window.clearTimeout(inFlightSafetyTimer);
  }
  inFlightSafetyTimer = null;
}

function drainDeferredHistoryOps(): void {
  if (inFlightTraversal || deferredHistoryOps.length === 0) return;
  const ops = deferredHistoryOps.splice(0);
  for (const op of ops) {
    op();
    if (inFlightTraversal) {
      break;
    }
  }
}

function startProgrammaticBack(delta: number): void {
  if (!hasHistoryApi() || delta <= 0) return;
  inFlightTraversal = true;
  clearInFlightSafetyTimer();
  // Safety valve in case history.go is stubbed or browser never emits popstate.
  inFlightSafetyTimer = window.setTimeout(() => {
    inFlightSafetyTimer = null;
    inFlightTraversal = false;
    drainDeferredHistoryOps();
  }, 250);
  window.history.go(-delta);
}

function runOrDefer(op: DeferredHistoryOp): void {
  if (inFlightTraversal) {
    deferredHistoryOps.push(op);
    return;
  }
  op();
}

function consumeTrailingUnmountedOverlayCount(): number {
  let count = 0;
  for (let i = pushedOverlayIds.length - 1; i >= 0; i -= 1) {
    if (pendingUnmountedOverlayIds.has(pushedOverlayIds[i])) {
      count += 1;
    } else {
      break;
    }
  }
  return count;
}

function flushPendingOverlayPops(): void {
  pendingOverlayFlushTimer = null;
  if (!hasHistoryApi()) {
    pendingUnmountedOverlayIds.clear();
    pushedOverlayIds.length = 0;
    return;
  }

  runOrDefer(() => {
    const currentTopId = readState().tgOverlayId;
    const trackedTopId = pushedOverlayIds[pushedOverlayIds.length - 1];
    const popCount = consumeTrailingUnmountedOverlayCount();

    if (popCount <= 0) {
      pendingUnmountedOverlayIds.clear();
      return;
    }

    // Only traverse back if the tracked overlay slot is still the active history entry.
    if (typeof trackedTopId === 'number' && currentTopId === trackedTopId) {
      const removed = pushedOverlayIds.splice(pushedOverlayIds.length - popCount, popCount);
      for (const id of removed) {
        pendingUnmountedOverlayIds.delete(id);
      }
      startProgrammaticBack(popCount);
    } else {
      for (let i = pushedOverlayIds.length - 1; i >= 0; i -= 1) {
        if (pendingUnmountedOverlayIds.has(pushedOverlayIds[i])) {
          pushedOverlayIds.splice(i, 1);
        }
      }
      pendingUnmountedOverlayIds.clear();
    }
  });
}

function scheduleOverlayFlush(): void {
  if (pendingOverlayFlushTimer !== null || typeof window === 'undefined') return;
  pendingOverlayFlushTimer = window.setTimeout(flushPendingOverlayPops, 0);
}

function flushPendingNavBack(): void {
  pendingNavBackTimer = null;
  const count = pendingNavBackCount;
  pendingNavBackCount = 0;
  if (count <= 0 || !hasHistoryApi()) return;

  runOrDefer(() => {
    startProgrammaticBack(count);
  });
}

function scheduleNavBack(delta = 1): void {
  if (!hasHistoryApi() || delta <= 0) return;
  pendingNavBackCount += delta;
  if (pendingNavBackTimer !== null || typeof window === 'undefined') return;
  pendingNavBackTimer = window.setTimeout(flushPendingNavBack, 0);
}

function handleGlobalPopState(): void {
  if (inFlightTraversal) {
    inFlightTraversal = false;
    clearInFlightSafetyTimer();
    drainDeferredHistoryOps();
    return;
  }

  cancelPendingOverlayFlush();
  pendingUnmountedOverlayIds.clear();
  cancelPendingNavBack();
  pendingNavBackCount = 0;

  const state = readState();
  const targetOverlayId = typeof state.tgOverlayId === 'number' ? state.tgOverlayId : null;

  // Close any overlays that sat above the popped history entry (LIFO order).
  if (pushedOverlayIds.length > 0) {
    const targetIdx =
      targetOverlayId === null ? -1 : pushedOverlayIds.lastIndexOf(targetOverlayId);
    if (targetIdx < pushedOverlayIds.length - 1) {
      const poppedIds = new Set(pushedOverlayIds.splice(targetIdx + 1));
      const toClose: OverlayEntry[] = [];
      for (let i = overlayStack.length - 1; i >= 0; i -= 1) {
        if (poppedIds.has(overlayStack[i].id)) {
          overlayStack[i].closedByPopstate = true;
          toClose.push(overlayStack[i]);
        }
      }
      for (const entry of toClose) {
        entry.getOnClose()();
      }
    }
  }

  const parsedNav = readHistoryNavState();
  if (parsedNav && appPopListener) {
    appPopListener(parsedNav.nav, parsedNav.depth);
  }
}

function ensureGlobalListener(): void {
  if (globalListenerAttached || typeof window === 'undefined') return;
  window.addEventListener('popstate', handleGlobalPopState);
  globalListenerAttached = true;
}

export function subscribeAppHistoryPop(listener: AppPopListener): () => void {
  ensureGlobalListener();
  appPopListener = listener;
  return () => {
    if (appPopListener === listener) {
      appPopListener = null;
    }
  };
}

function applyWriteNavState(mode: 'push' | 'replace', nav: HistoryNavSnapshot, depth: number): void {
  const current = readState();
  const nextState: TgHistoryState = {
    ...current,
    tgNav: { tab: nav.tab, placeId: nav.placeId },
    tgDepth: Math.max(0, depth)
  };
  delete nextState.tgOverlayId;

  // If a modal/lightbox just unmounted in this same tick and hasn't popped yet,
  // overwrite its slot instead of leaving a dead history entry behind.
  const trailingUnmounted = consumeTrailingUnmountedOverlayCount();
  if (trailingUnmounted > 0) {
    cancelPendingOverlayFlush();
    pushedOverlayIds.splice(pushedOverlayIds.length - trailingUnmounted, trailingUnmounted);
    pendingUnmountedOverlayIds.clear();
    if (mode === 'push') {
      window.history.replaceState(nextState, '');
      return;
    }
  }

  if (mode === 'push') {
    window.history.pushState(nextState, '');
  } else {
    if (typeof current.tgOverlayId === 'number') {
      const idx = pushedOverlayIds.lastIndexOf(current.tgOverlayId);
      if (idx >= 0) {
        pushedOverlayIds.splice(idx, 1);
      }
    }
    window.history.replaceState(nextState, '');
  }
}

function writeNavState(mode: 'push' | 'replace', nav: HistoryNavSnapshot, depth: number): void {
  if (!hasHistoryApi()) return;
  ensureGlobalListener();

  // Coalesce pending non-started back traversal before queuing.
  if (mode === 'push' && pendingNavBackCount > 0) {
    pendingNavBackCount -= 1;
    if (pendingNavBackCount === 0) {
      cancelPendingNavBack();
    }
    runOrDefer(() => applyWriteNavState('replace', nav, depth));
    return;
  }

  if (pendingNavBackCount > 0) {
    pendingNavBackCount = 0;
    cancelPendingNavBack();
  }

  runOrDefer(() => applyWriteNavState(mode, nav, depth));
}

export function pushHistoryNav(nav: HistoryNavSnapshot, depth: number): void {
  writeNavState('push', nav, depth);
}

export function replaceHistoryNav(nav: HistoryNavSnapshot, depth: number): void {
  writeNavState('replace', nav, depth);
}

export function stepHistoryBack(delta = 1): void {
  scheduleNavBack(delta);
}

/**
 * Registers a modal or lightbox with the browser History API so Android
 * edge-swipe back (and browser Back) closes only the top-most overlay instead
 * of exiting the PWA or navigating the page underneath.
 *
 * Handles React StrictMode double-mounts, synchronous close-then-reopen, and
 * in-flight browser traversals cleanly without leaking stale history entries.
 */
export function useOverlayHistoryBack(onClose: () => void): void {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const entryRef = useRef<OverlayEntry | null>(null);

  useEffect(() => {
    if (!hasHistoryApi()) return;
    ensureGlobalListener();

    let entry = entryRef.current;
    if (!entry) {
      entry = {
        id: nextOverlayId++,
        getOnClose: () => onCloseRef.current,
        closedByPopstate: false
      };
      entryRef.current = entry;
    } else {
      entry.closedByPopstate = false;
    }

    const activeEntry = entry;

    // StrictMode remount recovery: if this exact overlay id was just queued
    // for delayed pop on synthetic unmount, cancel it and keep the same slot.
    if (pendingUnmountedOverlayIds.has(activeEntry.id)) {
      pendingUnmountedOverlayIds.delete(activeEntry.id);
      if (consumeTrailingUnmountedOverlayCount() === 0) {
        cancelPendingOverlayFlush();
      }
      if (!overlayStack.includes(activeEntry)) {
        overlayStack.push(activeEntry);
      }
    } else {
      overlayStack.push(activeEntry);
      runOrDefer(() => {
        if (!overlayStack.includes(activeEntry) || activeEntry.closedByPopstate) {
          return;
        }
        const current = readState();
        const nextState: TgHistoryState = {
          ...current,
          tgOverlayId: activeEntry.id
        };

        const trailingUnmounted = consumeTrailingUnmountedOverlayCount();
        if (trailingUnmounted > 0) {
          cancelPendingOverlayFlush();
          const removed = pushedOverlayIds.splice(
            pushedOverlayIds.length - trailingUnmounted,
            trailingUnmounted
          );
          for (const id of removed) {
            pendingUnmountedOverlayIds.delete(id);
          }
          window.history.replaceState(nextState, '');
        } else {
          window.history.pushState(nextState, '');
        }

        pushedOverlayIds.push(activeEntry.id);
      });
    }

    return () => {
      const idx = overlayStack.indexOf(activeEntry);
      if (idx >= 0) {
        overlayStack.splice(idx, 1);
      }
      if (!activeEntry.closedByPopstate && pushedOverlayIds.includes(activeEntry.id)) {
        pendingUnmountedOverlayIds.add(activeEntry.id);
        scheduleOverlayFlush();
      }
    };
  }, []);
}

/** Reset internal coordinator state (intended for unit tests only). */
export function __resetHistoryBackForTests(): void {
  cancelPendingOverlayFlush();
  cancelPendingNavBack();
  clearInFlightSafetyTimer();
  overlayStack.length = 0;
  pushedOverlayIds.length = 0;
  pendingUnmountedOverlayIds.clear();
  deferredHistoryOps.length = 0;
  pendingNavBackCount = 0;
  inFlightTraversal = false;
}
