// Board data: 40-tile modern business layout (bilingual VI / EN via getters)
import { ttc, formatMoney, CURRENCY_SYMBOL, CURRENCY_NAME, MONEY_SCALE, getCurrencyName } from './currency.js';
import { tr } from '../i18n/index.js';
export { ttc, formatMoney, CURRENCY_SYMBOL, CURRENCY_NAME, MONEY_SCALE, getCurrencyName };

import { bi, liveText } from '../i18n/live.js';

export const INDUSTRIES = {
  agriculture:   { get name() { return tr('data.tiles.agriFood'); },       icon: '🌾', hex: 0x9c6b30, css: '#9c6b30' },
  ecommerce:     { get name() { return tr('data.tiles.eCommerceLogistics'); },    icon: '📦', hex: 0x4db6e8, css: '#4db6e8' },
  culture:       { get name() { return tr('data.tiles.mediaEntertainment'); },   icon: '🎬', hex: 0xd94f8e, css: '#d94f8e' },
  energy:        { get name() { return tr('data.tiles.cleanEnergy'); },                icon: '⚡', hex: 0xf08a24, css: '#f08a24' },
  biotech:       { get name() { return tr('data.tiles.biotechPharma'); },        icon: '🧬', hex: 0xd42c2c, css: '#d42c2c' },
  semiconductor: { get name() { return tr('data.tiles.semiconductors'); },           icon: '💾', hex: 0xe8d21f, css: '#e8d21f' },
  ai:            { get name() { return tr('data.tiles.artificialIntelligence'); },   icon: '🤖', hex: 0x2b9e4b, css: '#2b9e4b' },
  fintech:       { get name() { return tr('data.tiles.fintech'); },                icon: '💹', hex: 0x2745a8, css: '#2745a8' },
  railroad:      { get name() { return tr('common.transportHub'); },           icon: '🚄', hex: 0x333333, css: '#333333' },
  utility:       { get name() { return tr('data.tiles.infrastructure'); },           icon: '🔌', hex: 0x7a7a7a, css: '#7a7a7a' },
};

export const INDUSTRY_STATES = [
  { get name() { return tr('data.tiles.slump'); },   mult: 0.6,  icon: '📉' },
  { get name() { return tr('data.tiles.steady'); },    mult: 1.0,  icon: '➖' },
  { get name() { return tr('data.tiles.rising'); }, mult: 1.35, icon: '📈' },
  { get name() { return tr('data.tiles.booming'); },   mult: 1.8,  icon: '🔥' },
];

