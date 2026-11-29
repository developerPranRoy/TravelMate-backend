import { config } from '../../config';
import prisma from '../../utils/prisma';
import { AppError } from '../../middleware/errorHandler';
import type {
  FlightSearchInput,
  AirportSearchInput,
  CreateOrderInput,
} from './flight.schema';

const REQUEST_TIMEOUT_MS = 25_000;
const MAX_OFFERS = 30;

// --- Minimal shapes for the parts of Duffel's responses we use ---

interface DuffelPlace {
  iata_code?: string | null;
  name?: string | null;
  city_name?: string | null;
  iata_country_code?: string | null;
  type?: string | null;
}

interface DuffelSegment {
  origin?: DuffelPlace;
  destination?: DuffelPlace;
  departing_at?: string;
  arriving_at?: string;
  duration?: string | null;
  marketing_carrier?: { name?: string; iata_code?: string | null };
  marketing_carrier_flight_number?: string | null;
  aircraft?: { name?: string | null } | null;
}

interface DuffelSlice {
  duration?: string | null;
  segments?: DuffelSegment[];
}

interface DuffelOffer {
  id: string;
  total_amount: string;
  total_currency: string;
  cabin_class?: string | null;
  expires_at?: string;
  owner?: { name?: string; iata_code?: string | null };
  slices?: DuffelSlice[];
  passengers?: { id: string }[];
  passenger_identity_documents_required?: boolean;
  payment_requirements?: { price_guarantee_expires_at?: string | null };
}

interface DuffelOrder {
  id: string;
  booking_reference?: string;
  total_amount: string;
  total_currency: string;
  created_at?: string;
  live_mode?: boolean;
  owner?: { name?: string; iata_code?: string | null };
  slices?: DuffelSlice[];
  passengers?: { id: string }[];
}

interface DuffelOfferRequest {
  data?: { offers?: DuffelOffer[] };
}

interface DuffelErrorBody {
  errors?: { title?: string; message?: string; code?: string }[];
}

// --- Shapes returned to the frontend ---

export interface FlightSegment {
  origin: string;
  originName: string;
  destination: string;
  destinationName: string;
  departingAt: string | null;
  arrivingAt: string | null;
  duration: string | null;
  flightNumber: string;
  airline: string;
  aircraft: string | null;
}

export interface FlightSlice {
  duration: string | null;
  segments: FlightSegment[];
}

export interface FlightOffer {
  id: string;
  totalAmount: number;
  currency: string;
  cabinClass: string | null;
  expiresAt: string | null;
  airline: { name: string; iataCode: string };
  slices: FlightSlice[];
}

export interface FlightOfferDetails extends FlightOffer {
  /** Passenger placeholders Duffel requires when creating the order. */
  passengerIds: string[];
  identityDocumentsRequired: boolean;
  priceGuaranteeExpiresAt: string | null;
}

export interface FlightOrder {
  id: string;
  bookingReference: string;
  totalAmount: number;
  currency: string;
  airline: { name: string; iataCode: string };
  passengerCount: number;
  createdAt: string | null;
  /** false while the account is still on a Duffel test token */
  liveMode: boolean;
  slices: FlightSlice[];
}

export interface Airport {
  iataCode: string;
  name: string;
  city: string | null;
  country: string | null;
  type: string | null;
}

/**
 * Calls the Duffel API with the shared auth/version headers.
 * Duffel errors are surfaced as AppErrors so the client sees a real message
 * instead of a generic 500.
 */
async function duffelRequest<T>(path: string, init?: RequestInit): Promise<T> {
  if (!config.duffel.apiKey) {
    throw new AppError(
      'Flight search is not configured: DUFFEL_API_KEY is missing on the server',
      503
    );
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(`${config.duffel.baseUrl}${path}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${config.duffel.apiKey}`,
        'Duffel-Version': config.duffel.version,
        'Content-Type': 'application/json',
        Accept: 'application/json',
        ...(init?.headers ?? {}),
      },
      signal: controller.signal,
    });

    const body = (await response.json().catch(() => null)) as
      | (DuffelErrorBody & T)
      | null;

    if (!response.ok) {
      const first = body?.errors?.[0];
      const message =
        first?.message || first?.title || `Duffel request failed (${response.status})`;

      // 401 means our token is wrong — a server problem, not the caller's.
      const status = response.status === 401 ? 502 : response.status;
      throw new AppError(message, status);
    }

    return body as T;
  } catch (err) {
    if (err instanceof AppError) throw err;
    if (err instanceof Error && err.name === 'AbortError') {
      throw new AppError('Flight search timed out, please try again', 504);
    }
    throw new AppError('Could not reach the flight provider', 502);
  } finally {
    clearTimeout(timer);
  }
}

function toSegment(segment: DuffelSegment): FlightSegment {
  return {
    origin: segment.origin?.iata_code ?? '',
    originName: segment.origin?.name ?? '',
    destination: segment.destination?.iata_code ?? '',
    destinationName: segment.destination?.name ?? '',
    departingAt: segment.departing_at ?? null,
    arrivingAt: segment.arriving_at ?? null,
    duration: segment.duration ?? null,
    flightNumber: `${segment.marketing_carrier?.iata_code ?? ''}${
      segment.marketing_carrier_flight_number ?? ''
    }`,
    airline: segment.marketing_carrier?.name ?? '',
    aircraft: segment.aircraft?.name ?? null,
  };
}

function toSlices(slices?: DuffelSlice[]): FlightSlice[] {
  return (slices ?? []).map((slice) => ({
    duration: slice.duration ?? null,
    segments: (slice.segments ?? []).map(toSegment),
  }));
}

