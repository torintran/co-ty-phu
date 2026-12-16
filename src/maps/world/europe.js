// Grand Europe Map Pack (Châu Âu Cổ Điển) — 40-tile European landmarks board
import { tr } from '../../i18n/index.js';
import { formatMoney } from '../../data/currency.js';
import { bi, biDesc, makeCard, taxDesc, P, R } from '../schema.js';

export const EUROPE_GROUPS = {
  prague: {
    get name() { return tr('map.europe.pragueCzechia'); },
    icon: '🏰',
    hex: 0x8d5b2d,
    css: '#8d5b2d',
    facadeKey: 'agriculture',
  },
  vienna: {
    get name() { return tr('map.europe.viennaAustria'); },
    icon: '🎻',
    hex: 0x4db6e8,
    css: '#4db6e8',
    facadeKey: 'ecommerce',
  },
  amsterdam: {
    get name() { return tr('map.europe.amsterdamNetherlands'); },
    icon: '🌷',
    hex: 0xd94f8e,
    css: '#d94f8e',
    facadeKey: 'culture',
  },
  barcelona: {
    get name() { return tr('map.europe.barcelonaSpain'); },
    icon: '☀️',
    hex: 0xf08a24,
    css: '#f08a24',
    facadeKey: 'energy',
  },
  rome: {
    get name() { return tr('map.europe.romeItaly'); },
    icon: '🏛️',
    hex: 0xd42c2c,
    css: '#d42c2c',
    facadeKey: 'biotech',
  },
  zurich: {
    get name() { return tr('map.europe.zurichSwitzerland'); },
    icon: '⛰️',
    hex: 0xe8d21f,
    css: '#e8d21f',
    facadeKey: 'semiconductor',
  },
  london: {
    get name() { return tr('map.europe.londonUk'); },
    icon: '🎡',
    hex: 0x2b9e4b,
    css: '#2b9e4b',
    facadeKey: 'ai',
  },
  paris: {
    get name() { return tr('map.europe.parisFrance'); },
    icon: '🗼',
    hex: 0x2745a8,
    css: '#2745a8',
    facadeKey: 'fintech',
  },
  railroad: {
    get name() { return tr('map.europe.europeanHubs'); },
    icon: '🚄',
    hex: 0x333333,
    css: '#333333',
    facadeKey: 'railroad',
  },
  utility: {
    get name() { return tr('map.europe.europeanUtilities'); },
    icon: '⚡',
    hex: 0x7a7a7a,
    css: '#7a7a7a',
    facadeKey: 'utility',
  },
};

