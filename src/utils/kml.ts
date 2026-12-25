import { PLACE_CATEGORIES } from '../types/index.ts';
import type { GeoPoint, GuideDay, Place, PlaceCategory, TripArchive } from '../types/index.ts';
import { PLACE_CATEGORY_LABELS } from './labels.ts';
import { createEntityId } from './image.ts';
import { haversineMeters } from './mapGeometry.ts';

const KML_NS = 'http://www.opengis.net/kml/2.2';

export type KmlExportGroupBy = 'day' | 'category';

export interface KmlExportOptions {
  groupBy?: KmlExportGroupBy;
  documentName?: string;
}

export interface KmlImportOptions {
  existingPlaceIds?: ReadonlySet<string> | readonly string[];
  cityId?: string;
  idPrefix?: string;
}

export interface KmlSkippedItem {
  name: string;
  reason: string;
}

export type KmlParseResult =
  | {
      ok: true;
      documentName?: string;
      places: Place[];
      skipped: KmlSkippedItem[];
    }
  | {
      ok: false;
      error: string;
      skipped: KmlSkippedItem[];
    };

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function isValidLatLng(lat: number, lng: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}

const HTML_TAG_NAMES =
  'a|abbr|article|b|blockquote|br|center|code|dd|div|dl|dt|em|font|footer|h[1-6]|header|hr|i|img|li|ol|p|pre|s|section|small|span|strong|sub|sup|table|tbody|td|tfoot|th|thead|tr|u|ul';
