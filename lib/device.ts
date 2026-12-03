"use client";

const LITE_MODE_STORAGE_KEY = "zap_player_lite_mode";

type NavigatorWithMemory = Navigator & {
  deviceMemory?: number;
};

export function detectLowPowerDevice() {
  if (typeof navigator === "undefined") return false;
  const nav = navigator as NavigatorWithMemory;
  const ua = nav.userAgent ?? "";
  const isAndroid = /\bAndroid\b/i.test(ua);
  const isKnownTvBox = /\b(TX2|RK3229|RK3128|RK3328|Amlogic|TV\s?Box|SmartTV|AFT[A-Z]|MiBox)\b/i.test(
    ua,
  );
  const cores = typeof nav.hardwareConcurrency === "number" ? nav.hardwareConcurrency : 8;
  const memory = typeof nav.deviceMemory === "number" ? nav.deviceMemory : 4;

  if (isKnownTvBox) return true;
  if (isAndroid && (cores <= 4 || memory <= 2)) return true;
  if (memory <= 2 && cores <= 4) return true;
  return false;
}

export function getInitialLiteMode() {
  if (typeof window === "undefined") return false;

  try {
    const params = new URLSearchParams(window.location.search);
    const param = params.get("lite") ?? params.get("tvbox");
    if (param === "1" || param === "true") return true;
    if (param === "0" || param === "false") return false;

    const stored = window.localStorage.getItem(LITE_MODE_STORAGE_KEY);
    if (stored === "1") return true;
    if (stored === "0") return false;
  } catch {
    // Ignore storage/search errors on restricted environments.
  }

  return detectLowPowerDevice();
}

export function persistLiteMode(enabled: boolean) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(LITE_MODE_STORAGE_KEY, enabled ? "1" : "0");
  } catch {
    // Ignore storage quota or privacy mode errors.
  }
}

const TICKER_MODE_STORAGE_KEY = "zap_player_ticker_mode";
export type TickerRenderMode = "slides" | "scroll";

export function getInitialTickerMode(liteMode: boolean): TickerRenderMode {
  if (typeof window === "undefined") return liteMode ? "slides" : "scroll";
  try {
    const params = new URLSearchParams(window.location.search);
    const param = params.get("ticker");
    if (param === "slides" || param === "estatico") return "slides";
    if (param === "scroll" || param === "rolagem") return "scroll";

    const stored = window.localStorage.getItem(TICKER_MODE_STORAGE_KEY);
    if (stored === "slides" || stored === "scroll") return stored;
  } catch {
    // Ignore storage/search errors.
  }
  return liteMode ? "slides" : "scroll";
}

export function persistTickerMode(mode: TickerRenderMode) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(TICKER_MODE_STORAGE_KEY, mode);
  } catch {
    // Ignore storage quota or privacy mode errors.
  }
}
