"use client";

const MEDIA_CACHE_NAME = "zapchicken-media-v1";
const MAX_CACHE_FILE_BYTES = 80 * 1024 * 1024; // 80 MB por arquivo
const MAX_CACHED_ENTRIES = 24;

const inflightDownloads = new Map<string, Promise<boolean>>();

function isCacheApiAvailable() {
  return typeof window !== "undefined" && "caches" in window && typeof caches.open === "function";
}

function buildCacheKey(mediaId: string) {
  return new Request(`${window.location.origin}/__zap_media_cache__/${encodeURIComponent(mediaId)}`);
}

export async function getCachedMediaObjectUrl(mediaId: string): Promise<string | null> {
  if (!isCacheApiAvailable()) return null;
  try {
    const cache = await caches.open(MEDIA_CACHE_NAME);
    const match = await cache.match(buildCacheKey(mediaId));
    if (!match) return null;
    const blob = await match.blob();
    if (!blob || blob.size <= 0) return null;
    return URL.createObjectURL(blob);
  } catch {
    return null;
  }
}

export async function isMediaCached(mediaId: string): Promise<boolean> {
  if (!isCacheApiAvailable()) return false;
  try {
    const cache = await caches.open(MEDIA_CACHE_NAME);
    const match = await cache.match(buildCacheKey(mediaId));
    return Boolean(match);
  } catch {
    return false;
  }
}

async function trimCacheIfNeeded(cache: Cache) {
  const keys = await cache.keys();
  if (keys.length <= MAX_CACHED_ENTRIES) return;
  const excess = keys.length - MAX_CACHED_ENTRIES;
  for (let i = 0; i < excess; i++) {
    await cache.delete(keys[i]);
  }
}

export function cacheMediaInBackground(
  media: {
    id: string;
    directUrl?: string;
    publicUrl: string;
  },
  options?: {
    maxBytes?: number;
  },
): Promise<boolean> {
  if (!isCacheApiAvailable()) return Promise.resolve(false);
  const maxBytes = options?.maxBytes ?? MAX_CACHE_FILE_BYTES;

  const existing = inflightDownloads.get(media.id);
  if (existing) return existing;

  const task = (async () => {
    try {
      const cache = await caches.open(MEDIA_CACHE_NAME);
      const cacheKey = buildCacheKey(media.id);
      const already = await cache.match(cacheKey);
      if (already) return true;

      const candidates = [media.directUrl, media.publicUrl].filter(
        (value): value is string => Boolean(value && value.trim()),
      );

      for (const candidateUrl of candidates) {
        try {
          const response = await fetch(candidateUrl, {
            method: "GET",
            mode: candidateUrl.startsWith("/") ? "same-origin" : "cors",
          });
          if (!response.ok) continue;

          const contentLengthHeader = response.headers.get("content-length");
          const contentLength = contentLengthHeader ? Number(contentLengthHeader) : 0;
          if (Number.isFinite(contentLength) && contentLength > maxBytes) {
            return false;
          }

          const blob = await response.blob();
          if (!blob || blob.size <= 0 || blob.size > maxBytes) {
            return false;
          }

          const cachedResponse = new Response(blob, {
            status: 200,
            headers: {
              "Content-Type":
                response.headers.get("content-type") || blob.type || "application/octet-stream",
              "Content-Length": String(blob.size),
            },
          });

          await cache.put(cacheKey, cachedResponse);
          await trimCacheIfNeeded(cache);
          return true;
        } catch {
          // Try next candidate URL (e.g., fallback from directUrl to same-origin publicUrl).
        }
      }
      return false;
    } catch {
      return false;
    } finally {
      inflightDownloads.delete(media.id);
    }
  })();

  inflightDownloads.set(media.id, task);
  return task;
}

export async function clearMediaCache() {
  if (!isCacheApiAvailable()) return;
  try {
    await caches.delete(MEDIA_CACHE_NAME);
  } catch {
    // Ignore cache clear failures.
  }
}