const BLOCK_END_TAG_RE = /<\/(?:p|div|li|tr|h[1-6]|blockquote|section|article|header|footer)>/gi;
const KNOWN_HTML_TAG_TEST_RE = new RegExp(`</?(?:${HTML_TAG_NAMES})(?:\\s[^<>]*)?\\s*/?>`, 'i');
const KNOWN_HTML_TAG_GLOBAL_RE = new RegExp(`</?(?:${HTML_TAG_NAMES})(?:\\s[^<>]*)?\\s*/?>`, 'gi');
const HTML_ENTITY_RE = /&(#x[0-9a-f]+|#\d+|nbsp|amp|lt|gt|quot|apos|#39);/gi;

function decodeHtmlEntitiesOnce(text: string): string {
  return text.replace(HTML_ENTITY_RE, (match, entity: string) => {
    const lower = entity.toLowerCase();
    if (lower === 'nbsp') return ' ';
    if (lower === 'amp') return '&';
    if (lower === 'lt') return '<';
    if (lower === 'gt') return '>';
    if (lower === 'quot') return '"';
    if (lower === 'apos' || lower === '#39') return "'";
    if (lower.startsWith('#x')) {
      const code = Number.parseInt(lower.slice(2), 16);
      return Number.isFinite(code) && code >= 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : match;
    }
    if (lower.startsWith('#')) {
      const code = Number.parseInt(lower.slice(1), 10);
      return Number.isFinite(code) && code >= 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : match;
    }
    return match;
  });
}

function hasCdataChild(parent: Element, localName: string): boolean {
  for (const child of Array.from(parent.children)) {
    if (child.localName === localName) {
      return Array.from(child.childNodes).some((node) => node.nodeType === 4);
    }
  }
  return false;
}

/**
 * Strip known HTML tags & normalize whitespace from KML CDATA/HTML descriptions
 * (commonly emitted by Google My Maps) without stripping literal non-HTML `<word>`
 * tokens or double-decoding already-decoded XML entities such as `&amp;lt;`.
 */
function stripHtmlToPlainText(raw: string, options?: { fromCdata?: boolean }): string {
  if (!raw) return '';
  const hasHtml = KNOWN_HTML_TAG_TEST_RE.test(raw);
  let text = raw;
  if (hasHtml) {
    text = text
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(BLOCK_END_TAG_RE, '\n')
      .replace(KNOWN_HTML_TAG_GLOBAL_RE, '');
  }

  if (hasHtml || options?.fromCdata) {
    text = decodeHtmlEntitiesOnce(text);
  }

  return text
    .split('\n')
    .map((line) => line.trim())
    .filter((line, idx, arr) => line.length > 0 || (idx > 0 && arr[idx - 1].length > 0))
    .join('\n')
    .trim();
}

function isPlaceCategory(value: string): value is PlaceCategory {
  return (PLACE_CATEGORIES as readonly string[]).includes(value);
}

const CATEGORY_LABEL_TO_ID = new Map<string, PlaceCategory>(
  (Object.entries(PLACE_CATEGORY_LABELS) as Array<[PlaceCategory, string]>).map(([k, v]) => [v, k])
);

function inferPlaceCategory(
  explicitCategory: string | undefined,
  folderName: string | undefined,
  name: string,
  description: string
): PlaceCategory {
  if (explicitCategory) {
    const normalized = explicitCategory.trim().toLowerCase();
    if (isPlaceCategory(normalized)) return normalized;
    const fromLabel = CATEGORY_LABEL_TO_ID.get(explicitCategory.trim());
    if (fromLabel) return fromLabel;
  }

  const folderText = (folderName ?? '').trim();
  if (folderText) {
    const fromFolderLabel = CATEGORY_LABEL_TO_ID.get(folderText);
    if (fromFolderLabel) return fromFolderLabel;
  }

  const corpus = `${folderText} ${name} ${description}`.toLowerCase();
  if (/(hotel|hostel|inn|resort|lodging|b&b|airbnb|酒店|民宿|旅馆|住宿|下榻)/.test(corpus)) {
    return 'hotel';
  }
  if (/(station|termini|airport|metro|subway|train|ferry|port|bus|transit|车站|火车站|机场|地铁|码头|交通)/.test(corpus)) {
    return 'transit';
  }
  if (/(cafe|coffee|espresso|bakery|pasticceria|gelato|tea house|咖啡|烘焙|茶室|甜品)/.test(corpus)) {
    return 'cafe';
  }
  if (/(restaurant|trattoria|osteria|pizzeria|bistro|ramen|sushi|izakaya|dining|餐厅|小馆|饭店|料理|拉面|美食|晚餐|午餐)/.test(corpus)) {
    return 'restaurant';
  }
  if (/(museum|gallery|museo|musei|exhibition|博物馆|美术馆|画廊|展馆)/.test(corpus)) {
    return 'museum';
  }
  if (/(shop|market|store|boutique|bookshop|书店|市集|市场|商店|购物|小店)/.test(corpus)) {
    return 'shop';
  }
  if (/(neighborhood|district|quarter|piazza|plaza|square|street|街区|广场|老城|小巷)/.test(corpus)) {
    return 'neighborhood';
  }
  if (/(basilica|church|cathedral|temple|shrine|castle|palace|park|garden|tower|bridge|monument|ruins|pantheon|colosseum|attraction|教堂|神庙|神社|城堡|宫殿|公园|景点|遗迹|穹顶|观景)/.test(corpus)) {
    return 'attraction';
  }
  return 'other';
}

/**
 * Parse KML `<coordinates>` string into a WGS-84 GeoPoint.
 * Note: KML coordinate order is strictly `lng,lat[,alt]`.
 */
export function parseKmlCoordinates(raw: string): GeoPoint | null {
  const normalized = raw.trim().replace(/\s*,\s*/g, ',');
  const firstTuple = normalized.split(/\s+/)[0];
  if (!firstTuple) return null;
  const parts = firstTuple.split(',').map((s) => s.trim());
  if (parts.length < 2) return null;
  const lng = Number(parts[0]);
  const lat = Number(parts[1]);
  if (parts[0] === '' || parts[1] === '' || !isValidLatLng(lat, lng)) {
    return null;
  }
  return { lat, lng };
}

function getDirectChildText(parent: Element, localName: string): string | undefined {
  for (const child of Array.from(parent.children)) {
    if (child.localName === localName) {
      return child.textContent ?? undefined;
    }
  }
  return undefined;
}

function extractExtendedData(placemark: Element): Map<string, string> {
  const map = new Map<string, string>();
  const dataNodes = placemark.getElementsByTagName('*');
  for (const el of Array.from(dataNodes)) {
    if (el.localName === 'Data') {
      const key = el.getAttribute('name')?.trim();
      const val = getDirectChildText(el, 'value')?.trim();
      if (key && val) {
        map.set(key, val);
      }
    } else if (el.localName === 'SimpleData') {
      const key = el.getAttribute('name')?.trim();
      const val = el.textContent?.trim();
      if (key && val) {
        map.set(key, val);
      }
    }
  }
  return map;
}

function findEnclosingFolderName(placemark: Element): string | undefined {
  let cursor: Element | null = placemark.parentElement;
  while (cursor) {
    if (cursor.localName === 'Folder') {
      const name = getDirectChildText(cursor, 'name')?.trim();
      if (name) return name;
    }
    cursor = cursor.parentElement;
  }
  return undefined;
}

/**
 * Parse a standard KML 2.2 document (including Google My Maps exports)
 * into Tour Guide `Place` entries with clear Chinese error reporting.
 */
export function parseKmlToPlaces(
  xmlText: string,
  options: KmlImportOptions = {}
): KmlParseResult {
  const skipped: KmlSkippedItem[] = [];
  const trimmed = xmlText.trim();
  if (!trimmed) {
    return { ok: false, error: 'KML 文件内容为空，请选择有效的 .kml 文件。', skipped };
  }

  if (typeof DOMParser === 'undefined') {
    return { ok: false, error: '当前环境不支持 XML 解析，请在现代浏览器中导入 KML。', skipped };
  }

  let doc: Document;
  try {
    doc = new DOMParser().parseFromString(trimmed, 'application/xml');
  } catch {
    return { ok: false, error: '无法解析 KML 文件，请检查文件是否为标准 XML 格式。', skipped };
  }

  const parseError = doc.getElementsByTagName('parsererror')[0];
  if (parseError) {
    return {
      ok: false,
      error: 'KML 文件格式有误（XML 解析失败），请确认文件完整且未损坏。',
      skipped
    };
  }

  const root = doc.documentElement;
  if (!root || root.localName.toLowerCase() !== 'kml') {
    return {
      ok: false,
      error: '该文件不是有效的 KML 地图文件（缺少 <kml> 根节点）。若为 KMZ 压缩包，请先解压出 .kml 文件。',
      skipped
    };
  }

  const documentEl = Array.from(doc.getElementsByTagName('*')).find(
    (el) => el.localName === 'Document'
  );
  const documentName = documentEl ? getDirectChildText(documentEl, 'name')?.trim() : undefined;

  const placemarks = Array.from(doc.getElementsByTagName('*')).filter(
    (el) => el.localName === 'Placemark'
  );

  if (placemarks.length === 0) {
    return {
      ok: false,
      error: 'KML 文件中未找到任何地标（<Placemark>）。',
      skipped
    };
  }

  const usedIds = new Set<string>(options.existingPlaceIds ?? []);
  const places: Place[] = [];

  for (const pm of placemarks) {
    const rawName = getDirectChildText(pm, 'name')?.trim() ?? '';
    const displayName = rawName || '未命名地标';

    const pointEl = Array.from(pm.getElementsByTagName('*')).find(
      (el) => el.localName === 'Point'
    );
    if (!pointEl) {
      const hasLine = Array.from(pm.getElementsByTagName('*')).some(
        (el) => el.localName === 'LineString'
      );
      const hasPoly = Array.from(pm.getElementsByTagName('*')).some(
        (el) => el.localName === 'Polygon'
      );
      skipped.push({
        name: displayName,
        reason: hasLine
          ? '非点状地标（折线路径，已跳过）'
          : hasPoly
            ? '非点状地标（多边形区域，已跳过）'
            : '缺少点坐标（<Point>）'
      });
      continue;
    }

    const coordEl = Array.from(pointEl.getElementsByTagName('*')).find(
      (el) => el.localName === 'coordinates'
    );
    const coords = coordEl?.textContent ? parseKmlCoordinates(coordEl.textContent) : null;
    if (!coords) {
      skipped.push({
        name: displayName,
        reason: '坐标缺失或超出有效经纬度范围'
      });
      continue;
    }

    const ext = extractExtendedData(pm);
    const folderName = findEnclosingFolderName(pm);
    const rawDesc = getDirectChildText(pm, 'description') ?? '';
    const cleanedDesc = stripHtmlToPlainText(rawDesc, {
      fromCdata: hasCdataChild(pm, 'description')
    });

    const extSummary = ext.get('summary')?.trim();
    const extLocalName = ext.get('localName')?.trim();
    const extAddress = ext.get('address')?.trim() || getDirectChildText(pm, 'address')?.trim();
    const extOpeningHours = ext.get('openingHours')?.trim();
    const extBookingInfo = ext.get('bookingInfo')?.trim();
    const extCategory = ext.get('category')?.trim();
    const extTipsRaw = ext.get('tips')?.trim();

    const summary =
      extSummary ||
      (cleanedDesc.length > 0
        ? cleanedDesc.length > 240
          ? `${cleanedDesc.slice(0, 237)}...`
          : cleanedDesc
        : `从 KML${folderName ? `「${folderName}」` : ''}导入的地点`);

    const extDescription = ext.get('description')?.trim();
    const description = extSummary
      ? extDescription || undefined
      : cleanedDesc.length > 0 && cleanedDesc !== summary
        ? cleanedDesc
        : extDescription || undefined;

    const category = inferPlaceCategory(extCategory, folderName, displayName, cleanedDesc);

    const prefix = options.idPrefix ?? 'place-kml';
    let id = createEntityId(prefix);
    while (usedIds.has(id)) {
      id = createEntityId(prefix);
    }
    usedIds.add(id);

    const place: Place = {
      id,
      name: displayName,
      category,
      summary,
      coordinates: coords,
      ...(extLocalName ? { localName: extLocalName } : {}),
      ...(options.cityId ? { cityId: options.cityId } : {}),
      ...(description ? { description } : {}),
      ...(extAddress ? { address: extAddress } : {}),
      ...(extOpeningHours ? { openingHours: extOpeningHours } : {}),
      ...(extBookingInfo ? { bookingInfo: extBookingInfo } : {}),
      ...(extTipsRaw
        ? {
            tips: extTipsRaw
              .split('\n')
              .map((t) => t.trim())
              .filter(Boolean)
          }
        : {}),
      tags: ['KML导入', ...(folderName && !extCategory ? [folderName] : [])]
    };

    places.push(place);
  }

  if (places.length === 0) {
    return {
      ok: false,
      error: `KML 中未找到有效的点坐标地标（已跳过 ${skipped.length} 项）。`,
      skipped
    };
  }

  return {
    ok: true,
    documentName,
    places,
    skipped
  };
}

/** Category color hints in KML `AABBGGRR` hex format for Google My Maps compatibility. */
const KML_CATEGORY_COLORS: Record<PlaceCategory, string> = {
  attraction: 'ff324ab8',
  museum: 'ff826b4d',
  restaurant: 'ff476e5b',
  cafe: 'ff2276b5',
  hotel: 'ff20348f',
  transit: 'ff6e4a2c',
  neighborhood: 'ff607284',
  shop: 'ff2d6dc2',
  other: 'ff3b4b5c'
};

function buildPlaceDescriptionHtml(place: Place, dayNumbers: readonly number[]): string {
  const lines: string[] = [];
  if (place.localName) lines.push(place.localName);
  if (dayNumbers.length > 0) {
    lines.push(`所属日程：${dayNumbers.map((d) => `第${d}天`).join('、')}`);
  }
  lines.push(place.summary);
  if (place.description && place.description !== place.summary) {
    lines.push(place.description);
  }
  if (place.address) lines.push(`地址：${place.address}`);
  if (place.openingHours) lines.push(`开放时间：${place.openingHours}`);
  if (place.bookingInfo) lines.push(`预约/门票：${place.bookingInfo}`);
  if (place.highlights && place.highlights.length > 0) {
    lines.push(`看点：${place.highlights.map((h) => h.title).join(' / ')}`);
  }
  if (place.recommendedDishes && place.recommendedDishes.length > 0) {
    lines.push(`推荐菜：${place.recommendedDishes.map((d) => d.name).join(' / ')}`);
  }
  return lines.join('\n');
}

function buildPlacemarkXml(place: Place, dayNumbers: readonly number[]): string {
  const extEntries: Array<[string, string]> = [
    ['category', place.category],
    ['categoryLabel', PLACE_CATEGORY_LABELS[place.category]],
    ['summary', place.summary]
  ];
  if (place.localName) extEntries.push(['localName', place.localName]);
  if (place.address) extEntries.push(['address', place.address]);
  if (place.openingHours) extEntries.push(['openingHours', place.openingHours]);
  if (place.bookingInfo) extEntries.push(['bookingInfo', place.bookingInfo]);
  if (place.description) extEntries.push(['description', place.description]);
  if (place.tips && place.tips.length > 0) extEntries.push(['tips', place.tips.join('\n')]);
  if (dayNumbers.length > 0) extEntries.push(['dayNumbers', dayNumbers.join(',')]);

  const extendedDataXml = extEntries
    .map(
      ([k, v]) =>
        `        <Data name="${escapeXml(k)}">\n          <value>${escapeXml(v)}</value>\n        </Data>`
    )
    .join('\n');

  const desc = buildPlaceDescriptionHtml(place, dayNumbers);
  const { lat, lng } = place.coordinates;

  return [
    '      <Placemark>',
    `        <name>${escapeXml(place.name)}</name>`,
    `        <description>${escapeXml(desc)}</description>`,
    `        <styleUrl>#style-${place.category}</styleUrl>`,
    '        <ExtendedData>',
    extendedDataXml,
    '        </ExtendedData>',
    '        <Point>',
    `          <coordinates>${lng.toFixed(6)},${lat.toFixed(6)},0</coordinates>`,
    '        </Point>',
    '      </Placemark>'
  ].join('\n');
}

function collectPlaceDayMap(days: readonly GuideDay[]): Map<string, number[]> {
  const map = new Map<string, number[]>();
  for (const day of days) {
    for (const item of day.items) {
      if (!item.placeId) continue;
      const list = map.get(item.placeId) ?? [];
      if (!list.includes(day.dayNumber)) {
        list.push(day.dayNumber);
      }
      map.set(item.placeId, list);
    }
  }
  return map;
}

/**
 * Export valid WGS-84 places of a TripArchive to standard KML 2.2
 * compatible with Google My Maps import.
 */
export function exportTripToKml(
  trip: TripArchive,
  options: KmlExportOptions = {}
): string {
  const groupBy = options.groupBy ?? 'day';
  const docName = options.documentName ?? trip.meta.title;
  const validPlaces = trip.guide.places.filter((p) =>
    isValidLatLng(p.coordinates.lat, p.coordinates.lng)
  );
  const placesById = new Map(validPlaces.map((p) => [p.id, p]));
  const placeDayMap = collectPlaceDayMap(trip.guide.days);

  const stylesXml = PLACE_CATEGORIES.map((category) => {
    const color = KML_CATEGORY_COLORS[category];
    return [
      `    <Style id="style-${category}">`,
      '      <IconStyle>',
      `        <color>${color}</color>`,
      '        <scale>1.1</scale>',
      '      </IconStyle>',
      '    </Style>'
    ].join('\n');
  }).join('\n');

  const folders: string[] = [];

  if (groupBy === 'day') {
    const placedIds = new Set<string>();
    const sortedDays = [...trip.guide.days].sort((a, b) => a.dayNumber - b.dayNumber);
    for (const day of sortedDays) {
      const dayPlaces: Place[] = [];
      for (const item of day.items) {
        // Keep each place unique across all day folders while preserving all day memberships in metadata/description.
        if (!item.placeId || placedIds.has(item.placeId)) continue;
        const place = placesById.get(item.placeId);
        if (!place) continue;
        placedIds.add(item.placeId);
        dayPlaces.push(place);
      }
      if (dayPlaces.length === 0) continue;
      const folderTitle = `第 ${day.dayNumber} 天 · ${day.title}`;
      const placemarksXml = dayPlaces
        .map((p) => buildPlacemarkXml(p, placeDayMap.get(p.id) ?? [day.dayNumber]))
        .join('\n');
      folders.push(
        [
          '    <Folder>',
          `      <name>${escapeXml(folderTitle)}</name>`,
          placemarksXml,
          '    </Folder>'
        ].join('\n')
      );
    }

    const unscheduled = validPlaces.filter((p) => !placedIds.has(p.id));
    if (unscheduled.length > 0) {
      const placemarksXml = unscheduled
        .map((p) => buildPlacemarkXml(p, placeDayMap.get(p.id) ?? []))
        .join('\n');
      folders.push(
        [
          '    <Folder>',
          '      <name>未排期地点</name>',
          placemarksXml,
          '    </Folder>'
        ].join('\n')
      );
    }
  } else {
    for (const category of PLACE_CATEGORIES) {
      const list = validPlaces.filter((p) => p.category === category);
      if (list.length === 0) continue;
      const placemarksXml = list
        .map((p) => buildPlacemarkXml(p, placeDayMap.get(p.id) ?? []))
        .join('\n');
      folders.push(
        [
          '    <Folder>',
          `      <name>${escapeXml(PLACE_CATEGORY_LABELS[category])}</name>`,
          placemarksXml,
          '    </Folder>'
        ].join('\n')
      );
    }
  }

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<kml xmlns="${KML_NS}">`,
    '  <Document>',
    `    <name>${escapeXml(docName)}</name>`,
    `    <description>${escapeXml(trip.meta.destination)}</description>`,
    stylesXml,
    ...folders,
    '  </Document>',
    '</kml>'
  ].join('\n');
}

/**
 * Detect imported KML places that likely duplicate existing trip places
 * (same trimmed case-insensitive name within `maxDistanceMeters`).
 */
export function findDuplicatePlaceMatches(
  candidates: readonly Place[],
  existing: readonly Place[],
  maxDistanceMeters = 80
): Set<string> {
  const duplicateIds = new Set<string>();
  const existingNormalized = existing.map((p) => ({
    name: p.name.trim().toLowerCase(),
    coordinates: p.coordinates
  }));

  for (const candidate of candidates) {
    const nameKey = candidate.name.trim().toLowerCase();
    if (!nameKey) continue;
    const isDup = existingNormalized.some(
      (ex) =>
        ex.name === nameKey &&
        haversineMeters(candidate.coordinates, ex.coordinates) <= maxDistanceMeters
    );
    if (isDup) {
      duplicateIds.add(candidate.id);
    }
  }
  return duplicateIds;
}

/** Build a clean filesystem-safe `.kml` filename for a trip. */
export function buildKmlFileName(tripTitle: string): string {
  const safe = tripTitle
    .replace(/[\\/:*?"<>|]+/g, '-')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60);
  return `${safe || 'tour-guide-map'}.kml`;
}

/** Trigger a browser download for a generated KML string. */
export function downloadKmlFile(fileName: string, kmlContent: string): void {
  if (typeof document === 'undefined' || typeof URL.createObjectURL !== 'function') {
    return;
  }
  const blob = new Blob([kmlContent], {
    type: 'application/vnd.google-earth.kml+xml;charset=utf-8'
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName.endsWith('.kml') ? fileName : `${fileName}.kml`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 1000);
}
