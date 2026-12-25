import { describe, expect, it } from 'vitest';
import { SAMPLE_ROME_TRIP } from '../src/data/index.ts';
import {
  buildKmlFileName,
  exportTripToKml,
  findDuplicatePlaceMatches,
  parseKmlCoordinates,
  parseKmlToPlaces
} from '../src/utils/index.ts';

describe('Google My Maps KML Import / Export', () => {
  it('parses KML coordinates strictly in lng,lat[,alt] order and rejects out-of-range values', () => {
    expect(parseKmlCoordinates('12.4539,41.9022,0')).toEqual({ lat: 41.9022, lng: 12.4539 });
    expect(parseKmlCoordinates(' 12.4769 , 41.8986 ')).toEqual({ lat: 41.8986, lng: 12.4769 });
    expect(parseKmlCoordinates('185,41.9,0')).toBeNull();
    expect(parseKmlCoordinates('12.4,95,0')).toBeNull();
    expect(parseKmlCoordinates('invalid')).toBeNull();
    expect(parseKmlCoordinates('')).toBeNull();
  });

  it('roundtrips the Rome sample trip through KML export (by day & by category) without losing key fields', () => {
    for (const groupBy of ['day', 'category'] as const) {
      const kml = exportTripToKml(SAMPLE_ROME_TRIP, { groupBy });
      expect(kml).toContain('xmlns="http://www.opengis.net/kml/2.2"');
      expect(kml).toContain('<Document>');
      expect(kml).toContain('<Folder>');

      const parsed = parseKmlToPlaces(kml);
      expect(parsed.ok).toBe(true);
      if (!parsed.ok) continue;

      expect(parsed.skipped).toEqual([]);
      const expectedByName = new Map(SAMPLE_ROME_TRIP.guide.places.map((p) => [p.name, p]));
      const parsedByName = new Map(parsed.places.map((p) => [p.name, p]));

      // Every original place appears at least once (day mode may list a multi-day place in each day it appears).
      for (const [name, orig] of expectedByName) {
        const match = parsedByName.get(name);
        expect(match, `Missing place "${name}" after ${groupBy} KML roundtrip`).toBeDefined();
        expect(match!.coordinates.lat).toBeCloseTo(orig.coordinates.lat, 5);
        expect(match!.coordinates.lng).toBeCloseTo(orig.coordinates.lng, 5);
        expect(match!.category).toBe(orig.category);
        expect(match!.summary).toBe(orig.summary);
        expect(match!.localName).toBe(orig.localName);
        expect(match!.address).toBe(orig.address);
      }

      // Both day and category grouping must emit each unique place exactly once.
      expect(parsed.places.length).toBe(SAMPLE_ROME_TRIP.guide.places.length);
    }

    // Verify multi-day places retain all day memberships in ExtendedData & description while appearing once.
    const dayKml = exportTripToKml(SAMPLE_ROME_TRIP, { groupBy: 'day' });
    const doc = new DOMParser().parseFromString(dayKml, 'application/xml');
    const placemarks = Array.from(doc.getElementsByTagName('Placemark'));
    expect(placemarks.length).toBe(SAMPLE_ROME_TRIP.guide.places.length);

    const findPm = (name: string) =>
      placemarks.find((pm) => pm.getElementsByTagName('name')[0]?.textContent?.trim() === name);

    const getDayNumbers = (pm: Element | undefined) => {
      const dataNodes = Array.from(pm?.getElementsByTagName('Data') ?? []);
      return dataNodes
        .find((d) => d.getAttribute('name') === 'dayNumbers')
        ?.getElementsByTagName('value')[0]
        ?.textContent?.trim();
    };

    const hotelPm = findPm('Hotel Smeraldo Roma');
    expect(getDayNumbers(hotelPm)).toBe('1,3');
    expect(hotelPm?.getElementsByTagName('description')[0]?.textContent).toContain('第1天、第3天');

    const roscioliPm = findPm('Roscioli 百年咖啡烘焙吧');
    expect(getDayNumbers(roscioliPm)).toBe('2,3');
    expect(roscioliPm?.getElementsByTagName('description')[0]?.textContent).toContain('第2天、第3天');

    const terminiPm = findPm('罗马特米尼中央火车站');
    expect(getDayNumbers(terminiPm)).toBe('1,3');
  });

  it('detects likely duplicate places by case-insensitive name and proximity threshold', () => {
    const existing = SAMPLE_ROME_TRIP.guide.places;
    const candidates = [
      {
        id: 'dup-exact',
        name: 'hotel smeraldo roma ',
        category: 'hotel' as const,
        summary: 'dup',
        coordinates: { lat: 41.8945, lng: 12.4738 } // ~14m away
      },
      {
        id: 'same-name-far',
        name: 'Hotel Smeraldo Roma',
        category: 'hotel' as const,
        summary: 'far',
        coordinates: { lat: 41.91, lng: 12.5 } // > 2km away
      },
      {
        id: 'diff-name-near',
        name: 'Roscioli 隔壁新小馆',
        category: 'restaurant' as const,
        summary: 'new',
        coordinates: { lat: 41.8944, lng: 12.4737 }
      }
    ];
    const dups = findDuplicatePlaceMatches(candidates, existing, 80);
    expect(dups.has('dup-exact')).toBe(true);
    expect(dups.has('same-name-far')).toBe(false);
    expect(dups.has('diff-name-near')).toBe(false);
  });

  it('parses Google My Maps style KML with CDATA HTML, folders, category inference, and skips non-Point geometries', () => {
    const googleMyMapsKml = `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2">
  <Document>
    <name>京都自由行标记</name>
    <Folder>
      <name>美食咖啡</name>
      <Placemark>
        <name>Arabica 岚山咖啡</name>
        <description><![CDATA[<p>桂川渡月桥旁的人气手冲</p><br/>营业至 18:00 &amp; 建议早到]]></description>
        <Point>
          <coordinates>135.6778,35.0137,0</coordinates>
        </Point>
      </Placemark>
      <Placemark>
        <name>鸭川散步路线</name>
        <LineString>
          <coordinates>135.771,35.003,0 135.772,35.009,0</coordinates>
        </LineString>
      </Placemark>
    </Folder>
    <Folder>
      <name>住宿备选</name>
      <Placemark>
        <name>Kyoto Granbell Hotel</name>
        <ExtendedData>
          <Data name="address"><value>Gion, Kyoto</value></Data>
        </ExtendedData>
        <Point>
          <coordinates>135.7731,35.0018,0</coordinates>
        </Point>
      </Placemark>
      <Placemark>
        <name>清水寺保护区范围</name>
        <Polygon>
          <outerBoundaryIs><LinearRing><coordinates>135.78,34.99,0 135.79,34.99,0 135.785,35.0,0 135.78,34.99,0</coordinates></LinearRing></outerBoundaryIs>
        </Polygon>
      </Placemark>
    </Folder>
    <Placemark>
      <name>非法坐标点</name>
      <Point>
        <coordinates>250,41,0</coordinates>
      </Point>
    </Placemark>
  </Document>
</kml>`;

    const result = parseKmlToPlaces(googleMyMapsKml, { cityId: 'kyoto' });
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.documentName).toBe('京都自由行标记');
    expect(result.places.length).toBe(2);
    expect(result.skipped.length).toBe(3);

    const cafe = result.places[0];
    expect(cafe.name).toBe('Arabica 岚山咖啡');
    expect(cafe.category).toBe('cafe');
    expect(cafe.cityId).toBe('kyoto');
    expect(cafe.summary).toContain('桂川渡月桥旁的人气手冲');
    expect(cafe.summary).toContain('&');
    expect(cafe.summary).not.toContain('<p>');
    expect(cafe.coordinates).toEqual({ lat: 35.0137, lng: 135.6778 });

    const hotel = result.places[1];
    expect(hotel.category).toBe('hotel');
    expect(hotel.address).toBe('Gion, Kyoto');

    expect(result.skipped.some((s) => s.reason.includes('折线'))).toBe(true);
    expect(result.skipped.some((s) => s.reason.includes('多边形'))).toBe(true);
    expect(result.skipped.some((s) => s.reason.includes('坐标'))).toBe(true);
  });

  it('escapes XML special characters cleanly when exporting', () => {
    const trip = structuredClone(SAMPLE_ROME_TRIP);
    trip.guide.places = [
      {
        id: 'p-special',
        name: 'Caffè & Gelato "Roma" <Test>',
        category: 'cafe',
        summary: "A & B < C 'quoted'",
        coordinates: { lat: 41.9, lng: 12.48 }
      }
    ];
    trip.guide.days = [];

    const kml = exportTripToKml(trip, { groupBy: 'day' });
    const parsed = parseKmlToPlaces(kml);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.places[0].name).toBe('Caffè & Gelato "Roma" <Test>');
    expect(parsed.places[0].summary).toBe("A & B < C 'quoted'");
  });

  it('preserves literal non-HTML <word> tokens and avoids double-decoding entities in external descriptions', () => {
    const externalKml = `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2">
  <Document>
    <Placemark>
      <name>Plain Literal Description</name>
      <description>Visit &lt;Test&gt; venue with &amp;lt;escaped&amp;gt; and &amp;amp; symbol</description>
      <Point><coordinates>12.48,41.9,0</coordinates></Point>
    </Placemark>
    <Placemark>
      <name>CDATA Mixed Description</name>
      <description><![CDATA[<p>Try <Test> gelato &amp; &amp;lt;raw&amp;gt;</p><br/>Open daily]]></description>
      <Point><coordinates>12.49,41.91,0</coordinates></Point>
    </Placemark>
    <Placemark>
      <name>CDATA Plain Description</name>
      <description><![CDATA[Note <Brand> &amp; &amp;lt;token&amp;gt;]]></description>
      <Point><coordinates>12.5,41.92,0</coordinates></Point>
    </Placemark>
  </Document>
</kml>`;

    const parsed = parseKmlToPlaces(externalKml);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const plain = parsed.places[0];
    expect(plain.summary).toBe('Visit <Test> venue with &lt;escaped&gt; and &amp; symbol');

    const cdataMixed = parsed.places[1];
    expect(cdataMixed.summary).toBe('Try <Test> gelato & &lt;raw&gt;\n\nOpen daily');

    const cdataPlain = parsed.places[2];
    expect(cdataPlain.summary).toBe('Note <Brand> & &lt;token&gt;');
  });

  it('returns clear Chinese errors for empty, malformed, non-KML, or point-less documents', () => {
    const emptyRes = parseKmlToPlaces('   ');
    expect(emptyRes.ok).toBe(false);
    if (!emptyRes.ok) expect(emptyRes.error).toContain('空');

    const brokenXml = parseKmlToPlaces('<kml><Document><unclosed>');
    expect(brokenXml.ok).toBe(false);
    if (!brokenXml.ok) expect(brokenXml.error).toContain('格式');

    const wrongRoot = parseKmlToPlaces('<?xml version="1.0"?><gpx><wpt/></gpx>');
    expect(wrongRoot.ok).toBe(false);
    if (!wrongRoot.ok) expect(wrongRoot.error).toContain('KML');

    const noPoints = parseKmlToPlaces(
      '<kml xmlns="http://www.opengis.net/kml/2.2"><Document><Placemark><name>Line</name><LineString><coordinates>12,41,0 13,42,0</coordinates></LineString></Placemark></Document></kml>'
    );
    expect(noPoints.ok).toBe(false);
    if (!noPoints.ok) expect(noPoints.error).toContain('未找到');
  });

  it('does not write synthesized <description> back into place.description on roundtrip (m2)', () => {
    const trip = structuredClone(SAMPLE_ROME_TRIP);
    trip.guide.places = [
      {
        id: 'p-no-desc',
        name: '无正文景点',
        localName: 'Luogo Senza Descrizione',
        category: 'attraction',
        summary: '只有摘要的测试地点',
        address: 'Via Roma 1',
        coordinates: { lat: 41.9, lng: 12.48 }
      },
      {
        id: 'p-with-desc',
        name: '有正文景点',
        category: 'museum',
        summary: '简要说明',
        description: '完整原始正文说明，应无损保留。',
        coordinates: { lat: 41.91, lng: 12.49 }
      }
    ];
    trip.guide.days = [
      {
        dayNumber: 1,
        date: '2026-05-10',
        title: '测试日程',
        items: [
          { id: 'i1', title: '无正文景点', placeId: 'p-no-desc' },
          { id: 'i2', title: '有正文景点', placeId: 'p-with-desc' }
        ]
      }
    ];

    const kml = exportTripToKml(trip, { groupBy: 'day' });
    const parsed = parseKmlToPlaces(kml);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const noDesc = parsed.places.find((p) => p.name === '无正文景点');
    const withDesc = parsed.places.find((p) => p.name === '有正文景点');
    expect(noDesc?.summary).toBe('只有摘要的测试地点');
    expect(noDesc?.description).toBeUndefined();
    expect(withDesc?.description).toBe('完整原始正文说明，应无损保留。');

    // External KML lacking ExtendedData.summary must still populate description when cleanedDesc > 240 chars.
    const longText = '长'.repeat(260);
    const externalKml = `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2">
  <Document>
    <Placemark>
      <name>外部长描述地标</name>
      <description>${longText}</description>
      <Point><coordinates>12.48,41.9,0</coordinates></Point>
    </Placemark>
  </Document>
</kml>`;
    const extParsed = parseKmlToPlaces(externalKml);
    expect(extParsed.ok).toBe(true);
    if (!extParsed.ok) return;
    expect(extParsed.places[0].summary.length).toBe(240);
    expect(extParsed.places[0].description).toBe(longText);
  });

  it('builds filesystem-safe .kml filenames', () => {
    expect(buildKmlFileName('罗马 / 梵蒂冈: 三日手账')).toBe('罗马-梵蒂冈-三日手账.kml');
    expect(buildKmlFileName('   ')).toBe('tour-guide-map.kml');
  });
});
