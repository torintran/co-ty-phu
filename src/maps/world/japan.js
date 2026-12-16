// Japan Tour Map Pack (Nhật Bản Du Ký) — 40-tile Japan landmarks board
import { tr } from '../../i18n/index.js';
import { formatMoney } from '../../data/currency.js';
import { bi, biDesc, makeCard, taxDesc, P, R } from '../schema.js';

export const JAPAN_GROUPS = {
  hokkaido: {
    get name() { return tr('map.japan.hokkaidoSapporo'); },
    icon: '❄️',
    hex: 0x8d5b2d,
    css: '#8d5b2d',
    facadeKey: 'agriculture',
  },
  hakone: {
    get name() { return tr('map.japan.hakoneMtFuji'); },
    icon: '🗻',
    hex: 0x4db6e8,
    css: '#4db6e8',
    facadeKey: 'ecommerce',
  },
  kyoto: {
    get name() { return tr('map.japan.historicKyoto'); },
    icon: '⛩️',
    hex: 0xd94f8e,
    css: '#d94f8e',
    facadeKey: 'culture',
  },
  nara_kobe: {
    get name() { return tr('map.japan.naraKobe'); },
    icon: '🦌',
    hex: 0xf08a24,
    css: '#f08a24',
    facadeKey: 'energy',
  },
  osaka: {
    get name() { return tr('map.japan.osaka'); },
    icon: '🏯',
    hex: 0xd42c2c,
    css: '#d42c2c',
    facadeKey: 'biotech',
  },
  hiroshima_okinawa: {
    get name() { return tr('map.japan.hiroshimaOkinawa'); },
    icon: '🌺',
    hex: 0xe8d21f,
    css: '#e8d21f',
    facadeKey: 'semiconductor',
  },
  tokyo_west: {
    get name() { return tr('map.japan.tokyoShibuya'); },
    icon: '🗼',
    hex: 0x2b9e4b,
    css: '#2b9e4b',
    facadeKey: 'ai',
  },
  tokyo_east: {
    get name() { return tr('map.japan.tokyoGinza'); },
    icon: '💎',
    hex: 0x2745a8,
    css: '#2745a8',
    facadeKey: 'fintech',
  },
  railroad: {
    get name() { return tr('map.japan.shinkansenAirports'); },
    icon: '🚅',
    hex: 0x333333,
    css: '#333333',
    facadeKey: 'railroad',
  },
  utility: {
    get name() { return tr('map.japan.japanInfrastructure'); },
    icon: '⚡',
    hex: 0x7a7a7a,
    css: '#7a7a7a',
    facadeKey: 'utility',
  },
};

