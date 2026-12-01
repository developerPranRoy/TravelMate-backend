import { config } from '../../config';
import prisma from '../../utils/prisma';
import { AppError } from '../../middleware/errorHandler';
import type { PlaceImportInput } from './place.schema';

const REQUEST_TIMEOUT_MS = 60_000;/**
 * Start tight around the town centre, then widen only when a destination is
 * sparse. Large cities have hundreds of hotels within 12 km; rural areas like
 * the Sundarbans need a much bigger circle to reach anything at all.
 */
const SEARCH_RADII_M = [12_000, 25_000, 50_000];
const MIN_PLACES_BEFORE_WIDENING = 15;
const MAX_PLACES = 400;

/** OpenStreetMap tourism values we import, mapped to our own labels. */
const TOURISM_TYPES = [
  'hotel',
  'motel',
  'resort',
  'guest_house',
  'hostel',
  'apartment',
  'chalet',
  'camp_site',
  'caravan_site',
  'attraction',
  'museum',
  'gallery',
  'viewpoint',
  'zoo',
  'theme_park',
] as const;

interface OsmElement {
  type: 'node' | 'way' | 'relation';
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
}

interface NominatimResult {
  lat: string;
  lon: string;
  display_name: string;
}

export interface PlaceRow {
  id: string;
  destinationId: string;
  name: string;
  type: string;
  address: string | null;
  latitude: number;
  longitude: number;
  phone: string | null;
  website: string | null;
  stars: number | null;
  lastSyncedAt: Date;
}

export interface SyncResult {
  destinationId: string;
  destinationName: string;
  fetched: number;
  saved: number;
  removed: number;
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Overpass is public infrastructure and returns 502/429 under load. */
const RETRYABLE_STATUS = new Set([429, 500, 502, 503, 504]);
const MAX_ATTEMPTS = 4;
/** Heavy `around:` queries can take ~30-45s, so the pause between tries is generous. */
const RETRY_DELAYS_MS = [2_000, 5_000, 10_000];

/**
 * Cloud-hosted runners sometimes cannot reach the main Overpass instance.
 * These mirrors serve the same data; they are only tried after the configured
 * endpoint fails.
 */
const OVERPASS_FALLBACKS = [
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
];

function describeFailure(err: unknown): string {
  if (!(err instanceof Error)) return String(err);
  const cause = (err as Error & { cause?: { code?: string } }).cause;
  return cause?.code ? `${err.message} (${cause.code})` : err.message;
}

async function requestOnce<T>(url: string, label: string, init?: RequestInit): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  const host = new URL(url).host;

  try {
    const response = await fetch(url, {
      ...init,
      headers: {
        // Both OSM services reject requests without a descriptive User-Agent.
        'User-Agent': config.places.userAgent,
        Accept: 'application/json',
        ...(init?.headers ?? {}),
      },
      signal: controller.signal,
    });

    if (!response.ok) {
      throw new AppError(`${label} responded with HTTP ${response.status}`, response.status);
    }

    try {
      return (await response.json()) as T;
    } catch {
      throw new AppError(`${label} returned a response we could not read`, 502);
    }
  } catch (err) {
    if (err instanceof AppError) throw err;
    if (err instanceof Error && err.name === 'AbortError') {
      throw new AppError(`${label} (${host}) timed out`, 504);
    }
    throw new AppError(`${label} (${host}) is unreachable: ${describeFailure(err)}`, 502);
  } finally {
    clearTimeout(timer);
  }
}

async function requestJson<T>(
  url: string,
  label: string,
  init?: RequestInit,
  attempts = MAX_ATTEMPTS
): Promise<T> {
  let lastError = new AppError(`${label} is unreachable`, 502);

  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      return await requestOnce<T>(url, label, init);
    } catch (err) {
      lastError =
        err instanceof AppError ? err : new AppError(`${label} is unreachable`, 502);
      if (!RETRYABLE_STATUS.has(lastError.statusCode) || attempt === attempts) break;
      await sleep(RETRY_DELAYS_MS[attempt - 1] ?? 10_000);
    }
  }

  throw lastError;
}

/**
 * Looks up a destination's coordinates. Cached on the destination row so the
 * geocoder is only hit once — Nominatim asks for at most one request per second.
 */
