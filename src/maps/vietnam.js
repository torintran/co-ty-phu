// Vietnam Landmarks Map Pack (Việt Nam Du Ký) — 40-tile flagship Vietnamese board
import { tr } from '../i18n/index.js';
import { formatMoney } from '../data/currency.js';
import { bi, biDesc, makeCard, taxDesc, P, R } from './schema.js';

export const VIETNAM_GROUPS = {
  sapa: {
    get name() { return tr('map.vietnam.northwestSaPa'); },
    icon: '🏔️',
    hex: 0x8d5b2d,
    css: '#8d5b2d',
    facadeKey: 'agriculture',
  },
  halong: {
    get name() { return tr('map.vietnam.haLongBay'); },
    icon: '⛵',
    hex: 0x4db6e8,
    css: '#4db6e8',
    facadeKey: 'ecommerce',
  },
  hanoi: {
    get name() { return tr('map.vietnam.hanoiCapital'); },
    icon: '🏛️',
    hex: 0xd94f8e,
    css: '#d94f8e',
    facadeKey: 'culture',
  },
  hue_hoian: {
    get name() { return tr('map.vietnam.hueHoiAn'); },
    icon: '🏮',
    hex: 0xf08a24,
    css: '#f08a24',
    facadeKey: 'energy',
  },
  danang: {
    get name() { return tr('map.vietnam.daNang'); },
    icon: '🐉',
    hex: 0xd42c2c,
    css: '#d42c2c',
    facadeKey: 'biotech',
  },
  nhatrang_dalat: {
    get name() { return tr('map.vietnam.nhaTrangDaLat'); },
    icon: '🌸',
    hex: 0xe8d21f,
    css: '#e8d21f',
    facadeKey: 'semiconductor',
  },
  hcm: {
    get name() { return tr('map.vietnam.hoChiMinhCity'); },
    icon: '🏙️',
    hex: 0x2b9e4b,
    css: '#2b9e4b',
    facadeKey: 'ai',
  },
  phuquoc: {
    get name() { return tr('map.vietnam.phuQuocIsland'); },
    icon: '🏝️',
    hex: 0x2745a8,
    css: '#2745a8',
    facadeKey: 'fintech',
  },
  railroad: {
    get name() { return tr('common.transportHub'); },
    icon: '✈️',
    hex: 0x333333,
    css: '#333333',
    facadeKey: 'railroad',
  },
  utility: {
    get name() { return tr('map.vietnam.nationalInfrastructure'); },
    icon: '⚡',
    hex: 0x7a7a7a,
    css: '#7a7a7a',
    facadeKey: 'utility',
  },
};