function normalizeOffer(offer: DuffelOffer): FlightOffer {
  return {
    id: offer.id,
    totalAmount: Number(offer.total_amount),
    currency: offer.total_currency,
    cabinClass: offer.cabin_class ?? null,
    expiresAt: offer.expires_at ?? null,
    airline: {
      name: offer.owner?.name ?? 'Unknown airline',
      iataCode: offer.owner?.iata_code ?? '',
    },
    slices: toSlices(offer.slices),
  };
}

function normalizeOrder(order: DuffelOrder): FlightOrder {
  return {
    id: order.id,
    bookingReference: order.booking_reference ?? '',
    totalAmount: Number(order.total_amount),
    currency: order.total_currency,
    airline: {
      name: order.owner?.name ?? 'Unknown airline',
      iataCode: order.owner?.iata_code ?? '',
    },
    passengerCount: order.passengers?.length ?? 1,
    createdAt: order.created_at ?? null,
    liveMode: order.live_mode ?? false,
    slices: toSlices(order.slices),
  };
}

/** Searches one-way (or return) flights. Offers come back priced. */
export async function searchFlights(input: FlightSearchInput): Promise<FlightOffer[]> {
  const slices = [
    {
      origin: input.origin,
      destination: input.destination,
      departure_date: input.departureDate,
    },
  ];

  if (input.returnDate) {
    slices.push({
      origin: input.destination,
      destination: input.origin,
      departure_date: input.returnDate,
    });
  }

  const body = await duffelRequest<DuffelOfferRequest>(
    '/air/offer_requests?return_offers=true',
    {
      method: 'POST',
      body: JSON.stringify({
        data: {
          slices,
          passengers: Array.from({ length: input.passengers }, () => ({ type: 'adult' })),
          cabin_class: input.cabinClass,
        },
      }),
    }
  );

  return (body.data?.offers ?? [])
    .map(normalizeOffer)
    .sort((a, b) => a.totalAmount - b.totalAmount)
    .slice(0, MAX_OFFERS);
}

/** Airport/city suggestions for the search form's autocomplete. */
export async function searchAirports(input: AirportSearchInput): Promise<Airport[]> {
  const body = await duffelRequest<{ data?: DuffelPlace[] }>(
    `/places/suggestions?query=${encodeURIComponent(input.query)}`
  );

  return (body.data ?? []).slice(0, 10).map((place) => ({
    iataCode: place.iata_code ?? '',
    name: place.name ?? '',
    city: place.city_name ?? null,
    country: place.iata_country_code ?? null,
    type: place.type ?? null,
  }));
}

/**
 * Re-fetches a single offer right before booking.
 * Offers expire (~30 min) and prices can change, so we never trust the copy the
 * browser has been holding. This also gives us the passenger IDs Duffel needs.
 */
export async function getOfferDetails(offerId: string): Promise<FlightOfferDetails> {
  const body = await duffelRequest<{ data: DuffelOffer }>(
    `/air/offers/${encodeURIComponent(offerId)}`
  );

  const offer = body.data;
  if (!offer) throw new AppError('Offer not found', 404);

  return {
    ...normalizeOffer(offer),
    passengerIds: (offer.passengers ?? []).map((passenger) => passenger.id),
    identityDocumentsRequired: offer.passenger_identity_documents_required ?? false,
    priceGuaranteeExpiresAt: offer.payment_requirements?.price_guarantee_expires_at ?? null,
  };
}

/**
 * Creates a Duffel order for a re-fetched offer, then records it locally so
 * each user only ever sees their own bookings.
 */
export async function createFlightOrder(userId: string, input: CreateOrderInput) {
  const offer = await getOfferDetails(input.offerId);

  if (offer.passengerIds.length !== input.passengers.length) {
    throw new AppError(
      `This fare is for ${offer.passengerIds.length} passenger(s), but ${input.passengers.length} were supplied`,
      400
    );
  }

  const body = await duffelRequest<{ data: DuffelOrder }>('/air/orders', {
    method: 'POST',
    body: JSON.stringify({
      data: {
        type: 'instant',
        selected_offers: [offer.id],
        passengers: input.passengers.map((passenger, index) => ({
          id: offer.passengerIds[index],
          title: passenger.title,
          given_name: passenger.givenName,
          family_name: passenger.familyName,
          born_on: passenger.bornOn,
          gender: passenger.gender,
          email: passenger.email,
          phone_number: passenger.phoneNumber,
        })),
        payments: [
          {
            type: 'balance',
            amount: offer.totalAmount.toFixed(2),
            currency: offer.currency,
          },
        ],
      },
    }),
  });

  const order = normalizeOrder(body.data);

  const booking = await prisma.flightBooking.create({
    data: {
      userId,
      duffelOrderId: order.id,
      bookingReference: order.bookingReference,
      airlineName: order.airline.name || null,
      origin: order.slices[0]?.segments[0]?.origin ?? '',
      destination: lastDestination(order) ?? '',
      departureAt: firstDate(order, 'departingAt'),
      arrivingAt: firstDate(order, 'arrivingAt', true),
      passengerCount: order.passengerCount,
      totalAmount: order.totalAmount,
      currency: order.currency,
      status: 'CONFIRMED',
    },
  });

  return { order, booking };
}

function lastDestination(order: FlightOrder): string | null {
  const segments = order.slices[0]?.segments ?? [];
  return segments.length > 0 ? segments[segments.length - 1].destination : null;
}

function firstDate(order: FlightOrder, field: 'departingAt' | 'arrivingAt', last = false): Date {
  const segments = order.slices[0]?.segments ?? [];
  const segment = last ? segments[segments.length - 1] : segments[0];
  const value = segment?.[field];
  return value ? new Date(value) : new Date();
}

export async function listFlightBookings(userId: string) {
  return prisma.flightBooking.findMany({
    where: { userId },
    orderBy: { createdAt: 'desc' },
  });
}
