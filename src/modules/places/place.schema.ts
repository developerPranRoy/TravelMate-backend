import { z } from 'zod';

export const placeQuerySchema = z.object({
  destinationId: z.string().trim().min(1, 'destinationId is required'),
  type: z
    .enum([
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
    ])
    .optional(),
});

export const placeSyncSchema = z.object({
  destinationId: z.string().trim().min(1).optional(),
  /** Re-geocode instead of using the coordinates cached on the destination. */
  force: z.boolean().optional(),
});

export type PlaceQuery = z.infer<typeof placeQuerySchema>;
export type PlaceSyncInput = z.infer<typeof placeSyncSchema>;
