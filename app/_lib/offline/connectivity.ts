"use client";

import { useEffect, useState } from "react";

const POLL_INTERVAL_MS = 30_000;

type Listener = (online: boolean) => void;

let listeners: Set<Listener> = new Set();
let currentOnline = typeof navigator !== "undefined" ? navigator.onLine : true;
let started = false;

function notify(online: boolean): void {
  if (online === currentOnline) return;
  currentOnline = online;
  for (const listener of listeners) listener(online);
}

/** Called by `authFetch` (or any successful network call) as an opportunistic online signal. */
export function reportNetworkSuccess(): void {
  lastSuccessAt = Date.now();
  notify(true);
}

/** Called wherever a request fails with a network error, as an opportunistic offline signal. */
export function reportNetworkFailure(): void {
  // Un fallo invalida el éxito previo: el siguiente sondeo no debe omitirse.
  lastSuccessAt = 0;
  notify(false);
}

// Recurso estático (CDN, fuera del middleware): sondear no invoca funciones serverless.
const PROBE_URL = "/favicon.ico";

let lastSuccessAt = 0;

function isDocumentHidden(): boolean {
  return typeof document !== "undefined" && document.hidden;
}

async function pollConnectivity(): Promise<void> {
  if (typeof fetch === "undefined") return;
  try {
    const res = await fetch(PROBE_URL, {
      method: "HEAD",
      cache: "no-store",
      credentials: "omit",
    }).catch(() => null);
    // Any response (even 4xx/5xx) proves the network path is up; only a thrown
    // exception (handled above as `null`) means genuinely offline.
    notify(res !== null);
  } catch {
    notify(false);
  }
}

// Al volver a ser visible se sondea una vez de inmediato.
function onVisibilityChange(): void {
  if (!isDocumentHidden()) void pollConnectivity();
}

function startGlobalListeners(): void {
  if (started || typeof window === "undefined") return;
  started = true;

  window.addEventListener("online", () => notify(true));
  window.addEventListener("offline", () => notify(false));

  // Referencia estable: addEventListener no duplica el mismo handler tras un reset en tests.
  document.addEventListener("visibilitychange", onVisibilityChange);

  setInterval(() => {
    if (isDocumentHidden()) return;
    // Un éxito de red reciente ya prueba que hay conexión: no hace falta sondear.
    if (lastSuccessAt > 0 && Date.now() - lastSuccessAt < POLL_INTERVAL_MS) return;
    void pollConnectivity();
  }, POLL_INTERVAL_MS);
}

export function isOnline(): boolean {
  startGlobalListeners();
  return currentOnline;
}

export function subscribeConnectivity(listener: Listener): () => void {
  startGlobalListeners();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useOnlineStatus(): boolean {
  // Sembrar `true` (mismo default que SSR, donde `navigator` no existe) evita
  // un mismatch de hidratación si el `navigator.onLine` real del cliente es
  // `false` en el primer render — se corrige de inmediato en el efecto,
  // ya en una pasada exclusivamente cliente.
  const [online, setOnline] = useState<boolean>(true);

  useEffect(() => {
    setOnline(isOnline());
    return subscribeConnectivity(setOnline);
  }, []);

  return online;
}

/** Test-only: resets module-level connectivity state between test cases. */
export function resetConnectivityForTests(initialOnline = true): void {
  listeners = new Set();
  currentOnline = initialOnline;
  lastSuccessAt = 0;
  started = false;
}
