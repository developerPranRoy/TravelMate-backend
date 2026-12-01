import { Router, Request, Response, NextFunction } from 'express';
import { config } from '../../config';
import { authenticate } from '../../middleware/auth';
import { requireRole } from '../../middleware/roleGuard';
import { list, sync, importFromSnapshot } from './place.controller';

const router = Router();

/**
 * Sync is callable two ways: an admin's JWT (the dashboard button) or a shared
 * secret header, so a Render cron job can refresh the data without a login.
 */
function syncGuard(req: Request, res: Response, next: NextFunction) {
  const provided = req.headers['x-sync-token'];
  if (config.places.syncToken && provided === config.places.syncToken) {
    return next();
  }

  return authenticate(req, res, (err?: unknown) => {
    if (err) return next(err);
    return requireRole('ADMIN')(req, res, next);
  });
}

router.get('/', list);
router.post('/sync', syncGuard, sync);
// Admin-only: import a snapshot produced on a machine that can reach Overpass.
router.post('/import', authenticate, requireRole('ADMIN'), importFromSnapshot);

export default router;
