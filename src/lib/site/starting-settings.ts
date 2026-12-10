/**
 * The settings a fresh database starts with, and the defaults for any group with no stored value:
 * read from src/theme/store.ts and the stand-in promises of src/content/facts.ts, so a store reskinned
 * in those files before its first deployment starts with its own values. After that, the office
 * owns them (README "Reskin").
 *
 * Pure: no files are read, so the content builders (src/content) can use it in any bundle. The
 * appearance's colours are read from tokens.css by the loader (src/server/site/starting-content.ts);
 * here they are empty, which means "as tokens.css".
 */

import { standIn, STAND_IN_AMOUNTS } from '@/content/facts'
import { STARTING_HOUSE_FACE } from '@/theme/faces'
import { store } from '@/theme/store'
import type { SiteSettings } from './settings'

const p = store.policies
const cs = store.clientServices

export const startingSettings: SiteSettings = {
  store: {
    name: store.name,
    wordmark: store.wordmark,
    description: store.description,
    titleLine: store.titleLine,
    oneSide: {
      description: { ...store.oneSide.description },
      titleLine: { ...store.oneSide.titleLine },
    },
    season: store.season,
    officeName: store.office.name,
  },
  contact: {
    legalName: store.legalName,
    registeredOffice: store.registeredOffice,
    gstin: store.gstin,
    upiPayee: store.upiPayee,
    clientServices: { phone: cs.phone, email: cs.email, hours: cs.hours },
    grievanceOfficer: { ...store.grievanceOfficer },
    atelier: { ...store.atelier },
  },
  policies: {
    returnDays: p.returnDays,
    alterationDays: p.alterationDays,
    expressFee: p.expressFee,
    expressCutoffHour: p.expressCutoffHour,
    upiMaxPerTransaction: p.upiMaxPerTransaction,
    codMaxOrder: p.codMaxOrder,
    giftCardFrom: p.giftCardFrom,
    emiMinOrder: p.emiMinOrder,
    emiNoCostMonths: [...p.emiNoCostMonths],
    emiInterestMonths: [...p.emiInterestMonths],
    emiAnnualInterestRate: p.emiAnnualInterestRate,
    promises: {
      noCostEmiBanks: standIn.noCostEmiBanks,
      returnCheckDays: standIn.returnCheckDays,
      refundWindow: standIn.refundWindow,
      fastRefundWindow: standIn.fastRefundWindow,
      whatsappReply: standIn.whatsappReply,
      giftNoteCharacters: standIn.giftNoteCharacters,
      pickupHours: standIn.pickupHours,
      emailReply: standIn.emailReply,
      selfShipCap: STAND_IN_AMOUNTS.selfShipCap,
      damageReportHours: standIn.damageReportHours,
      faultMonths: standIn.faultMonths,
      giftCardValidityMonths: standIn.giftCardValidityMonths,
      alterationTurnaround: standIn.alterationTurnaround,
      fittingLength: standIn.fittingLength,
      deliveryAttempts: standIn.deliveryAttempts,
      careersEmail: standIn.careersEmail,
      accessibilityReplyDays: standIn.accessibilityReplyDays,
      inactiveAccountYears: standIn.inactiveAccountYears,
    },
  },
  delivery: {
    expressPrefixes: [...store.delivery.expressPrefixes],
    expressCities: STAND_IN_AMOUNTS.expressCities,
    standardDays: { ...store.delivery.standardDays },
    remotePrefixes: [...store.delivery.remotePrefixes],
    carrier: store.delivery.carrier,
  },
  announcement: {
    on: true,
    text: store.announcement.text,
    shortText: store.announcement.shortText,
    link: { ...store.announcement.link },
  },
  menus: {
    nav: {
      women: store.nav.women.map((item) => ({ ...item })),
      men: store.nav.men.map((item) => ({ ...item })),
    },
    services: store.services.map((item) => ({ ...item })),
    menuLinks: store.menuLinks.map((item) => ({ ...item })),
    popularSearches: store.popularSearches.map((item) => ({ ...item })),
    footer: {
      newsletter: { ...store.footer.newsletter },
      columns: store.footer.columns.map((column) => ({ title: column.title, links: column.links.map((link) => ({ ...link })) })),
      acceptedPayments: [...store.footer.acceptedPayments],
      acceptedPaymentsSentence: store.footer.acceptedPaymentsSentence,
      regionLine: store.footer.regionLine,
    },
  },
  appearance: {
    colours: {},
    houseFace: STARTING_HOUSE_FACE,
    wordmarkTracking: null,
  },
  // The shop sells men only (MONOCUFF.md §3); nothing in the office can open women.
  sides: { women: false, men: true },
}