export const VIETNAM_TILES = [
  // 0..9
  { type: 'go',       ...bi('common.startGo') },
  { type: 'property', ...bi('map.vietnam.catCatVillage'),             color: 'sapa',           price: P(60),  houseCost: P(50),  rents: R([2, 10, 30, 90, 160, 250]) },
  { type: 'lottery',  ...bi('map.vietnam.nationalLottery') },
  { type: 'property', ...bi('map.vietnam.fansipanPeak'),             color: 'sapa',           price: P(60),  houseCost: P(50),  rents: R([4, 20, 60, 180, 320, 450]), landmarkKind: 'mountain' },
  { type: 'tax',      ...bi('map.vietnam.tourismTax'),                amount: P(200), ...taxDesc(P(200)) },
  { type: 'railroad', ...bi('map.vietnam.hanoiRailwayStation'),         price: P(200) },
  { type: 'property', ...bi('map.vietnam.tuanChauIsland'),          color: 'halong',         price: P(100), houseCost: P(50),  rents: R([6, 30, 90, 270, 400, 550]) },
  { type: 'chance',   ...bi('common.chance') },
  { type: 'property', ...bi('map.vietnam.sungSotCave'),             color: 'halong',         price: P(100), houseCost: P(50),  rents: R([6, 30, 90, 270, 400, 550]) },
  { type: 'property', ...bi('map.vietnam.haLongBay'),                color: 'halong',         price: P(120), houseCost: P(50),  rents: R([8, 40, 100, 300, 450, 600]), landmarkKind: 'bay' },

  // 10..19
  { type: 'jail',     ...bi('map.vietnam.trafficCheckpoint') },
  { type: 'property', ...bi('map.vietnam.hanoiOldQuarter'),         color: 'hanoi',          price: P(140), houseCost: P(100), rents: R([10, 50, 150, 450, 625, 750]) },
  { type: 'utility',  ...bi('map.vietnam.evnNationalGrid'),          price: P(150) },
  { type: 'property', ...bi('map.vietnam.hoanKiemLake'),             color: 'hanoi',          price: P(140), houseCost: P(100), rents: R([10, 50, 150, 450, 625, 750]), landmarkKind: 'pagoda' },
  { type: 'property', ...bi('map.vietnam.templeOfLiterature'), color: 'hanoi',       price: P(160), houseCost: P(100), rents: R([12, 60, 180, 500, 700, 900]) },
  { type: 'railroad', ...bi('map.vietnam.noiBaiIntlAirport'),    price: P(200) },
  { type: 'property', ...bi('map.vietnam.hueImperialCity'),           color: 'hue_hoian',      price: P(180), houseCost: P(100), rents: R([14, 70, 200, 550, 750, 950]) },
  { type: 'hospital', ...bi('map.vietnam.medicalStation') },
  { type: 'property', ...bi('map.vietnam.japaneseCoveredBridge'), color: 'hue_hoian',      price: P(180), houseCost: P(100), rents: R([14, 70, 200, 550, 750, 950]) },
  { type: 'property', ...bi('map.vietnam.hoiAnAncientTown'),       color: 'hue_hoian',      price: P(200), houseCost: P(100), rents: R([16, 80, 220, 600, 800, 1000]), landmarkKind: 'lantern' },

  // 20..29
  { type: 'parking',  ...bi('map.vietnam.haiVanPass') },
  { type: 'property', ...bi('map.vietnam.myKheBeach'),                color: 'danang',         price: P(220), houseCost: P(150), rents: R([18, 90, 250, 700, 875, 1050]) },
  { type: 'chance',   ...bi('common.chance') },
  { type: 'property', ...bi('map.vietnam.dragonBridge'),                  color: 'danang',         price: P(220), houseCost: P(150), rents: R([18, 90, 250, 700, 875, 1050]), landmarkKind: 'bridge' },
  { type: 'property', ...bi('map.vietnam.goldenBridgeBaNa'),      color: 'danang',         price: P(240), houseCost: P(150), rents: R([20, 100, 300, 750, 925, 1100]), landmarkKind: 'bridge' },
  { type: 'railroad', ...bi('map.vietnam.haiPhongSeaport'),        price: P(200) },
  { type: 'property', ...bi('map.vietnam.poNagarChamTowers'),    color: 'nhatrang_dalat', price: P(260), houseCost: P(150), rents: R([22, 110, 330, 800, 975, 1150]) },
  { type: 'property', ...bi('map.vietnam.xuanHuongLake'),           color: 'nhatrang_dalat', price: P(260), houseCost: P(150), rents: R([22, 110, 330, 800, 975, 1150]) },
  { type: 'utility',  ...bi('map.vietnam.national5gNetwork'), price: P(150) },
  { type: 'property', ...bi('map.vietnam.lamVienSquare'),   color: 'nhatrang_dalat', price: P(280), houseCost: P(150), rents: R([24, 120, 360, 850, 1025, 1200]) },

  // 30..39
  { type: 'gotojail', ...bi('map.vietnam.trafficInspection') },
  { type: 'property', ...bi('map.vietnam.benThanhMarket'),          color: 'hcm',            price: P(300), houseCost: P(200), rents: R([26, 130, 390, 900, 1100, 1275]) },
  { type: 'property', ...bi('map.vietnam.notreDameCathedral'),     color: 'hcm',            price: P(300), houseCost: P(200), rents: R([26, 130, 390, 900, 1100, 1275]) },
  { type: 'chest',    ...bi('map.vietnam.destiny') },
  { type: 'property', ...bi('map.vietnam.landmark81'),                 color: 'hcm',            price: P(320), houseCost: P(200), rents: R([28, 150, 450, 1000, 1200, 1400]), landmarkKind: 'spire' },
  { type: 'railroad', ...bi('map.vietnam.tanSonNhatAirport'), price: P(200) },
  { type: 'chance',   ...bi('common.chance') },
  { type: 'property', ...bi('map.vietnam.honThomCableCar'),    color: 'phuquoc',        price: P(350), houseCost: P(200), rents: R([35, 175, 500, 1100, 1300, 1500]) },
  { type: 'tax',      ...bi('map.vietnam.luxuryTax'),              amount: P(100), ...taxDesc(P(100)) },
  { type: 'property', ...bi('map.vietnam.grandWorldSaoBeach'), color: 'phuquoc',  price: P(400), houseCost: P(200), rents: R([50, 200, 600, 1400, 1700, 2000]), landmarkKind: 'resort' },
];

