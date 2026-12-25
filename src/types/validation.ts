import { SUPPORTED_SCHEMA_MAJOR } from './common.ts';
import type { GeoPoint, ImageRef } from './common.ts';
import { PLACE_CATEGORIES, TRANSPORT_MODES } from './guide.ts';
import type { GuideLayer } from './guide.ts';
import { MEDIA_KINDS } from './journal.ts';
import type { JournalLayer } from './journal.ts';
import { MEMORY_ORGANIZATIONS } from './memory.ts';
import type { MemoryLayer } from './memory.ts';
import type {
  GuidePackageDocument,
  MemoryImportDocument,
  TripExportDocument
} from './packages.ts';
import { THEME_IDS } from './theme.ts';
import type { ThemeColorOverrides } from './theme.ts';
import type { TripArchive, TripMeta } from './trip.ts';

export interface ValidationIssue {
  path: string;
  message: string;
}

export type ValidationResult<T> =
  | { ok: true; data: T; issues: [] }
  | { ok: false; issues: ValidationIssue[] };

const SEMVER_RE = /^(\d+)\.(\d+)\.(\d+)$/;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const ISO_DATETIME_RE =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/;

const VALID_THEME_OVERRIDE_KEYS: ReadonlySet<string> = new Set<keyof ThemeColorOverrides>([
  'bgCanvas',
  'bgSurface',
  'bgElevated',
  'bgSubtle',
  'textPrimary',
  'textSecondary',
  'textMuted',
  'textOnAccent',
  'accentPrimary',
  'accentSecondary',
  'accentSoft',
  'borderSubtle',
  'borderStrong',
  'mapWater',
  'mapLand',
  'mapRoad',
  'mapRoute',
  'mapPin',
  'mapPinActive'
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

export function isValidDateString(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const match = DATE_RE.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const d = new Date(Date.UTC(year, month - 1, day));
  return (
    d.getUTCFullYear() === year &&
    d.getUTCMonth() === month - 1 &&
    d.getUTCDate() === day
  );
}

export function isValidIsoDateTime(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  if (!ISO_DATETIME_RE.test(value)) return false;
  return Number.isFinite(Date.parse(value));
}

function validateSchemaVersion(
  value: unknown,
  path: string,
  issues: ValidationIssue[]
): void {
  if (typeof value !== 'string') {
    issues.push({ path, message: 'schemaVersion 必须是形如 "1.0.0" 的语义化版本字符串' });
    return;
  }
  const match = SEMVER_RE.exec(value);
  if (!match) {
    issues.push({ path, message: `schemaVersion "${value}" 不是有效的 semver 版本号` });
    return;
  }
  const major = Number(match[1]);
  if (major !== SUPPORTED_SCHEMA_MAJOR) {
    issues.push({
      path,
      message: `不支持的 schemaVersion 主版本 ${major}，当前仅支持 ${SUPPORTED_SCHEMA_MAJOR}.x.x`
    });
  }
}

function validateGeoPoint(
  value: unknown,
  path: string,
  issues: ValidationIssue[]
): value is GeoPoint {
  if (!isRecord(value)) {
    issues.push({ path, message: '坐标必须是包含 lat 与 lng 的对象' });
    return false;
  }
  const { lat, lng } = value;
  let valid = true;
  if (typeof lat !== 'number' || !Number.isFinite(lat) || lat < -90 || lat > 90) {
    issues.push({ path: `${path}.lat`, message: '纬度 lat 必须是 [-90, 90] 范围内的有限数值' });
    valid = false;
  }
  if (typeof lng !== 'number' || !Number.isFinite(lng) || lng < -180 || lng > 180) {
    issues.push({ path: `${path}.lng`, message: '经度 lng 必须是 [-180, 180] 范围内的有限数值' });
    valid = false;
  }
  return valid;
}

function validateImageRef(
  value: unknown,
  path: string,
  issues: ValidationIssue[]
): value is ImageRef {
  if (!isRecord(value)) {
    issues.push({ path, message: '图片引用必须是对象' });
    return false;
  }
  if (!isNonEmptyString(value.src)) {
    issues.push({ path: `${path}.src`, message: '图片引用 src 必须为非空字符串' });
  }
  if (typeof value.alt !== 'string') {
    issues.push({ path: `${path}.alt`, message: '图片引用 alt 必须为字符串' });
  }
  if (value.caption !== undefined && typeof value.caption !== 'string') {
    issues.push({ path: `${path}.caption`, message: '图片说明 caption 必须为字符串' });
  }
  if (value.mediaId !== undefined && !isNonEmptyString(value.mediaId)) {
    issues.push({ path: `${path}.mediaId`, message: '图片 mediaId 若提供则必须为非空字符串' });
  }
  return true;
}

function validateImageRefArray(
  value: unknown,
  path: string,
  issues: ValidationIssue[]
): void {
  if (value === undefined) return;
  if (!Array.isArray(value)) {
    issues.push({ path, message: '图片列表必须是数组' });
    return;
  }
  value.forEach((item, index) => {
    validateImageRef(item, `${path}[${index}]`, issues);
  });
}

function validateThemeOverride(
  value: unknown,
  path: string,
  issues: ValidationIssue[]
): void {
  if (value === undefined) return;
  if (!isRecord(value)) {
    issues.push({ path, message: 'themeOverride 必须是对象' });
    return;
  }
  for (const [key, val] of Object.entries(value)) {
    if (!VALID_THEME_OVERRIDE_KEYS.has(key)) {
      issues.push({
        path: `${path}.${key}`,
        message: `未知的 themeOverride 语义键 "${key}"`
      });
    } else if (val !== undefined && !isNonEmptyString(val)) {
      issues.push({
        path: `${path}.${key}`,
        message: 'themeOverride 色值必须为非空字符串'
      });
    }
  }
}

function validateHandDrawnMap(
  value: unknown,
  mapPath: string,
  issues: ValidationIssue[]
): void {
  if (value === undefined) return;
  if (!isRecord(value)) {
    issues.push({ path: mapPath, message: 'handDrawnMap 必须是对象' });
    return;
  }
  if (!isNonEmptyString(value.imageSrc)) {
    issues.push({ path: `${mapPath}.imageSrc`, message: 'handDrawnMap.imageSrc 必须为非空字符串' });
  }
  if (!isRecord(value.bounds)) {
    issues.push({ path: `${mapPath}.bounds`, message: 'handDrawnMap.bounds 必须是包含 north/south/east/west 的对象' });
  } else {
    const { north, south, east, west } = value.bounds;
    const numsValid =
      typeof north === 'number' &&
      typeof south === 'number' &&
      typeof east === 'number' &&
      typeof west === 'number' &&
      Number.isFinite(north) &&
      Number.isFinite(south) &&
      Number.isFinite(east) &&
      Number.isFinite(west);
    if (!numsValid) {
      issues.push({ path: `${mapPath}.bounds`, message: 'handDrawnMap.bounds 四个边界值必须为有限数值' });
    } else {
      if (north <= south || north > 90 || south < -90) {
        issues.push({ path: `${mapPath}.bounds`, message: '纬度边界必须满足 -90 <= south < north <= 90' });
      }
      if (east <= west || east > 180 || west < -180) {
        issues.push({ path: `${mapPath}.bounds`, message: '经度边界必须满足 -180 <= west < east <= 180' });
      }
    }
  }
  if (
    value.opacity !== undefined &&
    (typeof value.opacity !== 'number' || value.opacity < 0 || value.opacity > 1)
  ) {
    issues.push({ path: `${mapPath}.opacity`, message: 'handDrawnMap.opacity 必须在 [0, 1] 范围内' });
  }
}

function validateCityIdRef(
  cityId: unknown,
  path: string,
  cityIds: Set<string>,
  issues: ValidationIssue[],
  label: string
): void {
  if (cityId === undefined) return;
  if (!isNonEmptyString(cityId) || !cityIds.has(cityId)) {
    issues.push({
      path,
      message: `${label}引用的 cityId "${String(cityId)}" 在 guide.cities 中不存在`
    });
  }
}

function validateTripMeta(
  value: unknown,
  path: string,
  issues: ValidationIssue[]
): value is TripMeta {
  if (!isRecord(value)) {
    issues.push({ path, message: 'meta 必须是对象' });
    return false;
  }

  if (!isNonEmptyString(value.id)) {
    issues.push({ path: `${path}.id`, message: '行程 id 必须为非空字符串' });
  }
  if (!isNonEmptyString(value.title)) {
    issues.push({ path: `${path}.title`, message: '行程标题 title 必须为非空字符串' });
  }
  if (!isNonEmptyString(value.destination)) {
    issues.push({ path: `${path}.destination`, message: '目的地 destination 必须为非空字符串' });
  }

  const startValid = isValidDateString(value.startDate);
  const endValid = isValidDateString(value.endDate);
  if (!startValid) {
    issues.push({ path: `${path}.startDate`, message: 'startDate 必须是有效的 YYYY-MM-DD 日期' });
  }
  if (!endValid) {
    issues.push({ path: `${path}.endDate`, message: 'endDate 必须是有效的 YYYY-MM-DD 日期' });
  }
  if (startValid && endValid && (value.startDate as string) > (value.endDate as string)) {
    issues.push({ path: `${path}.endDate`, message: 'endDate 不能早于 startDate' });
  }

  if (typeof value.themeId !== 'string' || !(THEME_IDS as readonly string[]).includes(value.themeId)) {
    issues.push({
      path: `${path}.themeId`,
      message: `themeId 必须是内置主题之一: ${THEME_IDS.join(', ')}`
    });
  }

  validateThemeOverride(value.themeOverride, `${path}.themeOverride`, issues);

  if (value.coverImage !== undefined) {
    validateImageRef(value.coverImage, `${path}.coverImage`, issues);
  }

  validateHandDrawnMap(value.handDrawnMap, `${path}.handDrawnMap`, issues);

  if (!isValidIsoDateTime(value.createdAt)) {
    issues.push({ path: `${path}.createdAt`, message: 'createdAt 必须是有效的 ISO 8601 时间戳' });
  }
  if (!isValidIsoDateTime(value.updatedAt)) {
    issues.push({ path: `${path}.updatedAt`, message: 'updatedAt 必须是有效的 ISO 8601 时间戳' });
  }

  return true;
}

function validateGuideLayer(
  value: unknown,
  path: string,
  issues: ValidationIssue[]
): {
  placeIds: Set<string>;
  transportIds: Set<string>;
  accommodationIds: Set<string>;
  highlightIdsByPlace: Map<string, Set<string>>;
  allHighlightIds: Set<string>;
} {
  const cityIds = new Set<string>();
  const placeIds = new Set<string>();
  const transportIds = new Set<string>();
  const accommodationIds = new Set<string>();
  const highlightIdsByPlace = new Map<string, Set<string>>();
  const allHighlightIds = new Set<string>();

  if (!isRecord(value)) {
    issues.push({ path, message: 'guide 必须是对象' });
    return { placeIds, transportIds, accommodationIds, highlightIdsByPlace, allHighlightIds };
  }

  // Optional Cities (multi-city hierarchy)
  if (value.cities !== undefined) {
    if (!Array.isArray(value.cities)) {
      issues.push({ path: `${path}.cities`, message: 'guide.cities 必须是数组' });
    } else {
      value.cities.forEach((city, index) => {
        const cPath = `${path}.cities[${index}]`;
        if (!isRecord(city)) {
          issues.push({ path: cPath, message: '城市条目必须是对象' });
          return;
        }
        if (!isNonEmptyString(city.id)) {
          issues.push({ path: `${cPath}.id`, message: '城市 id 必须为非空字符串' });
        } else if (cityIds.has(city.id)) {
          issues.push({ path: `${cPath}.id`, message: `重复的城市 id "${city.id}"` });
        } else {
          cityIds.add(city.id);
        }
        if (!isNonEmptyString(city.name)) {
          issues.push({ path: `${cPath}.name`, message: '城市名称 name 必须为非空字符串' });
        }
        if (city.localName !== undefined && typeof city.localName !== 'string') {
          issues.push({ path: `${cPath}.localName`, message: '城市 localName 必须为字符串' });
        }
        if (city.summary !== undefined && typeof city.summary !== 'string') {
          issues.push({ path: `${cPath}.summary`, message: '城市 summary 必须为字符串' });
        }
        if (
          city.themeId !== undefined &&
          (typeof city.themeId !== 'string' || !(THEME_IDS as readonly string[]).includes(city.themeId))
        ) {
          issues.push({
            path: `${cPath}.themeId`,
            message: `城市 themeId 必须是内置主题之一: ${THEME_IDS.join(', ')}`
          });
        }
        validateThemeOverride(city.themeOverride, `${cPath}.themeOverride`, issues);
        validateHandDrawnMap(city.handDrawnMap, `${cPath}.handDrawnMap`, issues);
        if (city.coverImage !== undefined) {
          validateImageRef(city.coverImage, `${cPath}.coverImage`, issues);
        }
      });
    }
  }

  // Places
  if (!Array.isArray(value.places)) {
    issues.push({ path: `${path}.places`, message: 'guide.places 必须是数组' });
  } else {
    value.places.forEach((place, index) => {
      const pPath = `${path}.places[${index}]`;
      if (!isRecord(place)) {
        issues.push({ path: pPath, message: '地点条目必须是对象' });
        return;
      }
      if (!isNonEmptyString(place.id)) {
        issues.push({ path: `${pPath}.id`, message: '地点 id 必须为非空字符串' });
      } else if (placeIds.has(place.id)) {
        issues.push({ path: `${pPath}.id`, message: `重复的地点 id "${place.id}"` });
      } else {
        placeIds.add(place.id);
      }
      if (!isNonEmptyString(place.name)) {
        issues.push({ path: `${pPath}.name`, message: '地点名称 name 必须为非空字符串' });
      }
      if (
        typeof place.category !== 'string' ||
        !(PLACE_CATEGORIES as readonly string[]).includes(place.category)
      ) {
        issues.push({
          path: `${pPath}.category`,
          message: `地点分类 category 必须是: ${PLACE_CATEGORIES.join(', ')}`
        });
      }
      if (!isNonEmptyString(place.summary)) {
        issues.push({ path: `${pPath}.summary`, message: '地点简介 summary 必须为非空字符串' });
      }
      validateCityIdRef(place.cityId, `${pPath}.cityId`, cityIds, issues, '地点');
      validateGeoPoint(place.coordinates, `${pPath}.coordinates`, issues);
      validateImageRefArray(place.images, `${pPath}.images`, issues);

      if (place.highlights !== undefined) {
        if (!Array.isArray(place.highlights)) {
          issues.push({ path: `${pPath}.highlights`, message: 'highlights 必须是数组' });
        } else {
          const hlSet = new Set<string>();
          place.highlights.forEach((hl, hIdx) => {
            const hPath = `${pPath}.highlights[${hIdx}]`;
            if (!isRecord(hl)) {
              issues.push({ path: hPath, message: '看点条目必须是对象' });
              return;
            }
            if (!isNonEmptyString(hl.id)) {
              issues.push({ path: `${hPath}.id`, message: '看点 id 必须为非空字符串' });
            } else if (hlSet.has(hl.id)) {
              issues.push({ path: `${hPath}.id`, message: `重复的看点 id "${hl.id}"` });
            } else {
              hlSet.add(hl.id);
              allHighlightIds.add(hl.id);
            }
            if (!isNonEmptyString(hl.title)) {
              issues.push({ path: `${hPath}.title`, message: '看点标题 title 必须为非空字符串' });
            }
            if (!isNonEmptyString(hl.summary)) {
              issues.push({ path: `${hPath}.summary`, message: '看点简介 summary 必须为非空字符串' });
            }
            validateImageRefArray(hl.images, `${hPath}.images`, issues);
          });
          if (isNonEmptyString(place.id)) {
            highlightIdsByPlace.set(place.id, hlSet);
          }
        }
      }

      if (place.recommendedDishes !== undefined) {
        if (!Array.isArray(place.recommendedDishes)) {
          issues.push({ path: `${pPath}.recommendedDishes`, message: 'recommendedDishes 必须是数组' });
        } else {
          place.recommendedDishes.forEach((dish, dIdx) => {
            const dPath = `${pPath}.recommendedDishes[${dIdx}]`;
            if (!isRecord(dish) || !isNonEmptyString(dish.name)) {
              issues.push({ path: `${dPath}.name`, message: '推荐菜 name 必须为非空字符串' });
            }
          });
        }
      }
    });
  }

  // Accommodations
  if (!Array.isArray(value.accommodations)) {
    issues.push({ path: `${path}.accommodations`, message: 'guide.accommodations 必须是数组' });
  } else {
    value.accommodations.forEach((acc, index) => {
      const aPath = `${path}.accommodations[${index}]`;
      if (!isRecord(acc)) {
        issues.push({ path: aPath, message: '住宿条目必须是对象' });
        return;
      }
      if (!isNonEmptyString(acc.id)) {
        issues.push({ path: `${aPath}.id`, message: '住宿 id 必须为非空字符串' });
      } else if (accommodationIds.has(acc.id)) {
        issues.push({ path: `${aPath}.id`, message: `重复的住宿 id "${acc.id}"` });
      } else {
        accommodationIds.add(acc.id);
      }
      if (!isNonEmptyString(acc.name)) {
        issues.push({ path: `${aPath}.name`, message: '住宿名称 name 必须为非空字符串' });
      }
      if (!isNonEmptyString(acc.address)) {
        issues.push({ path: `${aPath}.address`, message: '住宿地址 address 必须为非空字符串' });
      }
      const inValid = isValidDateString(acc.checkInDate);
      const outValid = isValidDateString(acc.checkOutDate);
      if (!inValid) {
        issues.push({ path: `${aPath}.checkInDate`, message: 'checkInDate 必须是有效的 YYYY-MM-DD 日期' });
      }
      if (!outValid) {
        issues.push({ path: `${aPath}.checkOutDate`, message: 'checkOutDate 必须是有效的 YYYY-MM-DD 日期' });
      }
      if (inValid && outValid && (acc.checkInDate as string) > (acc.checkOutDate as string)) {
        issues.push({ path: `${aPath}.checkOutDate`, message: 'checkOutDate 不能早于 checkInDate' });
      }
      if (acc.coordinates !== undefined) {
        validateGeoPoint(acc.coordinates, `${aPath}.coordinates`, issues);
      }
      validateCityIdRef(acc.cityId, `${aPath}.cityId`, cityIds, issues, '住宿');
      if (
        acc.placeId !== undefined &&
        (!isNonEmptyString(acc.placeId) || !placeIds.has(acc.placeId))
      ) {
        issues.push({
          path: `${aPath}.placeId`,
          message: `住宿引用的 placeId "${String(acc.placeId)}" 在 guide.places 中不存在`
        });
      }
    });
  }

  // Transports
  if (!Array.isArray(value.transports)) {
    issues.push({ path: `${path}.transports`, message: 'guide.transports 必须是数组' });
  } else {
    value.transports.forEach((tr, index) => {
      const tPath = `${path}.transports[${index}]`;
      if (!isRecord(tr)) {
        issues.push({ path: tPath, message: '交通条目必须是对象' });
        return;
      }
      if (!isNonEmptyString(tr.id)) {
        issues.push({ path: `${tPath}.id`, message: '交通 id 必须为非空字符串' });
      } else if (transportIds.has(tr.id)) {
        issues.push({ path: `${tPath}.id`, message: `重复的交通 id "${tr.id}"` });
      } else {
        transportIds.add(tr.id);
      }
      if (
        typeof tr.mode !== 'string' ||
        !(TRANSPORT_MODES as readonly string[]).includes(tr.mode)
      ) {
        issues.push({
          path: `${tPath}.mode`,
          message: `交通方式 mode 必须是: ${TRANSPORT_MODES.join(', ')}`
        });
      }
      if (!isNonEmptyString(tr.title)) {
        issues.push({ path: `${tPath}.title`, message: '交通标题 title 必须为非空字符串' });
      }
      if (!isNonEmptyString(tr.departurePlace)) {
        issues.push({ path: `${tPath}.departurePlace`, message: '出发地 departurePlace 必须为非空字符串' });
      }
      if (!isNonEmptyString(tr.arrivalPlace)) {
        issues.push({ path: `${tPath}.arrivalPlace`, message: '目的地 arrivalPlace 必须为非空字符串' });
      }
      if (
        tr.departurePlaceId !== undefined &&
        (!isNonEmptyString(tr.departurePlaceId) || !placeIds.has(tr.departurePlaceId))
      ) {
        issues.push({
          path: `${tPath}.departurePlaceId`,
          message: `交通引用的 departurePlaceId "${String(tr.departurePlaceId)}" 在 guide.places 中不存在`
        });
      }
      if (
        tr.arrivalPlaceId !== undefined &&
        (!isNonEmptyString(tr.arrivalPlaceId) || !placeIds.has(tr.arrivalPlaceId))
      ) {
        issues.push({
          path: `${tPath}.arrivalPlaceId`,
          message: `交通引用的 arrivalPlaceId "${String(tr.arrivalPlaceId)}" 在 guide.places 中不存在`
        });
      }
      const depValid = isValidIsoDateTime(tr.departureTime);
      const arrValid = isValidIsoDateTime(tr.arrivalTime);
      if (!depValid) {
        issues.push({ path: `${tPath}.departureTime`, message: 'departureTime 必须是有效的 ISO 8601 时间戳' });
      }
      if (!arrValid) {
        issues.push({ path: `${tPath}.arrivalTime`, message: 'arrivalTime 必须是有效的 ISO 8601 时间戳' });
      }
      if (depValid && arrValid && Date.parse(tr.arrivalTime as string) < Date.parse(tr.departureTime as string)) {
        issues.push({ path: `${tPath}.arrivalTime`, message: 'arrivalTime 不能早于 departureTime' });
      }
    });
  }

  // Days
  if (!Array.isArray(value.days)) {
    issues.push({ path: `${path}.days`, message: 'guide.days 必须是数组' });
  } else {
    const dayNumbers = new Set<number>();
    value.days.forEach((day, index) => {
      const dPath = `${path}.days[${index}]`;
      if (!isRecord(day)) {
        issues.push({ path: dPath, message: '日程条目必须是对象' });
        return;
      }
      if (typeof day.dayNumber !== 'number' || !Number.isInteger(day.dayNumber) || day.dayNumber < 1) {
        issues.push({ path: `${dPath}.dayNumber`, message: 'dayNumber 必须是大于等于 1 的整数' });
      } else if (dayNumbers.has(day.dayNumber)) {
        issues.push({ path: `${dPath}.dayNumber`, message: `重复的 dayNumber ${day.dayNumber}` });
      } else {
        dayNumbers.add(day.dayNumber);
      }
      if (!isValidDateString(day.date)) {
        issues.push({ path: `${dPath}.date`, message: '日程 date 必须是有效的 YYYY-MM-DD 日期' });
      }
      if (!isNonEmptyString(day.title)) {
        issues.push({ path: `${dPath}.title`, message: '日程标题 title 必须为非空字符串' });
      }
      validateCityIdRef(day.cityId, `${dPath}.cityId`, cityIds, issues, '日程');
      if (!Array.isArray(day.items)) {
        issues.push({ path: `${dPath}.items`, message: '日程 items 必须是数组' });
      } else {
        day.items.forEach((item, iIdx) => {
          const iPath = `${dPath}.items[${iIdx}]`;
          if (!isRecord(item)) {
            issues.push({ path: iPath, message: '日程子项必须是对象' });
            return;
          }
          if (!isNonEmptyString(item.id)) {
            issues.push({ path: `${iPath}.id`, message: '日程子项 id 必须为非空字符串' });
          }
          if (!isNonEmptyString(item.title)) {
            issues.push({ path: `${iPath}.title`, message: '日程子项 title 必须为非空字符串' });
          }
          if (item.placeId !== undefined && !placeIds.has(String(item.placeId))) {
            issues.push({
              path: `${iPath}.placeId`,
              message: `日程子项引用的 placeId "${String(item.placeId)}" 不存在`
            });
          }
          if (item.transportId !== undefined && !transportIds.has(String(item.transportId))) {
            issues.push({
              path: `${iPath}.transportId`,
              message: `日程子项引用的 transportId "${String(item.transportId)}" 不存在`
            });
          }
          if (item.accommodationId !== undefined && !accommodationIds.has(String(item.accommodationId))) {
            issues.push({
              path: `${iPath}.accommodationId`,
              message: `日程子项引用的 accommodationId "${String(item.accommodationId)}" 不存在`
            });
          }
          if (item.highlightIds !== undefined) {
            if (!Array.isArray(item.highlightIds)) {
              issues.push({ path: `${iPath}.highlightIds`, message: 'highlightIds 必须是字符串数组' });
            } else {
              item.highlightIds.forEach((hlId, hIdx) => {
                if (!isNonEmptyString(hlId)) {
                  issues.push({
                    path: `${iPath}.highlightIds[${hIdx}]`,
                    message: 'highlightId 必须为非空字符串'
                  });
                } else if (item.placeId !== undefined) {
                  const placeHighlights = isNonEmptyString(item.placeId)
                    ? highlightIdsByPlace.get(item.placeId)
                    : undefined;
                  if (!placeHighlights || !placeHighlights.has(hlId)) {
                    issues.push({
                      path: `${iPath}.highlightIds[${hIdx}]`,
                      message: `日程子项引用的 highlightId "${hlId}" 在地点 "${String(item.placeId)}" 的 highlights 中不存在`
                    });
                  }
                } else if (!allHighlightIds.has(hlId)) {
                  issues.push({
                    path: `${iPath}.highlightIds[${hIdx}]`,
                    message: `日程子项引用的 highlightId "${hlId}" 在 guide.places[].highlights 中不存在`
                  });
                }
              });
            }
          }
        });
      }
    });
  }

  return { placeIds, transportIds, accommodationIds, highlightIdsByPlace, allHighlightIds };
}

function validateJournalLayer(
  value: unknown,
  path: string,
  placeIds: Set<string>,
  highlightIdsByPlace: Map<string, Set<string>>,
  allHighlightIds: Set<string>,
  issues: ValidationIssue[]
): { entryIds: Set<string>; mediaIds: Set<string> } {
  const entryIds = new Set<string>();
  const mediaIds = new Set<string>();

  if (!isRecord(value)) {
    issues.push({ path, message: 'journal 必须是对象' });
    return { entryIds, mediaIds };
  }

  if (!Array.isArray(value.media)) {
    issues.push({ path: `${path}.media`, message: 'journal.media 必须是数组' });
  } else {
    value.media.forEach((item, index) => {
      const mPath = `${path}.media[${index}]`;
      if (!isRecord(item)) {
        issues.push({ path: mPath, message: '媒体索引项必须是对象' });
        return;
      }
      if (!isNonEmptyString(item.id)) {
        issues.push({ path: `${mPath}.id`, message: '媒体 id 必须为非空字符串' });
      } else if (mediaIds.has(item.id)) {
        issues.push({ path: `${mPath}.id`, message: `重复的媒体 id "${item.id}"` });
      } else {
        mediaIds.add(item.id);
      }
      if (typeof item.kind !== 'string' || !(MEDIA_KINDS as readonly string[]).includes(item.kind)) {
        issues.push({
          path: `${mPath}.kind`,
          message: `媒体类型 kind 必须是: ${MEDIA_KINDS.join(', ')}`
        });
      }
      if (!isNonEmptyString(item.mimeType)) {
        issues.push({ path: `${mPath}.mimeType`, message: 'mimeType 必须为非空字符串' });
      }
      if (!isNonEmptyString(item.fileName)) {
        issues.push({ path: `${mPath}.fileName`, message: 'fileName 必须为非空字符串' });
      }
      if (!isValidIsoDateTime(item.capturedAt)) {
        issues.push({ path: `${mPath}.capturedAt`, message: 'capturedAt 必须是有效的 ISO 8601 时间戳' });
      }
      if (item.byteSize !== undefined && (typeof item.byteSize !== 'number' || item.byteSize < 0)) {
        issues.push({ path: `${mPath}.byteSize`, message: 'byteSize 必须为非负数值' });
      }
      if (item.durationSec !== undefined && (typeof item.durationSec !== 'number' || item.durationSec < 0)) {
        issues.push({ path: `${mPath}.durationSec`, message: 'durationSec 必须为非负数值' });
      }
    });
  }

  if (!Array.isArray(value.entries)) {
    issues.push({ path: `${path}.entries`, message: 'journal.entries 必须是数组' });
  } else {
    value.entries.forEach((entry, index) => {
      const ePath = `${path}.entries[${index}]`;
      if (!isRecord(entry)) {
        issues.push({ path: ePath, message: '现场记录条目必须是对象' });
        return;
      }
      if (!isNonEmptyString(entry.id)) {
        issues.push({ path: `${ePath}.id`, message: '现场记录 id 必须为非空字符串' });
      } else if (entryIds.has(entry.id)) {
        issues.push({ path: `${ePath}.id`, message: `重复的现场记录 id "${entry.id}"` });
      } else {
        entryIds.add(entry.id);
      }
      if (typeof entry.text !== 'string') {
        issues.push({ path: `${ePath}.text`, message: '现场记录 text 必须为字符串' });
      }
      if (
        entry.placeId !== undefined &&
        (!isNonEmptyString(entry.placeId) || !placeIds.has(entry.placeId))
      ) {
        issues.push({
          path: `${ePath}.placeId`,
          message: `现场记录引用的 placeId "${String(entry.placeId)}" 在 guide.places 中不存在`
        });
      }
      if (entry.highlightId !== undefined) {
        if (!isNonEmptyString(entry.highlightId)) {
          issues.push({
            path: `${ePath}.highlightId`,
            message: '现场记录 highlightId 若提供则必须为非空字符串'
          });
        } else if (entry.placeId !== undefined) {
          const placeHighlights = isNonEmptyString(entry.placeId)
            ? highlightIdsByPlace.get(entry.placeId)
            : undefined;
          if (!placeHighlights || !placeHighlights.has(entry.highlightId)) {
            issues.push({
              path: `${ePath}.highlightId`,
              message: `现场记录引用的 highlightId "${entry.highlightId}" 在地点 "${String(entry.placeId)}" 的 highlights 中不存在`
            });
          }
        } else if (!allHighlightIds.has(entry.highlightId)) {
          issues.push({
            path: `${ePath}.highlightId`,
            message: `现场记录引用的 highlightId "${entry.highlightId}" 在 guide.places[].highlights 中不存在`
          });
        }
      }
      if (entry.coordinates !== undefined) {
        validateGeoPoint(entry.coordinates, `${ePath}.coordinates`, issues);
      }
      if (!Array.isArray(entry.mediaIds)) {
        issues.push({ path: `${ePath}.mediaIds`, message: 'mediaIds 必须是字符串数组' });
      } else {
        entry.mediaIds.forEach((mId, mIdx) => {
          if (!isNonEmptyString(mId)) {
            issues.push({ path: `${ePath}.mediaIds[${mIdx}]`, message: 'mediaId 必须为非空字符串' });
          } else if (!mediaIds.has(mId)) {
            issues.push({
              path: `${ePath}.mediaIds[${mIdx}]`,
              message: `现场记录引用的媒体 "${mId}" 在 journal.media 中不存在`
            });
          }
        });
      }
      if (!isValidIsoDateTime(entry.recordedAt)) {
        issues.push({ path: `${ePath}.recordedAt`, message: 'recordedAt 必须是有效的 ISO 8601 时间戳' });
      }
      if (!isValidIsoDateTime(entry.updatedAt)) {
        issues.push({ path: `${ePath}.updatedAt`, message: 'updatedAt 必须是有效的 ISO 8601 时间戳' });
      }
    });
  }

  return { entryIds, mediaIds };
}

interface MemoryReferenceContext {
  placeIds: Set<string>;
  entryIds: Set<string>;
  mediaIds: Set<string>;
}

function validateMemoryLayer(
  value: unknown,
  path: string,
  issues: ValidationIssue[],
  refs?: MemoryReferenceContext
): value is MemoryLayer {
  if (!isRecord(value)) {
    issues.push({ path, message: 'memory 必须是对象' });
    return false;
  }
  if (!isNonEmptyString(value.title)) {
    issues.push({ path: `${path}.title`, message: '回忆录标题 title 必须为非空字符串' });
  }
  if (!isNonEmptyString(value.summary)) {
    issues.push({ path: `${path}.summary`, message: '回忆录摘要 summary 必须为非空字符串' });
  }
  if (
    typeof value.organization !== 'string' ||
    !(MEMORY_ORGANIZATIONS as readonly string[]).includes(value.organization)
  ) {
    issues.push({
      path: `${path}.organization`,
      message: `organization 必须是: ${MEMORY_ORGANIZATIONS.join(', ')}`
    });
  }
  if (
    value.themeId !== undefined &&
    (typeof value.themeId !== 'string' || !(THEME_IDS as readonly string[]).includes(value.themeId))
  ) {
    issues.push({
      path: `${path}.themeId`,
      message: `回忆录 themeId 必须是内置主题之一: ${THEME_IDS.join(', ')}`
    });
  }
  validateThemeOverride(value.themeOverride, `${path}.themeOverride`, issues);
  if (!Array.isArray(value.sections) || value.sections.length === 0) {
    issues.push({ path: `${path}.sections`, message: 'memory.sections 必须是非空数组' });
  } else {
    const sectionIds = new Set<string>();
    value.sections.forEach((sec, index) => {
      const sPath = `${path}.sections[${index}]`;
      if (!isRecord(sec)) {
        issues.push({ path: sPath, message: '回忆章节必须是对象' });
        return;
      }
      if (!isNonEmptyString(sec.id)) {
        issues.push({ path: `${sPath}.id`, message: '章节 id 必须为非空字符串' });
      } else if (sectionIds.has(sec.id)) {
        issues.push({ path: `${sPath}.id`, message: `重复的章节 id "${sec.id}"` });
      } else {
        sectionIds.add(sec.id);
      }
      if (!isNonEmptyString(sec.title)) {
        issues.push({ path: `${sPath}.title`, message: '章节标题 title 必须为非空字符串' });
      }
      if (
        sec.themeId !== undefined &&
        (typeof sec.themeId !== 'string' || !(THEME_IDS as readonly string[]).includes(sec.themeId))
      ) {
        issues.push({
          path: `${sPath}.themeId`,
          message: `章节 themeId 必须是内置主题之一: ${THEME_IDS.join(', ')}`
        });
      }
      validateThemeOverride(sec.themeOverride, `${sPath}.themeOverride`, issues);
      if (
        !Array.isArray(sec.paragraphs) ||
        sec.paragraphs.length === 0 ||
        sec.paragraphs.some((p) => !isNonEmptyString(p))
      ) {
        issues.push({
          path: `${sPath}.paragraphs`,
          message: '章节 paragraphs 必须包含至少一段非空文本'
        });
      }
      if (sec.placeIds !== undefined) {
        if (!Array.isArray(sec.placeIds)) {
          issues.push({ path: `${sPath}.placeIds`, message: '章节 placeIds 必须是字符串数组' });
        } else {
          sec.placeIds.forEach((pId, pIdx) => {
            if (!isNonEmptyString(pId)) {
              issues.push({
                path: `${sPath}.placeIds[${pIdx}]`,
                message: 'placeId 必须为非空字符串'
              });
            } else if (refs && !refs.placeIds.has(pId)) {
              issues.push({
                path: `${sPath}.placeIds[${pIdx}]`,
                message: `回忆章节引用的 placeId "${pId}" 在 guide.places 中不存在`
              });
            }
          });
        }
      }
      if (sec.journalEntryIds !== undefined) {
        if (!Array.isArray(sec.journalEntryIds)) {
          issues.push({
            path: `${sPath}.journalEntryIds`,
            message: '章节 journalEntryIds 必须是字符串数组'
          });
        } else {
          sec.journalEntryIds.forEach((eId, eIdx) => {
            if (!isNonEmptyString(eId)) {
              issues.push({
                path: `${sPath}.journalEntryIds[${eIdx}]`,
                message: 'journalEntryId 必须为非空字符串'
              });
            } else if (refs && !refs.entryIds.has(eId)) {
              issues.push({
                path: `${sPath}.journalEntryIds[${eIdx}]`,
                message: `回忆章节引用的 journalEntryId "${eId}" 在 journal.entries 中不存在`
              });
            }
          });
        }
      }
      if (sec.featuredMediaIds !== undefined) {
        if (!Array.isArray(sec.featuredMediaIds)) {
          issues.push({
            path: `${sPath}.featuredMediaIds`,
            message: '章节 featuredMediaIds 必须是字符串数组'
          });
        } else {
          sec.featuredMediaIds.forEach((mId, mIdx) => {
            if (!isNonEmptyString(mId)) {
              issues.push({
                path: `${sPath}.featuredMediaIds[${mIdx}]`,
                message: 'featuredMediaId 必须为非空字符串'
              });
            } else if (refs && !refs.mediaIds.has(mId)) {
              issues.push({
                path: `${sPath}.featuredMediaIds[${mIdx}]`,
                message: `回忆章节引用的 featuredMediaId "${mId}" 在 journal.media 中不存在`
              });
            }
          });
        }
      }
      validateImageRefArray(sec.featuredImages, `${sPath}.featuredImages`, issues);
      if (refs && Array.isArray(sec.featuredImages)) {
        sec.featuredImages.forEach((img, imgIdx) => {
          if (isRecord(img) && isNonEmptyString(img.mediaId) && !refs.mediaIds.has(img.mediaId)) {
            issues.push({
              path: `${sPath}.featuredImages[${imgIdx}].mediaId`,
              message: `回忆章节配图引用的 mediaId "${img.mediaId}" 在 journal.media 中不存在`
            });
          }
        });
      }
    });
  }

  if (value.importMeta !== undefined) {
    const imPath = `${path}.importMeta`;
    if (!isRecord(value.importMeta)) {
      issues.push({ path: imPath, message: 'importMeta 必须是对象' });
    } else if (!isValidIsoDateTime(value.importMeta.importedAt)) {
      issues.push({
        path: `${imPath}.importedAt`,
        message: 'importMeta.importedAt 必须是有效的 ISO 8601 时间戳'
      });
    }
  }

  return true;
}

/** Validate a full three-layer TripArchive document at runtime. */
export function validateTripArchive(input: unknown): ValidationResult<TripArchive> {
  const issues: ValidationIssue[] = [];
  if (!isRecord(input)) {
    return { ok: false, issues: [{ path: '$', message: 'TripArchive 必须是 JSON 对象' }] };
  }

  validateSchemaVersion(input.schemaVersion, 'schemaVersion', issues);
  validateTripMeta(input.meta, 'meta', issues);
  const { placeIds, highlightIdsByPlace, allHighlightIds } = validateGuideLayer(
    input.guide,
    'guide',
    issues
  );
  const { entryIds, mediaIds } = validateJournalLayer(
    input.journal,
    'journal',
    placeIds,
    highlightIdsByPlace,
    allHighlightIds,
    issues
  );

  if (input.memory !== undefined) {
    validateMemoryLayer(input.memory, 'memory', issues, { placeIds, entryIds, mediaIds });
  }

  if (issues.length > 0) {
    return { ok: false, issues };
  }
  return { ok: true, data: input as unknown as TripArchive, issues: [] };
}

/** Validate a pre-trip GuidePackageDocument (`guide.json`). */
export function validateGuidePackage(input: unknown): ValidationResult<GuidePackageDocument> {
  const issues: ValidationIssue[] = [];
  if (!isRecord(input)) {
    return { ok: false, issues: [{ path: '$', message: 'GuidePackageDocument 必须是 JSON 对象' }] };
  }
  validateSchemaVersion(input.schemaVersion, 'schemaVersion', issues);
  if (input.packageKind !== 'guide-package') {
    issues.push({ path: 'packageKind', message: 'packageKind 必须为 "guide-package"' });
  }
  if (!isValidIsoDateTime(input.exportedAt)) {
    issues.push({ path: 'exportedAt', message: 'exportedAt 必须是有效的 ISO 8601 时间戳' });
  }
  validateTripMeta(input.meta, 'meta', issues);
  validateGuideLayer(input.guide, 'guide', issues);

  if (issues.length > 0) {
    return { ok: false, issues };
  }
  return { ok: true, data: input as unknown as GuidePackageDocument, issues: [] };
}

/** Validate a full TripExportDocument (`trip.json`). */
export function validateTripExport(input: unknown): ValidationResult<TripExportDocument> {
  const issues: ValidationIssue[] = [];
  if (!isRecord(input)) {
    return { ok: false, issues: [{ path: '$', message: 'TripExportDocument 必须是 JSON 对象' }] };
  }
  validateSchemaVersion(input.schemaVersion, 'schemaVersion', issues);
  if (input.packageKind !== 'trip-export') {
    issues.push({ path: 'packageKind', message: 'packageKind 必须为 "trip-export"' });
  }
  if (!isValidIsoDateTime(input.exportedAt)) {
    issues.push({ path: 'exportedAt', message: 'exportedAt 必须是有效的 ISO 8601 时间戳' });
  }
  const tripResult = validateTripArchive(input.trip);
  if (!tripResult.ok) {
    tripResult.issues.forEach((issue) => {
      issues.push({ path: `trip.${issue.path}`, message: issue.message });
    });
  }

  if (issues.length > 0) {
    return { ok: false, issues };
  }
  return { ok: true, data: input as unknown as TripExportDocument, issues: [] };
}

/** Validate a post-trip MemoryImportDocument (`memory.json`). */
export function validateMemoryImport(input: unknown): ValidationResult<MemoryImportDocument> {
  const issues: ValidationIssue[] = [];
  if (!isRecord(input)) {
    return { ok: false, issues: [{ path: '$', message: 'MemoryImportDocument 必须是 JSON 对象' }] };
  }
  validateSchemaVersion(input.schemaVersion, 'schemaVersion', issues);
  if (input.packageKind !== 'memory-import') {
    issues.push({ path: 'packageKind', message: 'packageKind 必须为 "memory-import"' });
  }
  if (!isValidIsoDateTime(input.exportedAt)) {
    issues.push({ path: 'exportedAt', message: 'exportedAt 必须是有效的 ISO 8601 时间戳' });
  }
  if (!isNonEmptyString(input.tripId)) {
    issues.push({ path: 'tripId', message: 'tripId 必须为非空字符串' });
  }
  validateMemoryLayer(input.memory, 'memory', issues);

  if (issues.length > 0) {
    return { ok: false, issues };
  }
  return { ok: true, data: input as unknown as MemoryImportDocument, issues: [] };
}

/**
 * Non-destructively merges a validated MemoryImportDocument into an existing TripArchive.
 * Strictly preserves Layer 1 (`guide`) and Layer 2 (`journal`, including all raw notes and media refs).
 */
export function mergeMemoryLayer(
  trip: TripArchive,
  memoryDoc: MemoryImportDocument,
  nowIso: string = new Date().toISOString()
): TripArchive {
  const validation = validateMemoryImport(memoryDoc);
  if (!validation.ok) {
    const detail = validation.issues.map((i) => `${i.path}: ${i.message}`).join('; ');
    throw new Error(`无法合并回忆层，MemoryImportDocument 校验失败: ${detail}`);
  }
  if (memoryDoc.tripId !== trip.meta.id) {
    throw new Error(
      `回忆导回包 tripId ("${memoryDoc.tripId}") 与目标行程 id ("${trip.meta.id}") 不匹配`
    );
  }

  const refIssues: ValidationIssue[] = [];
  validateMemoryLayer(memoryDoc.memory, 'memory', refIssues, {
    placeIds: new Set(trip.guide.places.map((p) => p.id)),
    entryIds: new Set(trip.journal.entries.map((e) => e.id)),
    mediaIds: new Set(trip.journal.media.map((m) => m.id))
  });
  if (refIssues.length > 0) {
    const detail = refIssues.map((i) => `${i.path}: ${i.message}`).join('; ');
    throw new Error(`无法合并回忆层，回忆引用校验失败: ${detail}`);
  }

  const clonedGuide: GuideLayer = structuredClone(trip.guide);
  const clonedJournal: JournalLayer = structuredClone(trip.journal);
  const clonedMemory: MemoryLayer = structuredClone(memoryDoc.memory);
  clonedMemory.importMeta = {
    ...clonedMemory.importMeta,
    importedAt: clonedMemory.importMeta?.importedAt ?? nowIso,
    sourcePackageVersion: clonedMemory.importMeta?.sourcePackageVersion ?? memoryDoc.schemaVersion
  };

  return {
    schemaVersion: trip.schemaVersion,
    meta: {
      ...structuredClone(trip.meta),
      updatedAt: nowIso
    },
    guide: clonedGuide,
    journal: clonedJournal,
    memory: clonedMemory
  };
}