export const JAPAN_TILES = [
  // 0..9
  { type: 'go',       ...bi('common.startGo') },
  { type: 'property', ...bi('map.japan.otaruCanal'),              color: 'hokkaido',          price: P(60),  houseCost: P(50),  rents: R([2, 10, 30, 90, 160, 250]) },
  { type: 'lottery',  ...bi('map.japan.takarakujiLottery') },
  { type: 'property', ...bi('map.japan.sapporoClockTower'), color: 'hokkaido',         price: P(60),  houseCost: P(50),  rents: R([4, 20, 60, 180, 320, 450]) },
  { type: 'tax',      ...bi('map.japan.consumptionTax'),          amount: P(200), ...taxDesc(P(200)) },
  { type: 'railroad', ...bi('map.japan.tokyoShinkansen'),    price: P(200) },
  { type: 'property', ...bi('map.japan.hakoneOnsen'),      color: 'hakone',            price: P(100), houseCost: P(50),  rents: R([6, 30, 90, 270, 400, 550]) },
  { type: 'chance',   ...bi('common.chance') },
  { type: 'property', ...bi('map.japan.lakeKawaguchi'),             color: 'hakone',            price: P(100), houseCost: P(50),  rents: R([6, 30, 90, 270, 400, 550]), landmarkKind: 'bay' },
  { type: 'property', ...bi('map.japan.mountFuji'),                   color: 'hakone',            price: P(120), houseCost: P(50),  rents: R([8, 40, 100, 300, 450, 600]), landmarkKind: 'mountain' },

  // 10..19
  { type: 'jail',     ...bi('map.japan.jrCheckpoint') },
  { type: 'property', ...bi('map.japan.arashiyamaBamboo'),   color: 'kyoto',             price: P(140), houseCost: P(100), rents: R([10, 50, 150, 450, 625, 750]) },
  { type: 'utility',  ...bi('map.japan.tepcoPowerGrid'),         price: P(150) },
  { type: 'property', ...bi('map.japan.fushimiInariShrine'),  color: 'kyoto',             price: P(140), houseCost: P(100), rents: R([10, 50, 150, 450, 625, 750]), landmarkKind: 'pagoda' },
  { type: 'property', ...bi('map.japan.kinkakuJiPavilion'), color: 'kyoto',            price: P(160), houseCost: P(100), rents: R([12, 60, 180, 500, 700, 900]), landmarkKind: 'pagoda' },
  { type: 'railroad', ...bi('map.japan.naritaIntlAirport'),      price: P(200) },
  { type: 'property', ...bi('map.japan.naraDeerPark'),           color: 'nara_kobe',         price: P(180), houseCost: P(100), rents: R([14, 70, 200, 550, 750, 950]) },
  { type: 'hospital', ...bi('map.japan.centralClinic') },
  { type: 'property', ...bi('map.japan.kobeHarborland'),               color: 'nara_kobe',         price: P(180), houseCost: P(100), rents: R([14, 70, 200, 550, 750, 950]) },
  { type: 'property', ...bi('map.japan.akashiKaikyoBridge'),  color: 'nara_kobe',         price: P(200), houseCost: P(100), rents: R([16, 80, 220, 600, 800, 1000]), landmarkKind: 'bridge' },

  // 20..29
  { type: 'parking',  ...bi('map.japan.onsenSanctuary') },
  { type: 'property', ...bi('map.japan.dotonboriStreet'),      color: 'osaka',             price: P(220), houseCost: P(150), rents: R([18, 90, 250, 700, 875, 1050]), landmarkKind: 'lantern' },
  { type: 'chance',   ...bi('common.chance') },
  { type: 'property', ...bi('map.japan.osakaCastle'),              color: 'osaka',             price: P(220), houseCost: P(150), rents: R([18, 90, 250, 700, 875, 1050]), landmarkKind: 'pagoda' },
  { type: 'property', ...bi('map.japan.universalStudiosJapan'), color: 'osaka',             price: P(240), houseCost: P(150), rents: R([20, 100, 300, 750, 925, 1100]) },
  { type: 'railroad', ...bi('map.japan.kansaiIntlAirport'),      price: P(200) },
  { type: 'property', ...bi('map.japan.miyajimaIsland'),       color: 'hiroshima_okinawa', price: P(260), houseCost: P(150), rents: R([22, 110, 330, 800, 975, 1150]), landmarkKind: 'pagoda' },
  { type: 'property', ...bi('map.japan.hiroshimaPeacePark'), color: 'hiroshima_okinawa', price: P(260), houseCost: P(150), rents: R([22, 110, 330, 800, 975, 1150]) },
  { type: 'utility',  ...bi('map.japan.ntt5gFiber'),          price: P(150) },
  { type: 'property', ...bi('map.japan.okinawaEmeraldCoast'),  color: 'hiroshima_okinawa', price: P(280), houseCost: P(150), rents: R([24, 120, 360, 850, 1025, 1200]), landmarkKind: 'resort' },

  // 30..39
  { type: 'gotojail', ...bi('map.japan.customsInspection') },
  { type: 'property', ...bi('map.japan.shibuyaCrossing'),         color: 'tokyo_west',        price: P(300), houseCost: P(200), rents: R([26, 130, 390, 900, 1100, 1275]) },
  { type: 'property', ...bi('map.japan.shinjukuDistrict'), color: 'tokyo_west',        price: P(300), houseCost: P(200), rents: R([26, 130, 390, 900, 1100, 1275]) },
  { type: 'chest',    ...bi('map.japan.omikujiFortune') },
  { type: 'property', ...bi('map.japan.tokyoSkytree'),        color: 'tokyo_west',        price: P(320), houseCost: P(200), rents: R([28, 150, 450, 1000, 1200, 1400]), landmarkKind: 'spire' },
  { type: 'railroad', ...bi('map.japan.hanedaIntlAirport'),      price: P(200) },
  { type: 'chance',   ...bi('common.chance') },
  { type: 'property', ...bi('map.japan.akihabaraElectricTown'), color: 'tokyo_east', price: P(350), houseCost: P(200), rents: R([35, 175, 500, 1100, 1300, 1500]) },
  { type: 'tax',      ...bi('map.japan.luxuryPropertyTax'),   amount: P(100), ...taxDesc(P(100)) },
  { type: 'property', ...bi('map.japan.ginzaGrandAvenue'),         color: 'tokyo_east',        price: P(400), houseCost: P(200), rents: R([50, 200, 600, 1400, 1700, 2000]), landmarkKind: 'spire' },
];

