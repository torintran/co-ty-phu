// Opportunity (Chance) / Risk (Chest) Cards — bilingual VI / EN via getters
import { ttc, formatMoney } from './currency.js';
import { tr } from '../i18n/index.js';

const M = (n) => ttc(n);
const card = (textFn, action) => ({
  get text() { return textFn(); },
  action,
});

export const CHANCE_CARDS = [
  card(() => tr('data.cards.fundingSecuredAdvanceToStart', { money: formatMoney(M(200)) }), { kind: 'moveTo', to: 0, collectGo: true }),
  card(() => tr('data.cards.digitalTransformationSucceededReceiveGrant', { money: formatMoney(M(100)) }), { kind: 'money', amount: M(100) }),
  card(() => tr('data.cards.yourShortVideoWentViral', { money: formatMoney(M(20)) }), { kind: 'moneyEach', amount: M(20) }),
  card(() => tr('data.cards.receivedLoadedDice1'), { kind: 'item', item: 'remote', n: 1 }),
  card(() => tr('data.cards.receivedRentShield1'), { kind: 'item', item: 'rentFree', n: 1 }),
  card(() => tr('data.cards.receivedTurboBoost1'), { kind: 'item', item: 'boost', n: 1 }),
  card(() => tr('data.cards.receivedWealthEqualizer1'), { kind: 'item', item: 'equalize', n: 1 }),
  card(() => tr('data.cards.receivedHeistCard1'), { kind: 'item', item: 'rob', n: 1 }),
  card(() => tr('data.cards.receivedHibernate1'), { kind: 'item', item: 'hibernate', n: 1 }),
  card(() => tr('data.cards.trillionDollarBoomARandom'), { kind: 'industry', mode: 'boom' }),
  card(() => tr('data.cards.travelToTheNearestTransport'), { kind: 'nearest', target: 'railroad' }),
  card(() => tr('data.cards.advanceToComputeCenterFor', { money: formatMoney(M(200)) }), { kind: 'moveTo', to: 34, collectGo: true }),
  card(() => tr('data.cards.hiredTopComplianceCounselReceived'), { kind: 'jailCard' }),
  card(() => tr('data.cards.seizeTheMomentumAdvance3'), { kind: 'moveSteps', steps: 3 }),
  card(() => tr('data.cards.electedIndustryAssociationChairCollect', { money: formatMoney(M(50)) }), { kind: 'moneyEach', amount: M(50) }),
  card(() => tr('data.cards.internalRoadshowDeckLeakedReceived'), { kind: 'item', item: 'intel', n: 1 }),
  card(() => tr('data.cards.institutionalFundsPileInA'), { kind: 'news', mode: 'up' }),
  card(() => tr('data.cards.cityFastTracksPermitsReceived'), { kind: 'item', item: 'permit', n: 2 }),
  card(() => tr('data.cards.fastTrackBusinessRegistrationReceived'), { kind: 'item', item: 'charter', n: 1 }),
  card(() => tr('data.cards.supplyChainTenderWonReceived'), { kind: 'item', item: 'permit', n: 1 }),
  card(() => tr('data.cards.startupPitchClearedReceivedCompany'), { kind: 'item', item: 'charter', n: 1 }),
];

export const CHEST_CARDS = [
  card(() => tr('data.cards.cyberattackPayForDataRecovery', { money: formatMoney(M(100)) }), { kind: 'money', amount: -M(100) }),
  card(() => tr('data.cards.industryWinterHitsARandom'), { kind: 'industry', mode: 'bust' }),
  card(() => tr('data.cards.flashCrashYourPortfolioLoses', { money: formatMoney(M(80)) }), { kind: 'money', amount: -M(80) }),
  card(() => tr('data.cards.regulatoryViolationGoDirectlyTo'), { kind: 'jail' }),
  card(() => tr('data.cards.dataCenterOverhaulPayPer', { money: formatMoney(M(30)), money2: formatMoney(M(120)) }), { kind: 'repair', house: M(30), hotel: M(120) }),
  card(() => tr('data.cards.uncoveredRivalWeaknessReceivedDemolish'), { kind: 'item', item: 'demolish', n: 1 }),
  card(() => tr('data.cards.silverLiningReceivedLandSwap'), { kind: 'item', item: 'swap', n: 1 }),
  card(() => tr('data.cards.productRecallCompensateEveryPlayer', { money: formatMoney(M(15)) }), { kind: 'moneyEach', amount: -M(15) }),
  card(() => tr('data.cards.burnoutCheckupPayMedicalBill', { money: formatMoney(M(50)) }), { kind: 'money', amount: -M(50) }),
  card(() => tr('data.cards.overexpansionBackfiresLose', { money: formatMoney(M(60)) }), { kind: 'money', amount: -M(60) }),
  card(() => tr('data.cards.supplyChainDisruptedMoveBack'), { kind: 'moveSteps', steps: -3 }),
  card(() => tr('data.cards.serverOutageFor1Hour', { money: formatMoney(M(40)) }), { kind: 'money', amount: -M(40) }),
  card(() => tr('data.cards.silverLiningReceivedLoadedDice'), { kind: 'item', item: 'remote', n: 1 }),
  card(() => tr('data.cards.yearEndAuditPassedReceive', { money: formatMoney(M(30)) }), { kind: 'money', amount: M(30) }),
  card(() => tr('data.cards.wonIndustryExcellenceAwardReceive', { money: formatMoney(M(10)) }), { kind: 'money', amount: M(10) }),
  card(() => tr('data.cards.regulatoryMemoLeakedReceivedMarket'), { kind: 'item', item: 'intel', n: 1 }),
  card(() => tr('data.cards.shortSellersAttackARandom'), { kind: 'news', mode: 'down' }),
  card(() => tr('data.cards.constructionExpeditedReceivedBuildPermit'), { kind: 'item', item: 'permit', n: 1 }),
  card(() => tr('data.cards.graduatedStartupAcceleratorReceivedCompany'), { kind: 'item', item: 'charter', n: 1 }),
  card(() => tr('data.cards.techParkIncentivePackReceived'), { kind: 'item', item: 'permit', n: 2 }),
  card(() => tr('data.cards.industryPolicyTailwindReceivedCompany'), { kind: 'item', item: 'charter', n: 1 }),
];