export const EUROPE_TILES = [
  // 0..9
  { type: 'go',       ...bi('common.startGo') },
  { type: 'property', ...bi('map.europe.charlesBridge'),        color: 'prague',    price: P(60),  houseCost: P(50),  rents: R([2, 10, 30, 90, 160, 250]), landmarkKind: 'bridge' },
  { type: 'lottery',  ...bi('map.europe.euromillions') },
  { type: 'property', ...bi('map.europe.pragueCastle'),             color: 'prague',    price: P(60),  houseCost: P(50),  rents: R([4, 20, 60, 180, 320, 450]) },
  { type: 'tax',      ...bi('map.europe.euCustomsTax'),         amount: P(200), ...taxDesc(P(200)) },
  { type: 'railroad', ...bi('map.europe.eurostarTerminal'),  price: P(200) },
  { type: 'property', ...bi('map.europe.viennaStateOpera'), color: 'vienna',    price: P(100), houseCost: P(50),  rents: R([6, 30, 90, 270, 400, 550]) },
  { type: 'chance',   ...bi('common.chance') },
  { type: 'property', ...bi('map.europe.schNbrunnPalace'),  color: 'vienna',    price: P(100), houseCost: P(50),  rents: R([6, 30, 90, 270, 400, 550]) },
  { type: 'property', ...bi('map.europe.hallstattAlps'),       color: 'vienna',    price: P(120), houseCost: P(50),  rents: R([8, 40, 100, 300, 450, 600]), landmarkKind: 'mountain' },

  // 10..19
  { type: 'jail',     ...bi('map.europe.schengenBorder') },
  { type: 'property', ...bi('map.europe.amsterdamCanals'),     color: 'amsterdam', price: P(140), houseCost: P(100), rents: R([10, 50, 150, 450, 625, 750]), landmarkKind: 'bay' },
  { type: 'utility',  ...bi('map.europe.euGreenGrid'),         price: P(150) },
  { type: 'property', ...bi('map.europe.vanGoghMuseum'),       color: 'amsterdam', price: P(140), houseCost: P(100), rents: R([10, 50, 150, 450, 625, 750]) },
  { type: 'property', ...bi('map.europe.damSquare'),             color: 'amsterdam', price: P(160), houseCost: P(100), rents: R([12, 60, 180, 500, 700, 900]) },
  { type: 'railroad', ...bi('map.europe.portOfRotterdam'),        price: P(200) },
  { type: 'property', ...bi('map.europe.laRambla'),              color: 'barcelona', price: P(180), houseCost: P(100), rents: R([14, 70, 200, 550, 750, 950]) },
  { type: 'hospital', ...bi('map.europe.redCrossHospital') },
  { type: 'property', ...bi('map.europe.parkGEll'),         color: 'barcelona', price: P(180), houseCost: P(100), rents: R([14, 70, 200, 550, 750, 950]) },
  { type: 'property', ...bi('map.europe.sagradaFamLia'), color: 'barcelona', price: P(200), houseCost: P(100), rents: R([16, 80, 220, 600, 800, 1000]), landmarkKind: 'spire' },

  // 20..29
  { type: 'parking',  ...bi('map.europe.rivieraLounge') },
  { type: 'property', ...bi('map.europe.treviFountain'),      color: 'rome',      price: P(220), houseCost: P(150), rents: R([18, 90, 250, 700, 875, 1050]) },
  { type: 'chance',   ...bi('common.chance') },
  { type: 'property', ...bi('map.europe.theColosseum'),      color: 'rome',      price: P(220), houseCost: P(150), rents: R([18, 90, 250, 700, 875, 1050]) },
  { type: 'property', ...bi('map.europe.stMarkSSquare'),  color: 'rome',      price: P(240), houseCost: P(150), rents: R([20, 100, 300, 750, 925, 1100]), landmarkKind: 'bay' },
  { type: 'railroad', ...bi('map.europe.londonHeathrow'),        price: P(200) },
  { type: 'property', ...bi('map.europe.lakeZurich'),                   color: 'zurich',    price: P(260), houseCost: P(150), rents: R([22, 110, 330, 800, 975, 1150]) },
  { type: 'property', ...bi('map.europe.bahnhofstrasse'),    color: 'zurich',    price: P(260), houseCost: P(150), rents: R([22, 110, 330, 800, 975, 1150]) },
  { type: 'utility',  ...bi('map.europe.galileoSatcom'),          price: P(150) },
  { type: 'property', ...bi('map.europe.matterhornPeak'),         color: 'zurich',    price: P(280), houseCost: P(150), rents: R([24, 120, 360, 850, 1025, 1200]), landmarkKind: 'mountain' },

  // 30..39
  { type: 'gotojail', ...bi('map.europe.visaInspection') },
  { type: 'property', ...bi('map.europe.towerBridge'),            color: 'london',    price: P(300), houseCost: P(200), rents: R([26, 130, 390, 900, 1100, 1275]), landmarkKind: 'bridge' },
  { type: 'property', ...bi('map.europe.buckinghamPalace'),  color: 'london',    price: P(300), houseCost: P(200), rents: R([26, 130, 390, 900, 1100, 1275]) },
  { type: 'chest',    ...bi('map.europe.grandChest') },
  { type: 'property', ...bi('map.europe.bigBenWestminster'), color: 'london', price: P(320), houseCost: P(200), rents: R([28, 150, 450, 1000, 1200, 1400]), landmarkKind: 'spire' },
  { type: 'railroad', ...bi('map.europe.parisCdgAirport'), price: P(200) },
  { type: 'chance',   ...bi('common.chance') },
  { type: 'property', ...bi('map.europe.champsLysEs'),    color: 'paris',     price: P(350), houseCost: P(200), rents: R([35, 175, 500, 1100, 1300, 1500]) },
  { type: 'tax',      ...bi('map.europe.wealthTax'),           amount: P(100), ...taxDesc(P(100)) },
  { type: 'property', ...bi('map.europe.eiffelTower'),          color: 'paris',     price: P(400), houseCost: P(200), rents: R([50, 200, 600, 1400, 1700, 2000]), landmarkKind: 'spire' },
];