export const JAPAN_CHANCE_CARDS = [
  makeCard(() => tr('map.japan.boardTheNozomiShinkansenAdvance', { money: formatMoney(P(200)) }), { kind: 'moveTo', to: 0, collectGo: true }),
  makeCard(() => tr('map.japan.cherryBlossomSeasonPeaksReceive', { money: formatMoney(P(100)) }), { kind: 'money', amount: P(100) }),
  makeCard(() => tr('map.japan.yourKyotoTeaCeremonyIs', { money: formatMoney(P(25)) }), { kind: 'moneyEach', amount: P(25) }),
  makeCard(() => tr('map.japan.drewDaikichiGreatLuckReceived'), { kind: 'item', item: 'remote', n: 1 }),
  makeCard(() => tr('map.japan.omamoriLuckyCharmReceivedRent'), { kind: 'item', item: 'rentFree', n: 1 }),
  makeCard(() => tr('map.japan.jrExpressPassReceivedTurbo'), { kind: 'item', item: 'boost', n: 1 }),
  makeCard(() => tr('map.japan.cityBudgetRebalanceReceivedWealth'), { kind: 'item', item: 'equalize', n: 1 }),
  makeCard(() => tr('map.japan.corporateNinjaRaidReceivedHeist'), { kind: 'item', item: 'rob', n: 1 }),
  makeCard(() => tr('map.japan.inviteARivalToHakone'), { kind: 'item', item: 'hibernate', n: 1 }),
  makeCard(() => tr('map.japan.matsuriFestivalDrawsGlobalCrowds'), { kind: 'industry', mode: 'boom' }),
  makeCard(() => tr('map.japan.travelToTheNearestShinkansen'), { kind: 'nearest', target: 'railroad' }),
  makeCard(() => tr('map.japan.visitTokyoSkytreeCollectIf', { money: formatMoney(P(200)) }), { kind: 'moveTo', to: 34, collectGo: true }),
  makeCard(() => tr('map.japan.diplomaticClearanceReceivedGetOut'), { kind: 'jailCard' }),
  makeCard(() => tr('map.japan.shinkansenRightOnScheduleAdvance'), { kind: 'moveSteps', steps: 3 }),
  makeCard(() => tr('map.japan.hostedAkihabaraAnimeExpoCollect', { money: formatMoney(P(50)) }), { kind: 'moneyEach', amount: P(50) }),
  makeCard(() => tr('map.japan.tokyoNikkeiInsiderBriefReceived'), { kind: 'item', item: 'intel', n: 1 }),
  makeCard(() => tr('map.japan.globalInflowsSurgeARandom'), { kind: 'news', mode: 'up' }),
  makeCard(() => tr('map.japan.smartCityZoningApprovedReceived'), { kind: 'item', item: 'permit', n: 2 }),
  makeCard(() => tr('map.japan.keiretsuCharterGrantedReceivedCompany'), { kind: 'item', item: 'charter', n: 1 }),
];