export const ITEMS = {
  remote: {
    get name() { return tr('data.tiles.loadedDice'); },
    icon: '🎯',
    get desc() { return tr('data.tiles.chooseExactDiceRollOutcome'); },
    rollFlow: true,
  },
  boost: {
    get name() { return tr('data.tiles.turboBoost'); },
    icon: '🚀',
    get desc() { return tr('data.tiles.move3ExtraStepsOn'); },
    rollFlow: true,
  },
  rentFree: {
    get name() { return tr('data.tiles.rentShield'); },
    icon: '🛡️',
    get desc() { return tr('data.tiles.waiveRentOnceWhenLanding'); },
    passive: true,
  },
  permit: {
    get name() { return tr('data.tiles.buildPermit'); },
    icon: '🏗️',
    get desc() { return tr('data.tiles.consumedWhenBuildingUpgradingA'); },
    passive: true,
  },
  charter: {
    get name() { return tr('data.tiles.companyCharter'); },
    icon: '📜',
    get desc() { return tr('data.tiles.consumedWhenFoundingOrUpgrading'); },
    passive: true,
  },
  demolish: {
    get name() { return tr('data.tiles.demolish'); },
    icon: '💥',
    get desc() { return tr('data.tiles.demolish1BuildingLevelOn'); },
  },
  equalize: {
    get name() { return tr('data.tiles.wealthEqualizer'); },
    icon: '💳',
    get desc() { return tr('data.tiles.setAllSurvivingPlayersCash'); },
  },
  rob: {
    get name() { return tr('data.tiles.heistCard'); },
    icon: '🥷',
    get desc() { return tr('data.tiles.steal20CashFromA', { money: formatMoney(ttc(300)) }); },
  },
  swap: {
    get name() { return tr('data.tiles.landSwap'); },
    icon: '🔀',
    get desc() { return tr('data.tiles.swapOneOfYourUnbuilt'); },
  },
  hibernate: {
    get name() { return tr('data.tiles.hibernate'); },
    icon: '😴',
    get desc() { return tr('data.tiles.forceATargetRivalTo'); },
  },
  intel: {
    get name() { return tr('data.tiles.marketIntel'); },
    icon: '📰',
    get desc() { return tr('data.tiles.publishBullishBearishNewsTo'); },
  },
  bail: {
    get name() { return tr('data.tiles.bailOrder'); },
    icon: '🔓',
    get desc() { return tr('data.tiles.immediatelyLeaveRegulatoryCustodyFor'); },
  },
  subsidy: {
    get name() { return tr('data.tiles.stateSubsidy'); },
    icon: '🎁',
    get desc() { return tr('data.tiles.receiveCashImmediately', { money: formatMoney(ttc(200)) }); },
  },
  debtCut: {
    get name() { return tr('data.tiles.debtRelief'); },
    icon: '✂️',
    get desc() { return tr('data.tiles.reduceBankDebtUpTo', { money: formatMoney(ttc(400)) }); },
  },
  audit: {
    get name() { return tr('data.tiles.taxAudit'); },
    icon: '🧾',
    get desc() { return tr('data.tiles.forceARivalToPay', { money: formatMoney(ttc(150)) }); },
  },
  poach: {
    get name() { return tr('data.tiles.poachCard'); },
    icon: '🧲',
    get desc() { return tr('data.tiles.steal1RandomItemCard'); },
  },
  hedge: {
    get name() { return tr('data.tiles.rentHedge'); },
    icon: '☂️',
    get desc() { return tr('data.tiles.payOnly50OnYour'); },
  },
  rush: {
    get name() { return tr('data.tiles.fastTrackBuild'); },
    icon: '⚡',
    get desc() { return tr('data.tiles.nextBuildCostsNoBuild'); },
  },
  warp: {
    get name() { return tr('data.tiles.teleport'); },
    icon: '🌀',
    get desc() { return tr('data.tiles.teleportImmediatelyToAnyProperty'); },
  },
  doubleGo: {
    get name() { return tr('data.tiles.doubleFunding'); },
    icon: '🏦',
    get desc() { return tr('data.tiles.nextTimeYouPassStart'); },
  },
  freeze: {
    get name() { return tr('data.tiles.buildFreeze'); },
    icon: '🛑',
    get desc() { return tr('data.tiles.preventATargetRivalFrom'); },
  },
  equalizeDebt: {
    get name() { return tr('data.tiles.debtEqualizer'); },
    icon: '💸',
    get desc() { return tr('data.tiles.setAllSurvivingPlayersBank'); },
  },
  reverse: {
    get name() { return tr('data.tiles.reverseGear'); },
    icon: '🔄',
    get desc() { return tr('data.tiles.moveBackwardsOnYourNext'); },
  },
};

export const PLAYABLE_ITEMS = [
  'demolish', 'equalize', 'rob', 'swap', 'hibernate', 'intel',
  'bail', 'subsidy', 'debtCut', 'audit', 'poach', 'hedge', 'rush', 'warp', 'doubleGo', 'freeze',
  'equalizeDebt', 'reverse',
];
export const PASSIVE_ITEMS = ['rentFree', 'permit', 'charter'];

const P = (n) => ttc(n);
const R = (arr) => arr.map(ttc);

export const ITEM_DRAW_WEIGHTS = {
  permit: 22,
  charter: 16,
  remote: 10,
  boost: 10,
  rentFree: 9,
  subsidy: 9,
  hedge: 8,
  rush: 8,
  bail: 7,
  debtCut: 7,
  demolish: 7,
  rob: 6,
  intel: 7,
  audit: 6,
  poach: 6,
  warp: 5,
  doubleGo: 6,
  freeze: 5,
  swap: 5,
  hibernate: 5,
  equalize: 4,
  equalizeDebt: 4,
  reverse: 6,
};
export const ITEM_STACK_CAP = 1;
export const HAND_CAP = 5;
export const ITEM_MARKET_BASE = {
  remote: P(8), boost: P(8), rentFree: P(10), permit: P(4), charter: P(5),
  demolish: P(15), equalize: P(25), rob: P(15), swap: P(18), hibernate: P(18),
  intel: P(12), bail: P(12), subsidy: P(10), debtCut: P(12), audit: P(15),
  poach: P(18), hedge: P(10), rush: P(10), warp: P(18), doubleGo: P(15),
  freeze: P(18), equalizeDebt: P(25), reverse: P(18),
};
export const FREE_DRAWS_PER_TURN = 1;
export const PAID_DRAW_COST = P(40);
export const PAID_DRAWS_PER_TURN = 3;
export const BUY_LAND_DRAW_CHANCE = 0.4;
export const GO_DRAW_N = 1;
export const PARKING_DRAW_N = 2;
export const LOTTERY_COST = P(10);
export const LOTTERY_JACKPOT = P(50);
export const LOTTERY_WIN_CHANCE = 0.4;
export const HOSPITAL_FEE = P(30);
export const DICE_COST = P(5);
export const STAMINA_MAX = 100;
export const STAMINA_REGEN = 30;
export const STAMINA_DICE = 20;
export const STAMINA_BUY_LAND = 15;
export const STAMINA_BUILD = 15;

