import { z } from 'zod';

export const PLACE_TYPES = [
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

export const placeQuerySchema = z.object({
  destinationId: z.string().trim().min(1, 'destinationId is required'),
  type: z.enum(PLACE_TYPES).optional(),
});

export const placeSyncSchema = z.object({
  destinationId: z.string().trim().min(1).optional(),
  /** Re-geocode instead of using the coordinates cached on the destination. */
  force: z.boolean().optional(),
});

const importedPlaceSchema = z.object({
  externalId: z.string().trim().min(1).max(200).optional(),
  name: z.string().trim().min(1).max(200),
  type: z.enum(PLACE_TYPES),
  address: z.string().trim().max(500).nullable().optional(),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  phone: z.string().trim().max(50).nullable().optional(),
  website: z.string().trim().max(500).nullable().optional(),
  stars: z.number().int().min(0).max(5).nullable().optional(),
});

/**
 * Lets an operator push a snapshot of OpenStreetMap facts from a machine that
 * can reach Overpass, for hosts whose egress is blocked.
 */
export const placeImportSchema = z.object({
  destinationId: z.string().trim().min(1),
  places: z.array(importedPlaceSchema).min(1).max(1000),
  /** Drop rows for this destination that are not in the payload. */
  replace: z.boolean().optional(),
});

export type PlaceQuery = z.infer<typeof placeQuerySchema>;
export type PlaceSyncInput = z.infer<typeof placeSyncSchema>;
export type PlaceImportInput = z.infer<typeof placeImportSchema>;