export const JAPAN_CHEST_CARDS = [
  makeCard(() => tr('map.japan.seismicRetrofitInspectionPay', { money: formatMoney(P(100)) }), { kind: 'money', amount: -P(100) }),
  makeCard(() => tr('map.japan.hokkaidoBlizzardLingersARandom'), { kind: 'industry', mode: 'bust' }),
  makeCard(() => tr('map.japan.railMaintenanceSurchargePay', { money: formatMoney(P(80)) }), { kind: 'money', amount: -P(80) }),
  makeCard(() => tr('map.japan.customsAuditGoDirectlyTo'), { kind: 'jail' }),
  makeCard(() => tr('map.japan.architecturalRestorationPayPerBuilding', { money: formatMoney(P(30)), money2: formatMoney(P(120)) }), { kind: 'repair', house: P(30), hotel: P(120) }),
  makeCard(() => tr('map.japan.zoningHeightViolationSpottedReceived'), { kind: 'item', item: 'demolish', n: 1 }),
  makeCard(() => tr('map.japan.propertyExchangeDealReceivedLand'), { kind: 'item', item: 'swap', n: 1 }),
  makeCard(() => tr('map.japan.hostedAGinzaOmakaseDinner', { money: formatMoney(P(15)) }), { kind: 'moneyEach', amount: -P(15) }),
  makeCard(() => tr('map.japan.routineClinicCheckupPay', { money: formatMoney(P(50)) }), { kind: 'money', amount: -P(50) }),
  makeCard(() => tr('map.japan.missedTheLastTrainAt'), { kind: 'moveSteps', steps: -3 }),
  makeCard(() => tr('map.japan.taxFreeShoppingRefundReceive', { money: formatMoney(P(30)) }), { kind: 'money', amount: P(30) }),
  makeCard(() => tr('map.japan.fortuneTurnsReceivedLoadedDice'), { kind: 'item', item: 'remote', n: 1 }),
  makeCard(() => tr('map.japan.tokyoMarketBulletinReceivedMarket'), { kind: 'item', item: 'intel', n: 1 }),
  makeCard(() => tr('map.japan.currencyVolatilityARandomRegion'), { kind: 'news', mode: 'down' }),
  makeCard(() => tr('map.japan.greenBuildingGrantReceivedBuild'), { kind: 'item', item: 'permit', n: 1 }),
  makeCard(() => tr('map.japan.techStartupGrantReceivedCompany'), { kind: 'item', item: 'charter', n: 1 }),
];

export const JAPAN_MAP = {
  id: 'japan',
  flag: '🇯🇵',
  currency: { symbol: '¥', position: 'prefix', space: false, nameKey: 'map.japan.currencyName' },
  ...bi('map.japan.japanTour'),
  ...biDesc('map.japan.exploreJapanFromHokkaidoMt'),
  theme: {
    skyHex: 0x1b1528,
    fogHex: 0x1b1528,
    boardTint: 0x261d38,
    accentHex: 0xff8fab,
    get centerTitle() {
      return tr('map.japan.japanTour2');
    },
    get centerSubtitle() {
      return tr('common.mONOP');
    },
  },
  groups: JAPAN_GROUPS,
  tiles: JAPAN_TILES,
  decks: {
    chance: JAPAN_CHANCE_CARDS,
    chest: JAPAN_CHEST_CARDS,
  },
};

export default JAPAN_MAP;