export const TILES = [
  { type: 'go',       ...bi('data.tiles.startGo') },
  { type: 'property', ...bi('data.tiles.smartFarm'),      color: 'agriculture',   price: P(60),  houseCost: P(50),  rents: R([2, 10, 30, 90, 160, 250]) },
  { type: 'lottery',  ...bi('data.tiles.lotteryBooth') },
  { type: 'property', ...bi('data.tiles.centralKitchen'),        color: 'agriculture',   price: P(60),  houseCost: P(50),  rents: R([4, 20, 60, 180, 320, 450]) },
  { type: 'tax',      ...bi('data.tiles.corporateTax'),      amount: P(200), get desc() { return tr('common.pay', { money: formatMoney(P(200)) }); } },
  { type: 'railroad', ...bi('data.tiles.highSpeedRail'),           price: P(200) },
  { type: 'property', ...bi('data.tiles.expressHub'),           color: 'ecommerce',     price: P(100), houseCost: P(50),  rents: R([6, 30, 90, 270, 400, 550]) },
  { type: 'chance',   ...bi('data.tiles.opportunity') },
  { type: 'property', ...bi('data.tiles.cloudWarehouse'),          color: 'ecommerce',     price: P(100), houseCost: P(50),  rents: R([6, 30, 90, 270, 400, 550]) },
  { type: 'property', ...bi('data.tiles.globalMall'),      color: 'ecommerce',     price: P(120), houseCost: P(50),  rents: R([8, 40, 100, 300, 450, 600]) },
  { type: 'jail',     ...bi('data.tiles.regulator') },
  { type: 'property', ...bi('data.tiles.liveStreamHub'),  color: 'culture',       price: P(140), houseCost: P(100), rents: R([10, 50, 150, 450, 625, 750]) },
  { type: 'utility',  ...bi('data.tiles.cloudComputing'),    price: P(150) },
  { type: 'property', ...bi('data.tiles.esportsArena'),   color: 'culture',       price: P(140), houseCost: P(100), rents: R([10, 50, 150, 450, 625, 750]) },
  { type: 'property', ...bi('data.tiles.digitalStudio'),        color: 'culture',       price: P(160), houseCost: P(100), rents: R([12, 60, 180, 500, 700, 900]) },
  { type: 'railroad', ...bi('data.tiles.intlAirport'),         price: P(200) },
  { type: 'property', ...bi('data.tiles.solarPlant'),    color: 'energy',        price: P(180), houseCost: P(100), rents: R([14, 70, 200, 550, 750, 950]) },
  { type: 'hospital', ...bi('data.tiles.generalHospital') },
  { type: 'property', ...bi('data.tiles.evChargingGrid'),  color: 'energy',        price: P(180), houseCost: P(100), rents: R([14, 70, 200, 550, 750, 950]) },
  { type: 'property', ...bi('data.tiles.batteryGigafactory'),      color: 'energy',        price: P(200), houseCost: P(100), rents: R([16, 80, 220, 600, 800, 1000]) },
  { type: 'parking',  ...bi('data.tiles.resortLounge') },
  { type: 'property', ...bi('data.tiles.biopharmaLab'),      color: 'biotech',       price: P(220), houseCost: P(150), rents: R([18, 90, 250, 700, 875, 1050]) },
  { type: 'chance',   ...bi('data.tiles.opportunity') },
  { type: 'property', ...bi('data.tiles.geneLab'),        color: 'biotech',       price: P(220), houseCost: P(150), rents: R([18, 90, 250, 700, 875, 1050]) },
  { type: 'property', ...bi('data.tiles.medtechGroup'),          color: 'biotech',       price: P(240), houseCost: P(150), rents: R([20, 100, 300, 750, 925, 1100]) },
  { type: 'railroad', ...bi('data.tiles.shippingPort'),      price: P(200) },
  { type: 'property', ...bi('data.tiles.chipDesignLab'),   color: 'semiconductor', price: P(260), houseCost: P(150), rents: R([22, 110, 330, 800, 975, 1150]) },
  { type: 'property', ...bi('data.tiles.waferFab'),              color: 'semiconductor', price: P(260), houseCost: P(150), rents: R([22, 110, 330, 800, 975, 1150]) },
  { type: 'utility',  ...bi('data.tiles.smartGrid'),      price: P(150) },
  { type: 'property', ...bi('data.tiles.lithographyHub'), color: 'semiconductor', price: P(280), houseCost: P(150), rents: R([24, 120, 360, 850, 1025, 1200]) },
  { type: 'gotojail', ...bi('data.tiles.regulatoryAudit') },
  { type: 'property', ...bi('data.tiles.llmResearchLab'),    color: 'ai',            price: P(300), houseCost: P(200), rents: R([26, 130, 390, 900, 1100, 1275]) },
  { type: 'property', ...bi('data.tiles.aiAgentPlatform'),  color: 'ai',            price: P(300), houseCost: P(200), rents: R([26, 130, 390, 900, 1100, 1275]) },
  { type: 'chest',    ...bi('data.tiles.marketRisk') },
  { type: 'property', ...bi('data.tiles.computeCenter'), color: 'ai',         price: P(320), houseCost: P(200), rents: R([28, 150, 450, 1000, 1200, 1400]) },
  { type: 'railroad', ...bi('data.tiles.spaceport'),           price: P(200) },
  { type: 'chance',   ...bi('data.tiles.opportunity') },
  { type: 'property', ...bi('data.tiles.quantFund'),     color: 'fintech',       price: P(350), houseCost: P(200), rents: R([35, 175, 500, 1100, 1300, 1500]) },
  { type: 'tax',      ...bi('data.tiles.antitrustFine'),  amount: P(100), get desc() { return tr('common.pay', { money: formatMoney(P(100)) }); } },
  { type: 'property', ...bi('data.tiles.digitalBank'),            color: 'fintech',       price: P(400), houseCost: P(200), rents: R([50, 200, 600, 1400, 1700, 2000]) },
];
TILES.forEach(liveText);