export const EUROPE_CHANCE_CARDS = [
  makeCard(() => tr('map.europe.orientExpressDepartsAdvanceTo', { money: formatMoney(P(200)) }), { kind: 'moveTo', to: 0, collectGo: true }),
  makeCard(() => tr('map.europe.europeanHeritageGrantAwardedReceive', { money: formatMoney(P(100)) }), { kind: 'money', amount: P(100) }),
  makeCard(() => tr('map.europe.yourViennaConcertSoldOut', { money: formatMoney(P(25)) }), { kind: 'moneyEach', amount: P(25) }),
  makeCard(() => tr('map.europe.eurailVipPassReceivedLoaded'), { kind: 'item', item: 'remote', n: 1 }),
  makeCard(() => tr('map.europe.schengenTravelShieldReceivedRent'), { kind: 'item', item: 'rentFree', n: 1 }),
  makeCard(() => tr('map.europe.cruisingTheAutobahnReceivedTurbo'), { kind: 'item', item: 'boost', n: 1 }),
  makeCard(() => tr('map.europe.eurozoneStabilityFundReceivedWealth'), { kind: 'item', item: 'equalize', n: 1 }),
  makeCard(() => tr('map.europe.crossBorderTakeoverReceivedHeist'), { kind: 'item', item: 'rob', n: 1 }),
  makeCard(() => tr('map.europe.sendARivalOnAn'), { kind: 'item', item: 'hibernate', n: 1 }),
  makeCard(() => tr('map.europe.parisFashionWeekShinesA'), { kind: 'industry', mode: 'boom' }),
  makeCard(() => tr('map.europe.travelToTheNearestEuropean'), { kind: 'nearest', target: 'railroad' }),
  makeCard(() => tr('map.europe.visitBigBenInLondon', { money: formatMoney(P(200)) }), { kind: 'moveTo', to: 34, collectGo: true }),
  makeCard(() => tr('map.europe.euDiplomaticPassportReceivedGet'), { kind: 'jailCard' }),
  makeCard(() => tr('map.europe.mediterraneanTailwindAdvance3Steps'), { kind: 'moveSteps', steps: 3 }),
  makeCard(() => tr('map.europe.hostedTheEuropeanCupFinal', { money: formatMoney(P(50)) }), { kind: 'moneyEach', amount: P(50) }),
  makeCard(() => tr('map.europe.ecbMarketBriefingReceivedMarket'), { kind: 'item', item: 'intel', n: 1 }),
  makeCard(() => tr('map.europe.europeanRallyARandomCity'), { kind: 'news', mode: 'up' }),
  makeCard(() => tr('map.europe.historicUrbanRenewalPermitsReceived'), { kind: 'item', item: 'permit', n: 2 }),
  makeCard(() => tr('map.europe.multinationalCharterReceivedCompanyCharter'), { kind: 'item', item: 'charter', n: 1 }),
];

export const EUROPE_CHEST_CARDS = [
  makeCard(() => tr('map.europe.historicMonumentPreservationLevyPay', { money: formatMoney(P(100)) }), { kind: 'money', amount: -P(100) }),
  makeCard(() => tr('map.europe.harshEuropeanWinterARandom'), { kind: 'industry', mode: 'bust' }),
  makeCard(() => tr('map.europe.airlineStrikeDisruptionPay', { money: formatMoney(P(80)) }), { kind: 'money', amount: -P(80) }),
  makeCard(() => tr('map.europe.visaCheckRequiredGoDirectly'), { kind: 'jail' }),
  makeCard(() => tr('map.europe.chateauEstateUpkeepPayPer', { money: formatMoney(P(30)), money2: formatMoney(P(120)) }), { kind: 'repair', house: P(30), hotel: P(120) }),
  makeCard(() => tr('map.europe.heritageBoardRejectsRivalTower'), { kind: 'item', item: 'demolish', n: 1 }),
  makeCard(() => tr('map.europe.tradeExchangePactReceivedLand'), { kind: 'item', item: 'swap', n: 1 }),
  makeCard(() => tr('map.europe.hostedABordeauxWineGala', { money: formatMoney(P(15)) }), { kind: 'moneyEach', amount: -P(15) }),
  makeCard(() => tr('map.europe.travelClinicVisitPay', { money: formatMoney(P(50)) }), { kind: 'money', amount: -P(50) }),
  makeCard(() => tr('map.europe.lostInRomeSCobbled'), { kind: 'moveSteps', steps: -3 }),
  makeCard(() => tr('map.europe.parisAirportVatRefundReceive', { money: formatMoney(P(30)) }), { kind: 'money', amount: P(30) }),
  makeCard(() => tr('map.europe.luckyStreakInMonteCarlo'), { kind: 'item', item: 'remote', n: 1 }),
  makeCard(() => tr('map.europe.cityOfLondonInsiderNote'), { kind: 'item', item: 'intel', n: 1 }),
  makeCard(() => tr('map.europe.rateHikeJittersARandom'), { kind: 'news', mode: 'down' }),
  makeCard(() => tr('map.europe.heritageRenovationPermitReceivedBuild'), { kind: 'item', item: 'permit', n: 1 }),
  makeCard(() => tr('map.europe.euInnovationCharterReceivedCompany'), { kind: 'item', item: 'charter', n: 1 }),
];

export const EUROPE_MAP = {
  id: 'europe',
  flag: '🇪🇺',
  currency: { symbol: '€', position: 'prefix', space: false, nameKey: 'map.europe.currencyName' },
  ...bi('map.europe.grandEurope'),
  ...biDesc('map.europe.grandTourOfEuropeS'),
  theme: {
    skyHex: 0x101c30,
    fogHex: 0x101c30,
    boardTint: 0x182844,
    accentHex: 0xe6c068,
    get centerTitle() {
      return tr('map.europe.grandEurope2');
    },
    get centerSubtitle() {
      return tr('common.mONOP');
    },
  },
  groups: EUROPE_GROUPS,
  tiles: EUROPE_TILES,
  decks: {
    chance: EUROPE_CHANCE_CARDS,
    chest: EUROPE_CHEST_CARDS,
  },
};

export default EUROPE_MAP;
