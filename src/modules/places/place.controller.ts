import { Request, Response, NextFunction } from 'express';
import { sendSuccess } from '../../utils/response';
import { placeQuerySchema, placeSyncSchema, placeImportSchema } from './place.schema';
import * as placeService from './place.service';

export async function list(req: Request, res: Response, next: NextFunction) {
  try {
    const query = placeQuerySchema.parse(req.query);
    const places = await placeService.listPlaces(query.destinationId, query.type);
    return sendSuccess(res, places, 'Places retrieved');
  } catch (err) {
    next(err);
  }
}

export async function sync(req: Request, res: Response, next: NextFunction) {
  try {
    const input = placeSyncSchema.parse(req.body ?? {});

    if (input.destinationId) {
      const result = await placeService.syncDestination(input.destinationId, input.force);
      return sendSuccess(res, [result], `Synced ${result.saved} places`);
    }

    const results = await placeService.syncAllDestinations(input.force);
    const total = results.reduce((sum, result) => sum + result.saved, 0);
    return sendSuccess(res, results, `Synced ${total} places across ${results.length} destinations`);
  } catch (err) {
    next(err);
  }
}

export async function importFromSnapshot(req: Request, res: Response, next: NextFunction) {
  try {
    const input = placeImportSchema.parse(req.body ?? {});
    const result = await placeService.importPlaces(input);
    return sendSuccess(res, [result], `Imported ${result.saved} places into ${result.destinationName}`);
  } catch (err) {
    next(err);
  }
}