async function resolveCoordinates(
  destination: {
    id: string;
    name: string;
    country: string;
    latitude: number | null;
    longitude: number | null;
  },
  force = false
): Promise<{ latitude: number; longitude: number }> {
  if (!force && destination.latitude !== null && destination.longitude !== null) {
    return { latitude: destination.latitude, longitude: destination.longitude };
  }

  const query = encodeURIComponent(`${destination.name}, ${destination.country}`);
  const base = `${config.places.nominatimUrl}/search?q=${query}&format=json&limit=1`;

  // Plain search often returns the administrative district centroid, which can
  // be tens of kilometres from the town. Prefer a settlement, then fall back for
  // things that genuinely aren't cities (e.g. the Sundarbans).
  let results = await requestJson<NominatimResult[]>(`${base}&featureType=city`, 'Nominatim');
  if (!results[0]) {
    // Nominatim asks for at most one request per second.
    await sleep(1100);
    results = await requestJson<NominatimResult[]>(base, 'Nominatim');
  }

  const first = results[0];
  if (!first) {
    throw new AppError(
      `Could not find coordinates for "${destination.name}" — add a more specific country name`,
      404
    );
  }

  const latitude = Number(first.lat);
  const longitude = Number(first.lon);

  await prisma.destination.update({
    where: { id: destination.id },
    data: { latitude, longitude },
  });

  return { latitude, longitude };
}

