import { Router } from 'express';
import { search, airports, getOffer, createOrder, myBookings } from './flight.controller';
import { authenticate } from '../../middleware/auth';

const router = Router();

router.get('/search', search);
router.get('/airports', airports);
router.get('/bookings', authenticate, myBookings);
router.get('/offers/:id', getOffer);
router.post('/orders', authenticate, createOrder);

export default router;
