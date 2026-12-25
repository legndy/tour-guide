import { CURRENT_SCHEMA_VERSION } from '../types/index.ts';
import type { MediaKind, TripArchive } from '../types/index.ts';

export const SAMPLE_ROME_TRIP_ID = 'sample-rome-vatican-2026';

export interface SampleMediaSeed {
  id: string;
  tripId: string;
  kind: MediaKind;
  mimeType: string;
  fileName: string;
  blob: Blob;
  capturedAt: string;
}

const SAMPLE_BALDACCHINO_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 420" width="640" height="420" role="img" aria-label="圣伯多禄大教堂清晨光束下的贝尔尼尼青铜华盖">
  <rect width="640" height="420" fill="#F2E6D2"/>
  <rect x="16" y="16" width="608" height="388" fill="#FAF3E6" stroke="#C6B195" stroke-width="2"/>
  <polygon points="150,18 285,18 445,356 215,356" fill="#E6C98B" opacity="0.28"/>
  <g stroke="#2B2118" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
    <circle cx="320" cy="74" r="10" fill="#C9963B"/>
    <path d="M214 148 C222 104, 272 86, 320 86 C368 86, 418 104, 426 148" fill="none" stroke="#6E4E2E" stroke-width="6"/>
    <rect x="196" y="148" width="248" height="22" fill="#5D432B"/>
    <path d="M216 174 C206 202, 226 226, 216 254 C206 282, 226 306, 216 336" fill="none" stroke="#5D432B" stroke-width="11"/>
    <path d="M268 174 C258 202, 278 226, 268 254 C258 282, 278 306, 268 336" fill="none" stroke="#755537" stroke-width="8"/>
    <path d="M372 174 C362 202, 382 226, 372 254 C362 282, 382 306, 372 336" fill="none" stroke="#755537" stroke-width="8"/>
    <path d="M424 174 C414 202, 434 226, 424 254 C414 282, 434 306, 424 336" fill="none" stroke="#5D432B" stroke-width="11"/>
    <rect x="282" y="328" width="76" height="38" fill="#EFE4D2"/>
    <rect x="274" y="322" width="92" height="8" fill="#B84A32"/>
  </g>
  <text x="320" y="392" text-anchor="middle" font-family="Georgia, serif" font-size="14" fill="#2B2118">MORNING LIGHT · BALDACCHINO DI SAN PIETRO</text>
