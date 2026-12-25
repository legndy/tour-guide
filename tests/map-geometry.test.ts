import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { SAMPLE_ROME_TRIP } from '../src/data/index.ts';
import type { Place, TripArchive } from '../src/types/index.ts';
import {
  buildDayRoutes,
  buildScaleBar,
  computeBounds,
  computeContainBox,
  computeLabelPlacements,
  formatLatitude,
  formatLongitude,
  isValidBounds,
  projectPointOnBoundsPercent,
  projectPointToViewport,
  resolveActiveHandDrawnMap,
  separateSecondaryPoints,
  spreadOverlappingPoints,
  unprojectPercentToPoint,
  unprojectViewportToPoint
} from '../src/utils/index.ts';

describe('Map Geometry, Projection & Multi-city Map Helpers', () => {
  it('computes strictly valid padded bounds for empty, single-point, and extreme coordinates', () => {
    expect(isValidBounds(computeBounds([]))).toBe(true);

    const single = computeBounds([{ lat: 35.0116, lng: 135.7681 }]);
    expect(isValidBounds(single)).toBe(true);
    expect(single.north).toBeGreaterThan(35.0116);
    expect(single.south).toBeLessThan(35.0116);
    expect(single.east).toBeGreaterThan(135.7681);
    expect(single.west).toBeLessThan(135.7681);

    const extreme = computeBounds([
      { lat: 89.95, lng: 179.95 },
      { lat: -89.95, lng: -179.95 }
    ]);
    expect(isValidBounds(extreme)).toBe(true);
  });

  it('roundtrips schematic viewport projection and hand-drawn percentage projection accurately', () => {
    const bounds = computeBounds(SAMPLE_ROME_TRIP.guide.places.map((p) => p.coordinates), 0.25);
    const point = { lat: 41.9022, lng: 12.4539 };

    const projected = projectPointToViewport(point, bounds, 760, 480, 50);
    const unprojected = unprojectViewportToPoint(projected.x, projected.y, bounds, 760, 480, 50);
    expect(unprojected.lat).toBeCloseTo(point.lat, 4);
    expect(unprojected.lng).toBeCloseTo(point.lng, 4);

    const pct = projectPointOnBoundsPercent(point, bounds);
    expect(pct.leftPct).toBeGreaterThan(0);
    expect(pct.leftPct).toBeLessThan(100);
    expect(pct.topPct).toBeGreaterThan(0);
    expect(pct.topPct).toBeLessThan(100);

    const backFromPct = unprojectPercentToPoint(pct.leftPct, pct.topPct, bounds);
    expect(backFromPct.lat).toBeCloseTo(point.lat, 4);
    expect(backFromPct.lng).toBeCloseTo(point.lng, 4);

    const scale = buildScaleBar(bounds, 760, 480, 50);
    expect(scale.widthPx).toBeGreaterThanOrEqual(44);
    expect(scale.widthPx).toBeLessThanOrEqual(130);
    expect(scale.label).toMatch(/(m|km)$/);
  });

  it('builds ordered day routes without consecutive duplicate stops and respects city/day filters', () => {
    const placesById = new Map<string, Place>(SAMPLE_ROME_TRIP.guide.places.map((p) => [p.id, p]));

    const day2Routes = buildDayRoutes(SAMPLE_ROME_TRIP.guide.days, placesById, 2);
    expect(day2Routes).toHaveLength(1);
    expect(day2Routes[0].stops.map((s) => s.order)).toEqual([1, 2, 3, 4, 5]);
    expect(day2Routes[0].stops[0].place.id).toBe('place-roscioli-caffe');
    expect(day2Routes[0].stops[4].place.id).toBe('place-da-enzo');

    // Restricting allowed places drops filtered-out stops cleanly
    const subset = new Set(['place-st-peters-basilica', 'place-da-enzo']);
    const filteredRoutes = buildDayRoutes(SAMPLE_ROME_TRIP.guide.days, placesById, 2, subset);
    expect(filteredRoutes[0].stops.map((s) => s.place.id)).toEqual([
      'place-st-peters-basilica',
      'place-da-enzo'
    ]);
    expect(filteredRoutes[0].stops.map((s) => s.order)).toEqual([1, 2]);
  });

  it('resolves city-specific hand-drawn map when active city matches and falls back cleanly', () => {
    const multi: TripArchive = structuredClone(SAMPLE_ROME_TRIP);
    multi.guide.cities = [
      { id: 'rome', name: '罗马' },
      {
        id: 'kyoto',
        name: '京都',
        handDrawnMap: {
          imageSrc: 'media:kyoto-map-1',
          title: '京都东山手绘',
          bounds: { north: 35.02, south: 34.99, east: 135.79, west: 135.76 }
        }
      }
    ];

    const tripScope = resolveActiveHandDrawnMap(multi, null);
    expect(tripScope?.scope).toBe('trip');
    expect(tripScope?.config.imageSrc).toBe('./sample/rome-illustrated-map.svg');

    const kyotoScope = resolveActiveHandDrawnMap(multi, 'kyoto');
    expect(kyotoScope?.scope).toBe('city');
    expect(kyotoScope?.config.imageSrc).toBe('media:kyoto-map-1');

    // City without its own hand-drawn map does not accidentally display another city's/trip's unrelated bounds
    const romeScope = resolveActiveHandDrawnMap(multi, 'rome');
    expect(romeScope).toBeNull();
  });

  it('separates overlapping and coincident pins while keeping well-spaced pins anchored', () => {
    const spread = spreadOverlappingPoints(
      [
        { id: 'hotel', x: 320, y: 260 },
        { id: 'cafe', x: 325, y: 262 }, // ~5px apart (like Hotel Smeraldo & Roscioli)
        { id: 'far', x: 640, y: 120 }
      ],
      { minSpacingPx: 44, boundsWidth: 760, boundsHeight: 460, edgePadding: 26 }
    );
    const byId = new Map(spread.map((p) => [p.id, p]));
    const hotel = byId.get('hotel')!;
    const cafe = byId.get('cafe')!;
    const far = byId.get('far')!;

    expect(Math.hypot(hotel.x - cafe.x, hotel.y - cafe.y)).toBeGreaterThanOrEqual(43.5);
    expect(hotel.offsetDistance).toBeGreaterThan(4);
    expect(hotel.anchorX).toBe(320);
    expect(hotel.anchorY).toBe(260);
    expect(far.offsetDistance).toBe(0);

    // Exact coincident points must still separate deterministically
    const coincident = spreadOverlappingPoints(
      [
        { id: 'a', x: 200, y: 200 },
        { id: 'b', x: 200, y: 200 }
      ],
      { minSpacingPx: 40, boundsWidth: 400, boundsHeight: 400, edgePadding: 20 }
    );
    const dist = Math.hypot(coincident[0].x - coincident[1].x, coincident[0].y - coincident[1].y);
    expect(dist).toBeGreaterThanOrEqual(39.5);
  });

  it('hides secondary labels on narrow viewports and picks non-overlapping directions on desktop', () => {
    const items = [
      { id: 'p1', name: '圣伯多禄大教堂', x: 100, y: 200, priority: 1000, alwaysShow: true },
      { id: 'p2', name: '梵蒂冈博物馆与西斯廷礼拜堂', x: 102, y: 146, priority: 499 }
    ];

    // Mobile 358px wide map frame (< 520px): only selected pin shows label
    const narrow = computeLabelPlacements(items, { viewportWidth: 358, viewportHeight: 380 });
    expect(narrow.get('p1')?.showLabel).toBe(true);
    expect(narrow.get('p2')?.showLabel).toBe(false);

    // Desktop 760px wide map frame: both show labels without overlapping each other or pins
    const desktop = computeLabelPlacements(items, { viewportWidth: 760, viewportHeight: 540 });
    expect(desktop.get('p1')?.showLabel).toBe(true);
    expect(desktop.get('p2')?.showLabel).toBe(true);
    expect(desktop.get('p2')?.placement).not.toBe('bottom'); // bottom would collide with p1 right below
  });

  it('computes exact contain-fitted pixel box matching image aspect ratio across portrait and landscape viewports', () => {
    // Portrait mobile stage (344x395) with 4:3 Rome map -> width-constrained 344x258
    const portraitFit = computeContainBox(344, 395, 4 / 3);
    expect(portraitFit.width).toBeCloseTo(344, 5);
    expect(portraitFit.height).toBeCloseTo(258, 5);
    expect(portraitFit.width / portraitFit.height).toBeCloseTo(4 / 3, 5);

    // Landscape desktop stage (960x480) with 4:3 map -> height-constrained 640x480
    const landscapeFit = computeContainBox(960, 480, 4 / 3);
    expect(landscapeFit.width).toBeCloseTo(640, 5);
    expect(landscapeFit.height).toBeCloseTo(480, 5);
    expect(landscapeFit.width / landscapeFit.height).toBeCloseTo(4 / 3, 5);

    // Ultra-wide 16:9 image in desktop stage (800x480) -> width-constrained 800x450
    const wideFit = computeContainBox(800, 480, 16 / 9);
    expect(wideFit.width).toBeCloseTo(800, 5);
    expect(wideFit.height).toBeCloseTo(450, 5);

    // Guard against zero / negative container dimensions
    expect(computeContainBox(0, 400, 4 / 3)).toEqual({ width: 0, height: 0 });
    expect(computeContainBox(300, -10, 4 / 3)).toEqual({ width: 0, height: 0 });
  });

  it('formats WGS-84 coordinates with proper N/S and E/W hemispheres', () => {
    expect(formatLatitude(41.912)).toBe('41.912°N');
    expect(formatLongitude(12.445)).toBe('12.445°E');
    expect(formatLatitude(-33.868)).toBe('33.868°S');
    expect(formatLongitude(-74.006)).toBe('74.006°W');
    expect(formatLatitude(0)).toBe('0.000°N');
    expect(formatLatitude(-0.0001)).toBe('0.000°N');
    expect(formatLongitude(-0.0001)).toBe('0.000°E');
  });

  it('keeps built-in Rome illustrated SVG free of duplicate static landmark dots and labels', () => {
    const svgPath = path.resolve(process.cwd(), 'public/sample/rome-illustrated-map.svg');
    const svg = fs.readFileSync(svgPath, 'utf8');
    const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
    const textContent = Array.from(doc.getElementsByTagName('text'))
      .map((el) => el.textContent ?? '')
      .join(' ');
    expect(textContent).toContain('ILLUSTRATED BASE MAP');
    for (const duplicateLabel of [
      '圣伯多禄大教堂',
      '圣天使堡',
      '万神殿',
      'Hotel Smeraldo',
      'Da Enzo al 29',
      'Roma Termini'
    ]) {
      expect(textContent).not.toContain(duplicateLabel);
    }
    // No baked static landmark circles (radius 6–12)
    const landmarkCircles = Array.from(doc.getElementsByTagName('circle')).filter((el) => {
      const r = Number(el.getAttribute('r') ?? 0);
      return r >= 6 && r <= 12;
    });
    expect(landmarkCircles).toHaveLength(0);
  });

  it('nudges secondary freeform note pins away from fixed place pins and respects label exclusion rects (m4)', () => {
    const obstacles = [
      { x: 200, y: 200 },
      { x: 246, y: 200 }
    ];
    const result = separateSecondaryPoints(
      [
        { id: 'note-near', x: 205, y: 204 },
        { id: 'note-coincident', x: 200, y: 200 },
        { id: 'note-far', x: 460, y: 120 }
      ],
      obstacles,
      {
        minObstacleDistancePx: 46,
        minPeerDistancePx: 32,
        boundsWidth: 600,
        boundsHeight: 400,
        edgePadding: 20
      }
    );
    const byId = new Map(result.map((r) => [r.id, r]));
    const near = byId.get('note-near')!;
    const coincident = byId.get('note-coincident')!;
    const far = byId.get('note-far')!;

    for (const obs of obstacles) {
      expect(Math.hypot(near.x - obs.x, near.y - obs.y)).toBeGreaterThanOrEqual(45.5);
      expect(Math.hypot(coincident.x - obs.x, coincident.y - obs.y)).toBeGreaterThanOrEqual(45.5);
    }
    expect(Math.hypot(near.x - coincident.x, near.y - coincident.y)).toBeGreaterThanOrEqual(31.5);
    expect(near.anchorX).toBe(205);
    expect(near.anchorY).toBe(204);
    expect(near.offsetDistance).toBeGreaterThan(4);
    expect(far.offsetDistance).toBe(0);

    // Label placement avoids exclusion rects placed where a note pin sits
    const labels = computeLabelPlacements(
      [{ id: 'hotel', name: 'Hotel Smeraldo Roma', x: 300, y: 260, priority: 100, alwaysShow: true }],
      {
        viewportWidth: 700,
        viewportHeight: 500,
        exclusionRects: [{ left: 260, top: 265, right: 340, bottom: 300 }] // blocks 'bottom'
      }
    );
    expect(labels.get('hotel')?.showLabel).toBe(true);
    expect(labels.get('hotel')?.placement).not.toBe('bottom');
  });
});