/** Fetches hotels and attractions around the destination centre. */
async function requestOsmPlaces(
  endpoint: string,
  latitude: number,
  longitude: number,
  radius: number,
  attempts: number
): Promise<OsmElement[]> {
  const filter = `["tourism"~"^(${TOURISM_TYPES.join('|')})$"]`;
  const query = `[out:json][timeout:90];
(
  node${filter}(around:${radius},${latitude},${longitude});
  way${filter}(around:${radius},${latitude},${longitude});
);
out center ${MAX_PLACES};`;

  const body = new URLSearchParams({ data: query });
  const result = await requestJson<{ elements?: OsmElement[] }>(
    endpoint,
    `Overpass ${new URL(endpoint).host}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    },
    attempts
  );

  return result.elements ?? [];
}

/** Tries the configured Overpass endpoint first, then the mirrors. */
async function fetchFromOverpass(
  latitude: number,
  longitude: number,
  radius: number
): Promise<OsmElement[]> {
  const endpoints = [...new Set([config.places.overpassUrl, ...OVERPASS_FALLBACKS])];
  const failures: string[] = [];

  for (const [index, endpoint] of endpoints.entries()) {
    try {
      // Mirrors get fewer tries so a dead host cannot stall the whole sync.
      return await requestOsmPlaces(
        endpoint,
        latitude,
        longitude,
        radius,
        index === 0 ? MAX_ATTEMPTS : 2
      );
    } catch (err) {
      failures.push(err instanceof Error ? err.message : String(err));
    }
  }

  throw new AppError(`No Overpass endpoint responded: ${failures.join(' | ')}`, 502);
}

/**
 * Widens the search ring until the destination has a usable number of places
 * or we run out of rings. The last successful query wins, so a sparse town does
 * not keep its handful of 12 km results.
 */
async function fetchOsmPlaces(latitude: number, longitude: number): Promise<OsmElement[]> {
  let elements: OsmElement[] = [];

  for (const radius of SEARCH_RADII_M) {
    elements = await fetchFromOverpass(latitude, longitude, radius);
    if (elements.length >= MIN_PLACES_BEFORE_WIDENING) break;
  }

  return elements;
}

function buildAddress(tags: Record<string, string>): string | null {
  const parts = [
    [tags['addr:housenumber'], tags['addr:street']].filter(Boolean).join(' '),
    tags['addr:suburb'],
    tags['addr:city'],
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(', ') : null;
}

function parseStars(value?: string): number | null {
  if (!value) return null;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed >= 0 && parsed <= 5 ? parsed : null;
}

function toPlaceRow(element: OsmElement, destinationId: string) {
  const tags = element.tags ?? {};
  const name = tags.name || tags['name:en'];
  const type = tags.tourism;
  const latitude = element.lat ?? element.center?.lat;
  const longitude = element.lon ?? element.center?.lon;

  // Unnamed entries are noise in a list; skip them rather than show "(unnamed)".
  if (!name || !type || latitude === undefined || longitude === undefined) return null;

  return {
    destinationId,
    source: 'osm',
    externalId: `osm:${element.type}/${element.id}`,
    name,
    type,
    address: buildAddress(tags),
    latitude,
    longitude,
    phone: tags.phone || tags['contact:phone'] || null,
    website: tags.website || tags['contact:website'] || null,
    stars: parseStars(tags.stars),
    lastSyncedAt: new Date(),
  };
}

/**
 * Re-imports one destination's places, then drops rows that OSM no longer
 * returns so deleted venues don't linger on the site.
 */
export async function syncDestination(destinationId: string, force = false): Promise<SyncResult> {
  const destination = await prisma.destination.findUnique({ where: { id: destinationId } });
  if (!destination) throw new AppError('Destination not found', 404);

  const { latitude, longitude } = await resolveCoordinates(destination, force);
  const elements = await fetchOsmPlaces(latitude, longitude);

  const rows = elements
    .map((element) => toPlaceRow(element, destination.id))
    .filter((row): row is NonNullable<typeof row> => row !== null);

  // OSM can return the same venue as both a node and a way.
  const unique = new Map(rows.map((row) => [row.externalId, row]));

  for (const row of unique.values()) {
    await prisma.place.upsert({
      where: { source_externalId: { source: row.source, externalId: row.externalId } },
      create: row,
      update: row,
    });
  }

  const keep = [...unique.keys()];
  const removed = await prisma.place.deleteMany({
    where: {
      destinationId: destination.id,
      source: 'osm',
      externalId: { notIn: keep },
    },
  });

  return {
    destinationId: destination.id,
    destinationName: destination.name,
    fetched: elements.length,
    saved: unique.size,
    removed: removed.count,
  };
}

/** Syncs every active destination, spaced out to respect Nominatim's rate limit. */
export async function syncAllDestinations(force = false): Promise<SyncResult[]> {
  const destinations = await prisma.destination.findMany({
    where: { isActive: true },
    select: { id: true },
    orderBy: { name: 'asc' },
  });

  const results: SyncResult[] = [];
  for (const destination of destinations) {
    try {
      results.push(await syncDestination(destination.id, force));
    } catch (err) {
      // One bad destination shouldn't abort the whole batch.
      console.error(
        `Places sync failed for ${destination.id}:`,
        err instanceof Error ? err.message : err
      );
    }
    // Nominatim policy: at most one request per second.
    await sleep(1100);
  }

  return results;
}

/**
 * Upserts a snapshot of places pushed from another machine. Needed where the
 * host cannot reach Overpass directly (some cloud egress ranges are blocked).
 */
export async function importPlaces(input: PlaceImportInput): Promise<SyncResult> {
  const destination = await prisma.destination.findUnique({ where: { id: input.destinationId } });
  if (!destination) throw new AppError('Destination not found', 404);

  const keep: string[] = [];
  const rows = input.places.map((place) => {
    const externalId =
      place.externalId ??
      `import:${place.latitude.toFixed(5)},${place.longitude.toFixed(5)}:${place.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .slice(0, 80)}`;

    keep.push(externalId);

    return {
      destinationId: destination.id,
      source: 'osm',
      externalId,
      name: place.name,
      type: place.type,
      address: place.address ?? null,
      latitude: place.latitude,
      longitude: place.longitude,
      phone: place.phone ?? null,
      website: place.website ?? null,
      stars: place.stars ?? null,
      lastSyncedAt: new Date(),
    };
  });

  for (const row of rows) {
    await prisma.place.upsert({
      where: { source_externalId: { source: row.source, externalId: row.externalId } },
      create: row,
      update: row,
    });
  }

  let removed = 0;
  if (input.replace) {
    const result = await prisma.place.deleteMany({
      where: {
        destinationId: destination.id,
        source: 'osm',
        externalId: { notIn: keep },
      },
    });
    removed = result.count;
  }

  return {
    destinationId: destination.id,
    destinationName: destination.name,
    fetched: input.places.length,
    saved: rows.length,
    removed,
  };
}

export async function listPlaces(destinationId: string, type?: string) {
  const places = await prisma.place.findMany({
    where: {
      destinationId,
      ...(type ? { type } : {}),
    },
    orderBy: [{ stars: 'desc' }, { name: 'asc' }],
    take: 200,
  });

  // OSM has no notion of "prominence", so surface the entries that actually
  // carry contact details or a star rating above the bare name-only ones.
  const contactScore = (place: (typeof places)[number]) =>
    (place.website ? 2 : 0) + (place.phone ? 1 : 0) + (place.address ? 1 : 0);

  return places.sort((a, b) => {
    if ((b.stars ?? 0) !== (a.stars ?? 0)) return (b.stars ?? 0) - (a.stars ?? 0);
    if (contactScore(b) !== contactScore(a)) return contactScore(b) - contactScore(a);
    return a.name.localeCompare(b.name);
  });
}
