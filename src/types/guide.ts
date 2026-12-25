import type { DateString, GeoPoint, ImageRef, IsoDateTimeString } from './common.ts';
import type { HandDrawnMapConfig, ThemeColorOverrides, ThemeId } from './theme.ts';

export const PLACE_CATEGORIES = [
  'attraction',
  'restaurant',
  'hotel',
  'transit',
  'cafe',
  'museum',
  'neighborhood',
  'shop',
  'other'
] as const;

export type PlaceCategory = (typeof PLACE_CATEGORIES)[number];

export const TRANSPORT_MODES = [
  'train',
  'flight',
  'metro',
  'bus',
  'ferry',
  'taxi',
  'walk',
  'car',
  'other'
] as const;

export type TransportMode = (typeof TRANSPORT_MODES)[number];

/** Fine-grained highlight or artwork inside a larger place (e.g. Bernini's Baldacchino inside St. Peter's Basilica). */
export interface PlaceHighlight {
  id: string;
  title: string;
  localName?: string;
  locationHint?: string;
  summary: string;
  story?: string;
  viewingTips?: string;
  images?: ImageRef[];
}

/** Signature dish recommendation for restaurants, bakeries, or cafes. */
export interface RecommendedDish {
  name: string;
  localName?: string;
  description?: string;
  priceHint?: string;
}

/** Optional city section inside a multi-city trip with optional theme and map overrides. */
export interface TripCity {
  id: string;
  name: string;
  localName?: string;
  summary?: string;
  themeId?: ThemeId;
  themeOverride?: ThemeColorOverrides;
  handDrawnMap?: HandDrawnMapConfig;
  coverImage?: ImageRef;
}

/** Place record in the pre-trip Guide Layer. */
export interface Place {
  id: string;
  name: string;
  localName?: string;
  category: PlaceCategory;
  cityId?: string;
  summary: string;
  description?: string;
  coordinates: GeoPoint;
  address?: string;
  neighborhood?: string;
  navigationNote?: string;
  openingHours?: string;
  bookingInfo?: string;
  estimatedDurationMin?: number;
  priceRange?: string;
  tips?: string[];
  images?: ImageRef[];
  highlights?: PlaceHighlight[];
  recommendedDishes?: RecommendedDish[];
  tags?: string[];
}

/** Inter-city or major transit segment (train, flight, airport express, ferry, etc.). */
export interface TransportItem {
  id: string;
  mode: TransportMode;
  title: string;
  carrier?: string;
  serviceNumber?: string;
  departurePlace: string;
  arrivalPlace: string;
  departurePlaceId?: string;
  arrivalPlaceId?: string;
  departureTime: IsoDateTimeString;
  arrivalTime: IsoDateTimeString;
  bookingReference?: string;
  seatInfo?: string;
  terminalOrPlatform?: string;
  notes?: string;
}

/** Hotel or lodging stay record. */
export interface AccommodationItem {
  id: string;
  name: string;
  localName?: string;
  cityId?: string;
  placeId?: string;
  address: string;
  coordinates?: GeoPoint;
  checkInDate: DateString;
  checkOutDate: DateString;
  checkInTime?: string;
  checkOutTime?: string;
  bookingReference?: string;
  contactPhone?: string;
  notes?: string;
}

/** Single scheduled stop or block inside a GuideDay. */
export interface DayScheduleItem {
  id: string;
  timeSlot?: string;
  title: string;
  placeId?: string;
  transportId?: string;
  accommodationId?: string;
  highlightIds?: string[];
  note?: string;
}

/** One day of itinerary planning in the Guide Layer. */
export interface GuideDay {
  dayNumber: number;
  date: DateString;
  title: string;
  cityId?: string;
  summary?: string;
  items: DayScheduleItem[];
}

/** Layer 1: Pre-trip curated guide & logistics layer. */
export interface GuideLayer {
  overview?: string;
  practicalTips?: string[];
  cities?: TripCity[];
  accommodations: AccommodationItem[];
  transports: TransportItem[];
  places: Place[];
  days: GuideDay[];
}
