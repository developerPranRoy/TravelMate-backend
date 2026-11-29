import { Request, Response, NextFunction } from 'express';
import { sendSuccess, sendCreated } from '../../utils/response';
import { AppError } from '../../middleware/errorHandler';
import * as flightService from './flight.service';
import {
  flightSearchSchema,
  airportSearchSchema,
  createOrderSchema,
} from './flight.schema';

export async function search(req: Request, res: Response, next: NextFunction) {
  try {
    const input = flightSearchSchema.parse(req.query);
    const offers = await flightService.searchFlights(input);
    return sendSuccess(res, offers, `${offers.length} flight(s) found`);
  } catch (err) {
    next(err);
  }
}

export async function airports(req: Request, res: Response, next: NextFunction) {
  try {
    const input = airportSearchSchema.parse(req.query);
    const places = await flightService.searchAirports(input);
    return sendSuccess(res, places, 'Places retrieved');
  } catch (err) {
    next(err);
  }
}

export async function getOffer(req: Request, res: Response, next: NextFunction) {
  try {
    const offer = await flightService.getOfferDetails(String(req.params.id));
    return sendSuccess(res, offer, 'Offer retrieved');
  } catch (err) {
    next(err);
  }
}

export async function createOrder(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user) throw new AppError('Authentication required', 401);
    const input = createOrderSchema.parse(req.body);
    const { order, booking } = await flightService.createFlightOrder(req.user.id, input);
    return sendCreated(res, { order, booking }, 'Flight booked');
  } catch (err) {
    next(err);
  }
}

export async function myBookings(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user) throw new AppError('Authentication required', 401);
    const bookings = await flightService.listFlightBookings(req.user.id);
    return sendSuccess(res, bookings, 'Flight bookings retrieved');
  } catch (err) {
    next(err);
  }
}