</svg>`;

function createSilentPcmWavBytes(durationSec = 1, sampleRate = 8000): Uint8Array {
  const numChannels = 1;
  const bitsPerSample = 16;
  const bytesPerSample = bitsPerSample / 8;
  const numSamples = Math.max(1, Math.round(durationSec * sampleRate));
  const dataLength = numSamples * numChannels * bytesPerSample;
  const buffer = new ArrayBuffer(44 + dataLength);
  const view = new DataView(buffer);

  const writeAscii = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i += 1) {
      view.setUint8(offset + i, text.charCodeAt(i));
    }
  };

  writeAscii(0, 'RIFF');
  view.setUint32(4, 36 + dataLength, true);
  writeAscii(8, 'WAVE');
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM format chunk length
  view.setUint16(20, 1, true); // AudioFormat = 1 (PCM)
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * numChannels * bytesPerSample, true);
  view.setUint16(32, numChannels * bytesPerSample, true);
  view.setUint16(34, bitsPerSample, true);
  writeAscii(36, 'data');
  view.setUint32(40, dataLength, true);

  return new Uint8Array(buffer);
}

const SAMPLE_BALDACCHINO_SVG_BYTES = new TextEncoder().encode(SAMPLE_BALDACCHINO_SVG);
const SAMPLE_TIBER_WAV_BYTES = createSilentPcmWavBytes(1, 8000);

const SAMPLE_MEDIA_BINARY_BY_ID: Readonly<
  Record<string, { bytes: Uint8Array; mimeType: string }>
> = {
  'media-sample-baldacchino-sketch': {
    bytes: SAMPLE_BALDACCHINO_SVG_BYTES,
    mimeType: 'image/svg+xml'
  },
  'media-sample-tiber-ambient': {
    bytes: SAMPLE_TIBER_WAV_BYTES,
    mimeType: 'audio/wav'
  }
};

export const SAMPLE_ROME_TRIP: TripArchive = {
  schemaVersion: CURRENT_SCHEMA_VERSION,
  meta: {
    id: SAMPLE_ROME_TRIP_ID,
    title: '罗马与梵蒂冈：大理石与黄昏的步行手账',
    subtitle: '从圣伯多禄穹顶的晨光到特拉斯提弗列小巷里的黑胡椒意面',
    destination: '罗马 · 梵蒂冈',
    country: '意大利 / 梵蒂冈',
    startDate: '2026-05-11',
    endDate: '2026-05-13',
    timezone: 'Europe/Rome',
    currency: 'EUR',
    language: 'zh-CN',
    coverImage: {
      src: './sample/rome-cover.svg',
      alt: '罗马圣伯多禄大教堂穹顶与台伯河石桥手绘封面',
      caption: 'Roma & Città del Vaticano · 手绘离线封面'
    },
    themeId: 'italy-terracotta',
    handDrawnMap: {
      imageSrc: './sample/rome-illustrated-map.svg',
      title: '梵蒂冈—万神殿—特拉斯提弗列步行手绘底图',
      bounds: {
        north: 41.912,
        south: 41.882,
        east: 12.508,
        west: 12.445
      },
      opacity: 0.88,
      attribution: 'Tour Guide Built-in Offline Map'
    },
    tags: ['文艺复兴', '巴洛克', '罗马美食', '步行漫游', '示范行程'],
    createdAt: '2026-04-18T10:00:00+08:00',
    updatedAt: '2026-05-15T20:30:00+08:00'
  },
  guide: {
    overview:
      '三天慢节奏步行行程：住进鲜花广场旁的 Boutique 酒店，清晨避开人潮走进圣伯多禄大教堂细看贝尔尼尼青铜华盖与米开朗基罗《哀悼基督》，傍晚跨过台伯河在特拉斯提弗列吃一顿地道罗马家常菜，第三天从罗马特米尼车站搭红箭高铁北上佛罗伦萨。',
    practicalTips: [
      '圣伯多禄大教堂着装须遮住双肩与膝盖，建议 07:30 前抵达广场排队安检。',
      '罗马老城石板路（Sampietrini）凹凸不平，务必穿防滑缓震步行鞋。',
      '街头随处可见的铸铁饮水柱（Nasoni）流出的都是冰凉清甜的直饮山泉水，可随身带空水壶。',
      '教堂与博物馆内部石墙厚重常无手机信号，离线导览与手绘看点图已全部预缓存于本机。'
    ],
    accommodations: [
      {
        id: 'acc-hotel-smeraldo',
        name: 'Hotel Smeraldo Roma',
        localName: 'Hotel Smeraldo',
        placeId: 'place-hotel-smeraldo',
        address: 'Via dei Chippari, 9, 00186 Roma RM, Italy',
        coordinates: { lat: 41.8944, lng: 12.4737 },
        checkInDate: '2026-05-11',
        checkOutDate: '2026-05-13',
        checkInTime: '14:00',
        checkOutTime: '11:00',
        bookingReference: 'ROM-SME-260511',
        contactPhone: '+39 06 687 5929',
        notes: '位置极佳，步行 4 分钟到鲜花广场、7 分钟到万神殿，顶楼露台可远望老城红瓦屋顶。'
      }
    ],
    transports: [
      {
        id: 'tr-leonardo-express',
        mode: 'train',
        title: '机场快线 Leonardo Express（菲乌米奇诺机场 → 罗马特米尼）',
        carrier: 'Trenitalia',
        serviceNumber: 'RV 9416',
        departurePlace: 'Fiumicino Aeroporto',
        arrivalPlace: 'Roma Termini',
        arrivalPlaceId: 'place-roma-termini',
        departureTime: '2026-05-11T10:23:00+02:00',
        arrivalTime: '2026-05-11T10:55:00+02:00',
        bookingReference: 'TREN-FCO-8841',
        terminalOrPlatform: '机场铁路站 2 号站台 → Termini 24 号站台',
        notes: '直达 32 分钟，电子票无需在打票机打票，但纸质票上车前务必在站台绿色机器打卡。'
      },
      {
        id: 'tr-frecciarossa-florence',
        mode: 'train',
        title: '意铁红箭高铁 Frecciarossa（罗马特米尼 → 佛罗伦萨）',
        carrier: 'Trenitalia',
        serviceNumber: 'FR 9614',
        departurePlace: 'Roma Termini',
        arrivalPlace: 'Firenze Santa Maria Novella',
        departurePlaceId: 'place-roma-termini',
        departureTime: '2026-05-13T14:25:00+02:00',
        arrivalTime: '2026-05-13T15:58:00+02:00',
        bookingReference: 'PNR-X9K42M',
        seatInfo: '4 号车厢 7A / 7B（靠窗桌座）',
        terminalOrPlatform: '发车前约 15 分钟大屏公布站台号（通常为 5–12 站台）',
        notes: '提前 25 分钟到 Termini 车站即可，通过站台检票闸机需扫描二维码 PNR。'
      }
    ],
    places: [
      {
        id: 'place-st-peters-basilica',
        name: '圣伯多禄大教堂',
        localName: 'Basilica di San Pietro in Vaticano',
        category: 'attraction',
        summary: '文艺复兴与巴洛克建筑的巅峰之作，米开朗基罗设计大穹顶、贝尔尼尼雕琢广场柱廊与祭坛青铜华盖。',
        description:
          '坐落于初代教宗圣伯多禄墓冢之上，内部挑高与光影比例极具震撼力。建议按「右侧礼拜堂《哀悼基督》→ 中殿地板教堂尺度标线 → 主祭坛贝尔尼尼青铜华盖 → 圣伯多禄青铜像 → 登顶大穹顶」顺序慢看。',
        coordinates: { lat: 41.9022, lng: 12.4539 },
        address: 'Piazza San Pietro, 00120 Città del Vaticano',
        neighborhood: '梵蒂冈',
        navigationNote: '从 Hotel Smeraldo 步行经维托里奥·埃马努埃莱二世桥约 26 分钟，或乘 64 路公交至 Piazza Pia。',
        openingHours: '07:00 - 19:10（夏季）；登穹顶 07:30 - 18:00',
        bookingInfo: '教堂主殿免费入场（须过安检）；登穹顶现场购票（电梯+320 级台阶约 10 欧元，全程 551 级步行约 8 欧元）。',
        estimatedDurationMin: 150,
        tips: [
          '上午 08:30–10:00 阳光会斜穿穹顶鼓座高窗，在青铜华盖上方投下神圣的丁达尔光束。',
          '中殿地面大理石上镶嵌着世界各地大教堂长度的铜牌标线，可以直观感受它的尺度。'
        ],
        images: [
          {
            src: './sample/st-peters-basilica.svg',
            alt: '圣伯多禄大教堂立面与贝尔尼尼柱廊手绘插图',
            caption: '圣伯多禄广场方尖碑与双臂状巴洛克柱廊'
          }
        ],
        highlights: [
          {
            id: 'hl-bernini-baldacchino',
            title: '贝尔尼尼青铜华盖',
            localName: 'Baldacchino di San Pietro',
            locationHint: '主中殿尽头、米开朗基罗大穹顶正下方的教宗主祭坛上方',
            summary: '高近 29 米的巨型巴洛克青铜华盖，由年仅 25 岁的贝尔尼尼受乌尔班八世委托历时九年铸造。',
            story:
              '面对高耸空旷的米开朗基罗穹顶，贝尔尼尼用四根扭曲盘旋的所罗门式青铜柱、仿织物垂坠感的青铜流苏与顶部优雅的涡卷，把建筑与雕塑融为一体，在视觉上将人的目光精准凝聚到正下方的圣伯多禄墓与教宗祭坛。',
            viewingTips:
              '走近四根青铜柱基座与柱身：柱身上爬满镀金月桂枝与巴贝里尼家族的三只蜜蜂徽章；绕到四根大理石柱基浮雕细看，连起来暗藏着教宗亲友分娩前后的面部表情变化。',
            images: [
              {
                src: './sample/bernini-baldacchino.svg',
                alt: '贝尔尼尼青铜华盖螺旋青铜柱手绘示意图',
                caption: '29 米高的所罗门式螺旋青铜柱与鎏金华盖顶冠'
              }
            ]
          },
          {
            id: 'hl-michelangelo-pieta',
            title: '米开朗基罗《哀悼基督》',
            localName: 'Pietà',
            locationHint: '步入大教堂正门后右侧第一座礼拜堂（防弹玻璃幕墙后）',
            summary: '米开朗基罗 24 岁时的成名杰作，卡拉拉大理石雕出的衣褶柔软如丝绸，也是他生平唯一留下签名的雕塑。',
            story:
              '圣母面容年轻而克制，并非写实年龄，而是米开朗基罗意在表现超越时间的纯洁与慈悲。因曾遭人误传为他人所作，年轻的米开朗基罗在夜间潜入教堂，在圣母斜挎胸前的绶带上刻下拉丁文签名。',
            viewingTips:
              '因受防弹玻璃保护需保持数米距离，建议略偏右侧 30 度观察圣母左手微微摊开的克制姿态，并留意胸前斜向绶带上的刻字位置。',
            images: [
              {
                src: './sample/michelangelo-pieta.svg',
                alt: '米开朗基罗哀悼基督雕塑构图示意图',
                caption: '稳定金字塔构图与圣母胸前绶带签名位置'
              }
            ]
          },
          {
            id: 'hl-st-peters-dome',
            title: '圣伯多禄大穹顶与内圈回廊',
            localName: 'Cupola di San Pietro',
            locationHint: '出安检后靠右侧沿「Cupola」指示牌进入购票与电梯口',
            summary: '可先在穹顶内圈高空俯瞰整个教堂中殿与华盖，再登顶俯瞰圣伯多禄广场钥匙孔全景与台伯河。',
            viewingTips:
              '后半段 320 级台阶沿穹顶弧壁倾斜螺旋上升，通道较窄，随身包尽量轻装。'
          }
        ],
        tags: ['必看', '巴洛克', '米开朗基罗', '贝尔尼尼']
      },
      {
        id: 'place-vatican-museums',
        name: '梵蒂冈博物馆与西斯廷礼拜堂',
        localName: 'Musei Vaticani & Cappella Sistina',
        category: 'museum',
        summary: '绵延数公里的教宗艺术收藏，涵盖地图画廊、拉斐尔画室《雅典学院》与米开朗基罗西斯廷天顶画。',
        coordinates: { lat: 41.9065, lng: 12.4536 },
        address: 'Viale Vaticano, 00165 Roma RM, Italy',
        neighborhood: '梵蒂冈',
        openingHours: '08:00 - 20:00（周日闭馆，每月最后一个周日免费开放）',
        bookingInfo: '须提前在官网预约时段票并带护照原件；已预约 5 月 12 日 13:30 场次。',
        estimatedDurationMin: 180,
        highlights: [
          {
            id: 'hl-school-of-athens',
            title: '拉斐尔画室《雅典学院》',
            localName: 'Scuola di Atene',
            locationHint: '签字厅（Stanza della Segnatura）正墙',
            summary: '柏拉图与亚里士多德居中缓步，拉斐尔把达·芬奇、米开朗基罗与自己的自画像巧妙藏进古典先贤群像之中。'
          },
          {
            id: 'hl-sistine-chapel',
            title: '西斯廷礼拜堂《创世纪》与《最后的审判》',
            localName: 'Cappella Sistina',
            summary: '礼拜堂内严格禁止拍照与交谈，建议靠墙长椅坐下，先看天顶中央《创造亚当》，再抬头细品祭坛墙上的蓝色《最后的审判》。'
          }
        ],
        tags: ['博物馆', '文艺复兴']
      },
      {
        id: 'place-castel-sant-angelo',
        name: '圣天使堡与圣天使桥',
        localName: 'Castel Sant’Angelo & Ponte Sant’Angelo',
        category: 'attraction',
        summary: '原为哈德良皇帝陵墓，后改建为教宗避难堡垒；日落时分桥上十二尊贝尔尼尼学派天使雕像剪影极美。',
        coordinates: { lat: 41.9031, lng: 12.4663 },
        address: 'Lungotevere Castello, 50, 00193 Roma RM, Italy',
        neighborhood: '台伯河畔',
        openingHours: '09:00 - 19:30（周一闭馆）',
        estimatedDurationMin: 60,
        tips: ['从圣伯多禄广场沿协和大道（Via della Conciliazione）笔直步行 10 分钟即可到达。'],
        tags: ['日落', '建筑']
      },
      {
        id: 'place-pantheon',
        name: '万神殿',
        localName: 'Pantheon',
        category: 'attraction',
        summary: '保存最完好的古罗马混凝土无钢筋大穹顶，直径 43.3 米，顶部 9 米圆孔（Oculus）引入唯一自然天光。',
        coordinates: { lat: 41.8986, lng: 12.4769 },
        address: 'Piazza della Rotonda, 00186 Roma RM, Italy',
        neighborhood: '老城中心',
        openingHours: '09:00 - 19:00',
        bookingInfo: '门票 5 欧元，支持现场刷卡或线上预约。',
        estimatedDurationMin: 45,
        highlights: [
          {
            id: 'hl-pantheon-oculus',
            title: '穹顶天窗 Oculus 与方格藻井',
            locationHint: '殿堂正中抬头仰望',
            summary: '阳光随时间在环形壁龛间缓慢移动，宛如巨大的古罗马日晷；下雨时雨水径直落入地面微倾的排水暗孔。'
          }
        ],
        tags: ['古罗马', '穹顶']
      },
      {
        id: 'place-da-enzo',
        name: 'Da Enzo al 29 罗马传统小馆',
        localName: 'Da Enzo al 29',
        category: 'restaurant',
        summary: '特拉斯提弗列安静石板巷里的家庭式 Trattoria，坚持古法罗马四大意面与当季犹太风味炸朝鲜蓟。',
        coordinates: { lat: 41.8881, lng: 12.4778 },
        address: 'Via dei Vascellari, 29, 00153 Roma RM, Italy',
        neighborhood: '特拉斯提弗列',
        navigationNote: '从老城跨过台伯河岛（Isola Tiberina）南端步行 5 分钟即达。',
        openingHours: '12:15 - 15:00, 19:00 - 23:00（周日休）',
        bookingInfo: '不接受晚餐预订，建议 18:30 到门口排队以赶上第一批 19:00 入座。',
        priceRange: '人均 €28 - €40',
        images: [
          {
            src: './sample/trastevere-trattoria.svg',
            alt: '特拉斯提弗列小馆黑胡椒羊奶酪意面与红酒插图',
            caption: 'Cacio e Pepe、犹太风味炸朝鲜蓟与罗马餐酒'
          }
        ],
        recommendedDishes: [
          {
            name: '黑胡椒羊奶酪粗意面',
            localName: 'Tonarelli Cacio e Pepe',
            description: '只用佩科里诺羊奶酪、现磨黑胡椒与煮面水乳化出的浓郁酱汁，面条筋道弹牙。',
            priceHint: '€15'
          },
          {
            name: '犹太风味炸朝鲜蓟',
            localName: 'Carciofi alla Giudia',
            description: '外层花瓣酥脆似薯片，花心软嫩清甜，罗马春季必点前菜。',
            priceHint: '€9'
          },
          {
            name: '传统培根蛋面',
            localName: 'Rigatoni alla Carbonara',
            description: '焦香风干猪颊肉（Guanciale）配蛋黄奶酪糊，绝不加淡奶油。',
            priceHint: '€15'
          },
          {
            name: '手工提拉米苏',
            localName: 'Tiramisù della Casa',
            description: '马斯卡彭绵密轻盈，浓缩咖啡苦香平衡甜度。',
            priceHint: '€7'
          }
        ],
        tips: ['意大利面传统口感偏硬芯（Al Dente），配一杯 Frascati 白酒或 Cesanese 红酒非常解腻。'],
        tags: ['必吃餐厅', '罗马菜', '特拉斯提弗列']
      },
      {
        id: 'place-roscioli-caffe',
        name: 'Roscioli 百年咖啡烘焙吧',
        localName: 'Roscioli Caffè Pasticceria',
        category: 'cafe',
        summary: '距离酒店步行 2 分钟的罗马清晨仪式感：站着喝一杯浓缩咖啡，配刚出炉的奶油甜面包 Maritozzo。',
        coordinates: { lat: 41.8942, lng: 12.4743 },
        address: 'Piazza Benedetto Cairoli, 16, 00186 Roma RM, Italy',
        neighborhood: '鲜花广场 / 犹太区',
        openingHours: '07:00 - 19:00',
        priceRange: '人均 €6 - €12',
        recommendedDishes: [
          {
            name: '罗马鲜奶油夹心包',
            localName: 'Maritozzo con la panna',
            description: '松软柑橘香气面包切开填入厚厚一层无糖打发鲜奶油。',
            priceHint: '€4.5'
          },
          {
            name: '意式卡布奇诺',
            localName: 'Cappuccino',
            description: '遵循本地习惯只在上午点卡布奇诺。',
            priceHint: '€2.5'
          }
        ],
        tips: ['在罗马咖啡馆站吧台（Al Banco）比坐桌（Al Tavolo）便宜一半，先收银台付款再凭小票给咖啡师。'],
        tags: ['早餐', '咖啡', '烘焙']
      },
      {
        id: 'place-hotel-smeraldo',
        name: 'Hotel Smeraldo Roma',
        localName: 'Hotel Smeraldo',
        category: 'hotel',
        summary: '本次罗马行程下榻酒店，藏身老城静巷，步行可达绝大多数历史遗迹。',
        coordinates: { lat: 41.8944, lng: 12.4737 },
        address: 'Via dei Chippari, 9, 00186 Roma RM, Italy',
        neighborhood: '鲜花广场',
        tags: ['住宿']
      },
      {
        id: 'place-roma-termini',
        name: '罗马特米尼中央火车站',
        localName: 'Roma Termini',
        category: 'transit',
        summary: '罗马核心铁路枢纽，连接机场快线与发往佛罗伦萨、米兰、那不勒斯的高速列车。',
        coordinates: { lat: 41.9009, lng: 12.5020 },
        address: 'Piazza dei Cinquecento, 00185 Roma RM, Italy',
        neighborhood: 'Termini',
        tips: ['站内 Mercato Centrale 美食大厅很适合等车时快速补充意式披萨或意式冰淇淋。'],
        tags: ['火车站', '交通枢纽']
      }
    ],
    days: [
      {
        dayNumber: 1,
        date: '2026-05-11',
        title: '抵达永恒之城、万神殿天光与老城初探',
        summary: '机场快线进城办理入住，午后慢步穿过万神殿与纳沃纳广场，适应罗马节奏。',
        items: [
          {
            id: 'd1-i1',
            timeSlot: '10:23 - 10:55',
            title: '乘 Leonardo Express 机场快线前往罗马特米尼',
            transportId: 'tr-leonardo-express',
            placeId: 'place-roma-termini'
          },
          {
            id: 'd1-i2',
            timeSlot: '11:45 - 13:30',
            title: '前往 Hotel Smeraldo 寄存行李并办理入住',
            accommodationId: 'acc-hotel-smeraldo',
            placeId: 'place-hotel-smeraldo'
          },
          {
            id: 'd1-i3',
            timeSlot: '15:30 - 17:00',
            title: '参观万神殿，在古罗马穹顶圆孔下看午后斜阳',
            placeId: 'place-pantheon',
            highlightIds: ['hl-pantheon-oculus']
          }
        ]
      },
      {
        dayNumber: 2,
        date: '2026-05-12',
        title: '梵蒂冈圣伯多禄大教堂、圣天使桥与特拉斯提弗列晚餐',
        summary: '核心文化日：清晨细读圣伯多禄大教堂的雕塑与穹顶，午后沉浸梵蒂冈博物馆，傍晚过河享用地道罗马菜。',
        items: [
          {
            id: 'd2-i1',
            timeSlot: '07:05 - 07:30',
            title: 'Roscioli 站吧台浓缩咖啡与 Maritozzo 早餐',
            placeId: 'place-roscioli-caffe'
          },
          {
            id: 'd2-i2',
            timeSlot: '08:00 - 11:00',
            title: '深度导览圣伯多禄大教堂（哀悼基督、贝尔尼尼华盖、登大穹顶）',
            placeId: 'place-st-peters-basilica',
            highlightIds: [
              'hl-michelangelo-pieta',
              'hl-bernini-baldacchino',
              'hl-st-peters-dome'
            ],
            note: '入内无信号，直接打开本页看点插图与动线提示。'
          },
          {
            id: 'd2-i3',
            timeSlot: '13:30 - 16:45',
            title: '梵蒂冈博物馆与西斯廷礼拜堂',
            placeId: 'place-vatican-museums',
            highlightIds: ['hl-school-of-athens', 'hl-sistine-chapel']
          },
          {
            id: 'd2-i4',
            timeSlot: '17:15 - 18:15',
            title: '沿协和大道步行至圣天使堡与圣天使桥看台伯河落日',
            placeId: 'place-castel-sant-angelo'
          },
          {
            id: 'd2-i5',
            timeSlot: '18:35 - 21:00',
            title: '特拉斯提弗列 Da Enzo al 29 晚餐',
            placeId: 'place-da-enzo',
            note: '18:35 到门口排队，必点 Cacio e Pepe 与炸朝鲜蓟。'
          }
        ]
      },
      {
        dayNumber: 3,
        date: '2026-05-13',
        title: '鲜花广场晨市与乘红箭高铁北上佛罗伦萨',
        summary: '悠闲退房、最后一杯罗马咖啡，下午从特米尼车站开启托斯卡纳下一段旅程。',
        items: [
          {
            id: 'd3-i1',
            timeSlot: '08:30 - 10:30',
            title: 'Roscioli 早茶与鲜花广场周边漫步',
            placeId: 'place-roscioli-caffe'
          },
          {
            id: 'd3-i2',
            timeSlot: '11:00',
            title: 'Hotel Smeraldo 办理退房',
            accommodationId: 'acc-hotel-smeraldo',
            placeId: 'place-hotel-smeraldo'
          },
          {
            id: 'd3-i3',
            timeSlot: '14:25 - 15:58',
            title: '搭乘 Frecciarossa 9614 前往佛罗伦萨',
            transportId: 'tr-frecciarossa-florence',
            placeId: 'place-roma-termini'
          }
        ]
      }
    ]
  },
  journal: {
    entries: [
      {
        id: 'jr-st-peters-baldacchino',
        dayNumber: 2,
        placeId: 'place-st-peters-basilica',
        highlightId: 'hl-bernini-baldacchino',
        title: '穹顶光柱打在青铜华盖上的那一刻',
        text: '早上八点半走进圣伯多禄中殿，手机彻底没了信号，但提前缓存的离线看点正好派上用场。站在贝尔尼尼华盖前仰望时，一道斜光正好穿过穹顶高窗照在螺旋青铜柱的镀金蜜蜂上，整座教堂安静得只听见低低的回声。',
        mood: '震撼而平静',
        tags: ['光影', '雕塑', '离线好用'],
        mediaIds: ['media-sample-baldacchino-sketch'],
        recordedAt: '2026-05-12T08:42:15+02:00',
        updatedAt: '2026-05-12T08:48:00+02:00'
      },
      {
        id: 'jr-tiber-bookstall-freeform',
        dayNumber: 2,
        adHocPlaceName: '台伯河畔不知名的旧书摊与梧桐树荫',
        coordinates: { lat: 41.8962, lng: 12.4694 },
        title: '顺路偶遇的河畔夕阳与手风琴',
        text: '从圣天使桥往特拉斯提弗列走时，在河堤拐角遇到一个摆满泛黄罗马老明信片的旧书摊，远远飘来手风琴声。没有列在行程单里，但却是今天最松弛的二十分钟，随手录了一小段现场环境音留作纪念。',
        mood: '松弛',
        tags: ['自由随笔', '偶遇', '声音记忆'],
        mediaIds: ['media-sample-tiber-ambient'],
        recordedAt: '2026-05-12T18:04:30+02:00',
        updatedAt: '2026-05-12T18:06:10+02:00'
      }
    ],
    media: [
      {
        id: 'media-sample-baldacchino-sketch',
        kind: 'photo',
        mimeType: 'image/svg+xml',
        fileName: 'baldacchino-morning-light.svg',
        byteSize: SAMPLE_BALDACCHINO_SVG_BYTES.byteLength,
        width: 640,
        height: 420,
        capturedAt: '2026-05-12T08:41:50+02:00',
        caption: '圣伯多禄大教堂清晨光束下的贝尔尼尼青铜华盖',
        packagePath: 'media/baldacchino-morning-light.svg'
      },
      {
        id: 'media-sample-tiber-ambient',
        kind: 'audio',
        mimeType: 'audio/wav',
        fileName: 'tiber-sunset-accordion.wav',
        byteSize: SAMPLE_TIBER_WAV_BYTES.byteLength,
        durationSec: 1,
        capturedAt: '2026-05-12T18:03:45+02:00',
        caption: '台伯河畔黄昏手风琴与风声（离线示例语音备忘）',
        packagePath: 'media/tiber-sunset-accordion.wav'
      }
    ]
  },
  memory: {
    title: '罗马三日：石墙、青铜与台伯河的暖色回声',
    subtitle: '事后整理回忆示例（保留全部原始导览与现场随笔）',
    summary:
      '三天里我们把脚步交给罗马凹凸的石板路：在万神殿读懂两千年前的天光刻度，在圣伯多禄大教堂的离线静默里凝视贝尔尼尼的青铜华盖，又在台伯河畔偶遇的旧书摊与特拉斯提弗列的黑胡椒意面里，把一座宏大的古城走成了温热的日常。',
    organization: 'by-day',
    sections: [
      {
        id: 'mem-sec-day2-vatican-tiber',
        dayNumber: 2,
        title: '第二日：从晨光中的青铜华盖到河畔旧书摊',
        paragraphs: [
          '清晨七点的罗马还带着咖啡馆蒸汽的微温。在 Roscioli 站着喝完一杯浓缩、咬下蓬松的奶油 Maritozzo 后，我们沿着仍在苏醒的街道一路走到圣伯多禄广场。',
          '大教堂厚重的石墙屏蔽了外界所有讯号，却让人前所未有地专注。八点半的光柱恰巧斜穿过米开朗基罗的穹顶高窗，落在贝尔尼尼那四根盘旋向上的青铜柱上——事先读过的巴贝里尼蜜蜂徽章与垂坠铜穗，在真实尺度的震撼里瞬间鲜活起来。',
          '傍晚从圣天使桥南下特拉斯提弗列时，河堤边一场计划外的停留成了整趟旅程最温柔的注脚：泛黄的老明信片、远处隐约的手风琴声，以及随后在 Da Enzo 端上桌时热气腾腾的 Cacio e Pepe。'
        ],
        pullQuote: '厚重的石墙隔开了网络信号，却让晨光与青铜华盖的尺度真正留在了记忆里。',
        placeIds: [
          'place-roscioli-caffe',
          'place-st-peters-basilica',
          'place-castel-sant-angelo',
          'place-da-enzo'
        ],
        journalEntryIds: ['jr-st-peters-baldacchino', 'jr-tiber-bookstall-freeform'],
        featuredMediaIds: ['media-sample-baldacchino-sketch', 'media-sample-tiber-ambient'],
        featuredImages: [
          {
            src: './sample/bernini-baldacchino.svg',
            alt: '贝尔尼尼青铜华盖插图',
            caption: '第二日清晨在圣伯多禄大教堂停留最久的看点'
          }
        ]
      }
    ],
    importMeta: {
      importedAt: '2026-05-15T20:30:00+08:00',
      curatedBy: '示范回忆整理（External Agent 示例）',
      sourcePackageVersion: CURRENT_SCHEMA_VERSION,
      notes: '基于行程导览与两段现场随笔整理生成，所有原始记录与媒体引用均完整保留。'
    }
  }
};

/**
 * Resolve built-in offline media Blob payloads corresponding to a trip's declared `journal.media`.
 */
export function getBuiltInSampleMediaForTrip(trip: TripArchive): SampleMediaSeed[] {
  const seeds: SampleMediaSeed[] = [];
  for (const item of trip.journal.media) {
    const asset = SAMPLE_MEDIA_BINARY_BY_ID[item.id];
    if (!asset) continue;
    const copy = new Uint8Array(asset.bytes.byteLength);
    copy.set(asset.bytes);
    seeds.push({
      id: item.id,
      tripId: trip.meta.id,
      kind: item.kind,
      mimeType: item.mimeType || asset.mimeType,
      fileName: item.fileName,
      blob: new Blob([copy], { type: item.mimeType || asset.mimeType }),
      capturedAt: item.capturedAt
    });
  }
  return seeds;
}

/**
 * Create the offline binary media Blob payloads matching `SAMPLE_ROME_TRIP.journal.media`.
 */
export function createSampleRomeMedia(tripId: string = SAMPLE_ROME_TRIP_ID): SampleMediaSeed[] {
  return getBuiltInSampleMediaForTrip({
    ...SAMPLE_ROME_TRIP,
    meta: { ...SAMPLE_ROME_TRIP.meta, id: tripId }
  });
}