export const VIETNAM_CHANCE_CARDS = [
  makeCard(() => tr('map.vietnam.reunificationExpressDepartsAdvanceTo', { money: formatMoney(P(200)) }), { kind: 'moveTo', to: 0, collectGo: true }),
  makeCard(() => tr('map.vietnam.summerTourismBoomReceiveHospitality', { money: formatMoney(P(100)) }), { kind: 'money', amount: P(100) }),
  makeCard(() => tr('map.vietnam.tetLunarNewYearLucky', { money: formatMoney(P(25)) }), { kind: 'moneyEach', amount: P(25) }),
  makeCard(() => tr('map.vietnam.luckyEncounterAtBenThanh'), { kind: 'item', item: 'remote', n: 1 }),
  makeCard(() => tr('map.vietnam.vietnamTravelVipPassReceived'), { kind: 'item', item: 'rentFree', n: 1 }),
  makeCard(() => tr('map.vietnam.cruisingTheNorthSouthExpressway'), { kind: 'item', item: 'boost', n: 1 }),
  makeCard(() => tr('map.vietnam.communitySolidaritySpiritReceivedWealth'), { kind: 'item', item: 'equalize', n: 1 }),
  makeCard(() => tr('map.vietnam.surpriseAcquisitionDealReceivedHeist'), { kind: 'item', item: 'rob', n: 1 }),
  makeCard(() => tr('map.vietnam.inviteARivalToDa'), { kind: 'item', item: 'hibernate', n: 1 }),
  makeCard(() => tr('map.vietnam.unescoHeritageSpotlightARandom'), { kind: 'industry', mode: 'boom' }),
  makeCard(() => tr('map.vietnam.travelToTheNearestTransport'), { kind: 'nearest', target: 'railroad' }),
  makeCard(() => tr('map.vietnam.flyStraightToLandmark81', { money: formatMoney(P(200)) }), { kind: 'moveTo', to: 34, collectGo: true }),
  makeCard(() => tr('map.vietnam.specialClearancePassGrantedReceived'), { kind: 'jailCard' }),
  makeCard(() => tr('map.vietnam.favorableCoastalWindsAdvance3'), { kind: 'moveSteps', steps: 3 }),
  makeCard(() => tr('map.vietnam.hostedDaNangInternationalFireworks', { money: formatMoney(P(50)) }), { kind: 'moneyEach', amount: P(50) }),
  makeCard(() => tr('map.vietnam.gotWordOfNewInfrastructure'), { kind: 'item', item: 'intel', n: 1 }),
  makeCard(() => tr('map.vietnam.foreignInvestmentPoursInA'), { kind: 'news', mode: 'up' }),
  makeCard(() => tr('map.vietnam.fastTrackedUrbanPermitsReceived'), { kind: 'item', item: 'permit', n: 2 }),
  makeCard(() => tr('map.vietnam.tourismEnterpriseIncentiveReceivedCompany'), { kind: 'item', item: 'charter', n: 1 }),
  makeCard(() => tr('map.vietnam.wonResortDevelopmentTenderReceived'), { kind: 'item', item: 'permit', n: 1 }),
];