export const GO_SALARY = P(200);
export const JAIL_INDEX = 10;
export const JAIL_FINE = P(50);
export const START_MONEY = P(1500);
export const MAX_HOUSES = 5;
export const RAILROAD_RENTS = R([25, 50, 100, 200]);

export const BANK_BASE_CREDIT = P(600);
export const LOAN_INTEREST = 0.06;

export const COMPANY_FOUND_COST = P(300);
export const COMPANY_MAX_LEVEL = 5;
export const companyUpgradeCost = (level) => P(250) * level;
export const companyBaseRevenue = (level) => P(6) + P(13) * level;

export const STOCK_INDUSTRIES = Object.keys(INDUSTRIES).filter(k => k !== 'railroad' && k !== 'utility');
export const STOCK_UNIT_BASE = P(50);
export const STOCK_PRICE_SHARE = 0.03;
export const STOCK_SPREAD = 0.90;
export const HEAT_PER_BUY = 0.06;
export const SHARE_RENT_PER = 0.035;
export const RENT_BOOST_CAP = 1.75;
export const DIVIDEND_PER_SHARE = P(3);
export const MAX_SHARES_PER_IND = 20;
export const MAX_MARKET_SHARES = 48;
export const MAX_SHORT_PER_IND = 10;
export const SHORT_MARGIN_RATIO = 0.35;

export const LIVING_RENT_FREE_SEC = 8;
export const LIVING_RENT_PER_SEC = P(3);
export const LIVING_RENT_MAX = P(120);
export const LIVING_ZONES = [
  { id: 'suburb', get name() { return tr('data.tiles.suburbanZone'); }, dice: [1, 2], mult: 0.85, icon: '🏡' },
  { id: 'urban',  get name() { return tr('data.tiles.urbanZone'); },     dice: [3, 4], mult: 1.00, icon: '🏢' },
  { id: 'core',   get name() { return tr('data.tiles.downtownCore'); }, dice: [5, 6], mult: 1.25, icon: '🌆' },
];
export function livingZoneFromDie(d1) {
  const d = Math.max(1, Math.min(6, d1 | 0));
  return LIVING_ZONES.find(z => z.dice.includes(d)) || LIVING_ZONES[0];
}

export function calcLivingRentAmount(seconds, zone = null) {
  const sec = Math.max(0, Number(seconds) || 0);
  const over = Math.max(0, sec - LIVING_RENT_FREE_SEC);
  const billable = Math.ceil(over - 1e-9);
  if (billable <= 0) return 0;
  const raw = billable * LIVING_RENT_PER_SEC;
  const mult = zone?.mult != null ? zone.mult : 1;
  const scaled = Math.round(raw * mult);
  return Math.min(LIVING_RENT_MAX, Math.max(0, scaled));
}

export const OP_TIME_FREE_SEC = LIVING_RENT_FREE_SEC;
export const OP_TIME_RATE = LIVING_RENT_PER_SEC;
export const OP_TIME_MAX = LIVING_RENT_MAX;

export const COMPANY_TOTAL_SHARES = 100;
export const COMPANY_IPO_MIN_LEVEL = 2;
export const COMPANY_IPO_FLOAT = 30;
export const COMPANY_MAX_SELL_PCT = 0.45;
export const SHARE_PLEDGE_LOAN = P(8);

export const NEWS_MIN = 0.65;
export const NEWS_MAX = 1.45;
export const NEWS_STEP = 0.12;
