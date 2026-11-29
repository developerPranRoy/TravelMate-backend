import { z } from 'zod';

/** Duffel uses IATA codes (DAC, LHR, JFK) — always three letters. */
const iataCode = z
  .string()
  .trim()
  .regex(/^[A-Za-z]{3}$/, 'Use a 3-letter IATA code, e.g. DAC')
  .transform((code) => code.toUpperCase());

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use the YYYY-MM-DD format');

export const flightSearchSchema = z.object({
  origin: iataCode,
  destination: iataCode,
  departureDate: isoDate,
  returnDate: isoDate.optional().or(z.literal('')),
  passengers: z.coerce.number().int().min(1).max(9).default(1),
  cabinClass: z
    .enum(['economy', 'premium_economy', 'business', 'first'])
    .default('economy'),
});

export const airportSearchSchema = z.object({
  query: z.string().trim().min(2, 'Type at least 2 characters').max(50),
});

export const passengerSchema = z.object({
  title: z.enum(['mr', 'ms', 'mrs', 'miss', 'dr']),
  givenName: z.string().trim().min(1, 'First name is required').max(60),
  familyName: z.string().trim().min(1, 'Last name is required').max(60),
  bornOn: isoDate,
  gender: z.enum(['m', 'f']),
  email: z.string().trim().email('Enter a valid email'),
  phoneNumber: z
    .string()
    .trim()
    .regex(/^\+[1-9]\d{6,14}$/, 'Use international format, e.g. +8801711000000'),
});

export const createOrderSchema = z.object({
  offerId: z.string().trim().min(1, 'Offer ID is required'),
  passengers: z.array(passengerSchema).min(1).max(9),
});

export type FlightSearchInput = z.infer<typeof flightSearchSchema>;
export type AirportSearchInput = z.infer<typeof airportSearchSchema>;
export type PassengerInput = z.infer<typeof passengerSchema>;
export type CreateOrderInput = z.infer<typeof createOrderSchema>;