export const VIETNAM_CHEST_CARDS = [
  makeCard(() => tr('map.vietnam.coastalTyphoonHitsPayFor', { money: formatMoney(P(100)) }), { kind: 'money', amount: -P(100) }),
  makeCard(() => tr('map.vietnam.offPeakTourismSeasonA'), { kind: 'industry', mode: 'bust' }),
  makeCard(() => tr('map.vietnam.monsoonConstructionDelayPayOverrun', { money: formatMoney(P(80)) }), { kind: 'money', amount: -P(80) }),
  makeCard(() => tr('map.vietnam.trafficViolationGoDirectlyTo'), { kind: 'jail' }),
  makeCard(() => tr('map.vietnam.heritageResortMaintenancePayPer', { money: formatMoney(P(30)), money2: formatMoney(P(120)) }), { kind: 'repair', house: P(30), hotel: P(120) }),
  makeCard(() => tr('map.vietnam.inspectorFlagsRivalZoningIssue'), { kind: 'item', item: 'demolish', n: 1 }),
  makeCard(() => tr('map.vietnam.landPortfolioSwapOpportunityReceived'), { kind: 'item', item: 'swap', n: 1 }),
  makeCard(() => tr('map.vietnam.hostedAPhuQuocSeafood', { money: formatMoney(P(15)) }), { kind: 'moneyEach', amount: -P(15) }),
  makeCard(() => tr('map.vietnam.postTripHealthCheckupPay', { money: formatMoney(P(50)) }), { kind: 'money', amount: -P(50) }),
  makeCard(() => tr('map.vietnam.rushHourTrafficMissedYour', { money: formatMoney(P(60)) }), { kind: 'money', amount: -P(60) }),
  makeCard(() => tr('map.vietnam.leftYourPassportAtThe'), { kind: 'moveSteps', steps: -3 }),
  makeCard(() => tr('map.vietnam.tourBusRepairOnThe', { money: formatMoney(P(40)) }), { kind: 'money', amount: -P(40) }),
  makeCard(() => tr('map.vietnam.snaggedAGoldenHourTicket'), { kind: 'item', item: 'remote', n: 1 }),
  makeCard(() => tr('map.vietnam.touristVatRefundApprovedReceive', { money: formatMoney(P(30)) }), { kind: 'money', amount: P(30) }),
  makeCard(() => tr('map.vietnam.yourHaLongBayPhoto', { money: formatMoney(P(20)) }), { kind: 'money', amount: P(20) }),
  makeCard(() => tr('map.vietnam.travelExpoInsiderTipReceived'), { kind: 'item', item: 'intel', n: 1 }),
  makeCard(() => tr('map.vietnam.airfareHikeRumorsARandom'), { kind: 'news', mode: 'down' }),
  makeCard(() => tr('map.vietnam.infrastructureFundGrantReceivedBuild'), { kind: 'item', item: 'permit', n: 1 }),
  makeCard(() => tr('map.vietnam.ecoTourismStartupSupportReceived'), { kind: 'item', item: 'charter', n: 1 }),
];

export const VIETNAM_MAP = {
  id: 'vietnam',
  flag: '🇻🇳',
  currency: { symbol: '₫', position: 'suffix', space: false, nameKey: 'map.vietnam.currencyName' },
  ...bi('map.vietnam.vietnamLandmarks'),
  ...biDesc('map.vietnam.journeyAcrossVietnamFromSa'),
  theme: {
    skyHex: 0x0f2537,
    fogHex: 0x0f2537,
    boardTint: 0x16324a,
    accentHex: 0xf0c75e,
    get centerTitle() {
      return tr('map.vietnam.vietnamLandmarks2');
    },
    get centerSubtitle() {
      return tr('common.mONOP');
    },
  },
  groups: VIETNAM_GROUPS,
  tiles: VIETNAM_TILES,
  decks: {
    chance: VIETNAM_CHANCE_CARDS,
    chest: VIETNAM_CHEST_CARDS,
  },
};

export default VIETNAM_MAP;
