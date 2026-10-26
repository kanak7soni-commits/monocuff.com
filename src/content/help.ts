/**
 * Client services pages: /help/delivery, /help/returns, /help/size-guide, /help/contact and
 * /help/faqs. Policy figures come from ./facts (and so from src/theme/store.ts).
 */

import { facts, standIn } from './facts'
import type { Block, ContentPage } from './types'

const f = facts
const s = standIn
const days = f.standardDays
const whatsapp = (label: string) => `[${label}](${f.whatsappHref})`

/** "3 working days to Mumbai, Delhi NCR, Bengaluru and the rest of Maharashtra, 5 to the rest of India" */
const standardTimes =
  days.metro === days.sameState
    ? `${days.metro} working days to ${f.expressCities.replace(' and ', ', ')} and the rest of Maharashtra, ${days.rest} to the rest of India`
    : `${days.metro} working days to ${f.expressCities}, ${days.sameState} to the rest of Maharashtra, ${days.rest} to the rest of India`

/* ------------------------------------------------------------------------------------------ */
/* Size charts, as data. The size guide drawer can use these too.                              */
/* ------------------------------------------------------------------------------------------ */

const CM_PER_INCH = 2.54
/** Centimetres to inches, to the nearest half inch, as a tape measure reads. */
export const toHalfInch = (cm: number) => Math.round((cm / CM_PER_INCH) * 2) / 2
const inchesToCm = (inches: number) => Math.round(inches * CM_PER_INCH)

export interface WomenSizeRow {
  size: string
  uk: number
  eu: number
  /** Body measurements in centimetres. */
  bust: number
  waist: number
  hip: number
}

export const sizeCharts = {
  /** Body measurements from the approved size guide board. India follows UK numbering. */
  women: [
    { size: 'XS', uk: 6, eu: 34, bust: 80, waist: 62, hip: 87 },
    { size: 'S', uk: 8, eu: 36, bust: 84, waist: 66, hip: 91 },
    { size: 'M', uk: 10, eu: 38, bust: 88, waist: 70, hip: 95 },
    { size: 'L', uk: 12, eu: 40, bust: 93, waist: 75, hip: 100 },
    { size: 'XL', uk: 14, eu: 42, bust: 98, waist: 80, hip: 105 },
  ] satisfies WomenSizeRow[],
  /** Men's coats and tailoring: the size is the chest measurement in inches. */
  menCoats: [36, 38, 40, 42, 44, 46].map((chest) => ({
    size: String(chest),
    chestIn: chest,
    chestCm: inchesToCm(chest),
    eu: chest + 10,
  })),
  /** Men's knitwear: chest ranges in inches. */
  menKnitwear: [
    { size: 'S', chestIn: [36, 38] },
    { size: 'M', chestIn: [38, 40] },
    { size: 'L', chestIn: [40, 42] },
    { size: 'XL', chestIn: [42, 44] },
  ] as { size: string; chestIn: [number, number] }[],
  /** Gloves: the size is the measurement around the knuckles in inches. */
  gloves: [7, 7.5, 8, 8.5, 9].map((inches) => ({ size: String(inches), aroundIn: inches, aroundCm: inchesToCm(inches) })),
}

const range = ([a, b]: [number, number]) => `${a}–${b}`

const sizeGuideBlocks: Block[] = [
  { type: 'h2', text: "Women's clothing", id: 'women' },
  {
    type: 'p',
    text: 'Coats, dresses, knitwear, shirts and trousers share one size scale. The measurements below are of the body, not the garment.',
  },
  {
    type: 'table',
    caption: "Women's sizes, body measurements in centimetres",
    head: ['Size', 'UK and India', 'EU', 'Bust', 'Waist', 'Hip'],
    rows: sizeCharts.women.map((r) => [r.size, r.uk, r.eu, r.bust, r.waist, r.hip].map(String)),
    numeric: [false, true, true, true, true, true],
  },
  {
    type: 'table',
    caption: "Women's sizes, body measurements in inches",
    head: ['Size', 'UK and India', 'EU', 'Bust', 'Waist', 'Hip'],
    rows: sizeCharts.women.map((r) =>
      [r.size, r.uk, r.eu, toHalfInch(r.bust), toHalfInch(r.waist), toHalfInch(r.hip)].map(String),
    ),
    numeric: [false, true, true, true, true, true],
  },
  {
    type: 'p',
    text: 'Our coats are cut with room for knitwear underneath. Each product page has a note on fit, for example where a style is generous and you may prefer the smaller size.',
  },

  { type: 'h2', text: "Men's coats and tailoring", id: 'men-coats' },
  {
    type: 'p',
    text: 'Coats and jackets are sized by chest measurement in inches: a 40 fits a 40 in chest. Our coats are cut with room for a jacket underneath, so take your usual chest size.',
  },
  {
    type: 'table',
    caption: "Men's coat and jacket sizes",
    head: ['Size', 'Chest (in)', 'Chest (cm)', 'EU'],
    rows: sizeCharts.menCoats.map((r) => [r.size, r.chestIn, r.chestCm, r.eu].map(String)),
    numeric: [false, true, true, true],
  },

  { type: 'h2', text: "Men's knitwear", id: 'men-knitwear' },
  {
    type: 'table',
    caption: "Men's knitwear sizes",
    head: ['Size', 'Chest (in)', 'Chest (cm)'],
    rows: sizeCharts.menKnitwear.map((r) => [
      r.size,
      range(r.chestIn),
      range([inchesToCm(r.chestIn[0]), inchesToCm(r.chestIn[1])]),
    ]),
    numeric: [false, true, true],
  },
  {
    type: 'p',
    text: 'If you are between sizes, take the larger for a relaxed fit over a shirt, or the smaller to wear close under a coat.',
  },

  { type: 'h2', text: 'Gloves', id: 'gloves' },
  {
    type: 'p',
    text: 'Glove sizes are the measurement around the knuckles of your writing hand, in inches. Our gloves fit closely at first and give a little with wear.',
  },
  {
    type: 'table',
    caption: 'Glove sizes',
    head: ['Size', 'Around the knuckles (in)', 'Around the knuckles (cm)'],
    rows: sizeCharts.gloves.map((r) => [r.size, r.aroundIn, r.aroundCm].map(String)),
    numeric: [false, true, true],
  },

  { type: 'h2', text: 'How to measure', id: 'measure' },
  {
    type: 'p',
    text: 'Measure over light clothing, with the tape snug but not tight. It is easier, and more accurate, with someone to help.',
  },
  {
    type: 'list',
    items: [
      'Bust: around the fullest part, with the tape level under the arms.',
      'Waist: around the narrowest part, usually just above the navel.',
      'Hip: around the fullest part, with your feet together.',
      'Chest: around the fullest part of the chest, under the arms and across the shoulder blades, with the tape level.',
      'Hand: around the knuckles of your writing hand, held flat, without the thumb.',
    ],
  },
  { type: 'h3', text: 'Garment measurements', id: 'garment' },
  {
    type: 'p',
    text: 'Product pages also give the measurements of the garment itself, laid flat, against the letters on its technical drawing:',
  },
  {
    type: 'list',
    items: [
      'A, chest: across the front, from armpit to armpit, with the coat buttoned.',
      'B, length: from the centre back of the collar to the hem.',
      'C, sleeve: from the shoulder seam to the end of the cuff.',
      'D, shoulder width: across the back, from one shoulder seam to the other.',
    ],
  },
  {
    type: 'p',
    text: 'The surest guide is a coat you already own and like. Lay it flat, measure A and B, and compare them with the product page.',
  },

  { type: 'h2', text: 'Still unsure?', id: 'advice' },
  {
    type: 'p',
    text: `A client advisor can help on ${whatsapp('WhatsApp')} or on ${f.phoneLink}, ${f.hours}. You can also [book a fitting](/services/fittings) at our Mumbai atelier or by video, and sleeve and hem alterations are complimentary within ${f.alterationDays} days of delivery.`,
  },
]

/* ------------------------------------------------------------------------------------------ */

const deliveryPage: ContentPage = {
  slug: 'delivery',
  href: '/help/delivery',
  section: 'help',
  title: 'Delivery',
  description: `Free standard delivery across India, and next-day express delivery in ${f.expressCities}. Dispatch times, delivery dates and handover.`,
  intro:
    'Standard delivery is free on every order, to any PIN code we serve in India. Enter your PIN code on a product page or at checkout and we show the date your order will arrive.',
  blocks: [
    { type: 'h2', text: 'How long it takes', id: 'times' },
    {
      type: 'p',
      text: `Orders placed by ${f.expressCutoff} IST, Monday to Saturday, leave our atelier the same day. Orders placed after ${f.expressCutoff}, or on a Sunday, leave on the next working day. Delivery times are counted in working days from dispatch, Monday to Saturday.`,
    },
    {
      type: 'table',
      caption: 'Delivery times and charges',
      head: ['Delivering to', 'Standard delivery', 'Express delivery'],
      rows: [
        [f.expressCities, `Free, ${days.metro} working days`, `${f.expressFee}, next working day`],
        ['Rest of Maharashtra', `Free, ${days.sameState} working days`, 'Not available'],
        ['Rest of India', `Free, ${days.rest} working days`, 'Not available'],
        [
          'North East, Jammu and Kashmir, Ladakh, Andaman and Nicobar Islands, Lakshadweep',
          `Free, up to ${days.remote} working days`,
          'Not available',
        ],
      ],
    },
    {
      type: 'note',
      text: `The dates we show already allow for Sundays. Around national holidays ${f.carrier} may deliver a day later; if your date changes, we tell you by SMS or on WhatsApp.`,
    },

    { type: 'h2', text: 'Express delivery', id: 'express' },
    {
      type: 'p',
      text: `Express delivery is available at PIN codes in ${f.expressCities} for ${f.expressFee}. Order by ${f.expressCutoff} IST, Monday to Saturday, and it arrives the next working day, so an order placed on Saturday morning arrives on Monday. Where express is available for your address, you will see it at checkout with its date.`,
    },
    {
      type: 'p',
      text: `If an express order arrives later than the date we gave you, we refund the ${f.expressFee}.`,
    },

    { type: 'h2', text: 'Dispatch and tracking', id: 'tracking' },
    {
      type: 'p',
      text: `Every order is folded in tissue and packed in a Tenter box at our atelier in Mumbai, then sent with ${f.carrier}. As soon as the courier collects it, we send you the tracking number (AWB) by email, and by SMS or on WhatsApp. You can also follow your order in [Orders & returns](/account).`,
    },

    { type: 'h2', text: 'On the day of delivery', id: 'handover' },
    {
      type: 'p',
      text: 'On the day of delivery we send a one-time delivery code to the mobile number on your order. Share it with the courier when they arrive and they will hand over your parcel. The code makes sure your order reaches you and no one else, so please do not share it before the courier is at your door.',
    },
    {
      type: 'p',
      text: `If the box looks damaged or opened, please do not accept it. Call us on ${f.phoneLink} and we will arrange a replacement or a full refund.`,
    },
    {
      type: 'p',
      text: `If no one is at home, the courier will call you and try again on the next working day. After ${s.deliveryAttempts} attempts, the parcel comes back to us and we contact you to arrange delivery again or a full refund.`,
    },
    {
      type: 'p',
      text: `For cash on delivery, available on orders up to ${f.codMax}, please have the amount ready in cash.`,
    },

    { type: 'h2', text: 'Remote areas', id: 'remote' },
    {
      type: 'p',
      text: `Parcels to the North East, Jammu and Kashmir, Ladakh, the Andaman and Nicobar Islands and Lakshadweep can take up to ${days.remote} working days, and express delivery is not available there. If ${f.carrier} does not yet serve your PIN code, we tell you at checkout, before you pay.`,
    },

    { type: 'h2', text: 'Gift orders', id: 'gifts' },
    {
      type: 'p',
      text: `Gift wrapping and a handwritten card are complimentary. Add your message at checkout, up to ${s.giftNoteCharacters} characters. We never include prices in a gift parcel; the GST invoice stays in your account.`,
    },

    { type: 'h2', text: 'Outside India', id: 'international' },
    { type: 'p', text: 'At present we deliver to addresses in India only.' },
  ],
}

/* ------------------------------------------------------------------------------------------ */

const returnsPage: ContentPage = {
  slug: 'returns',
  href: '/help/returns',
  section: 'help',
  title: 'Returns & exchanges',
  description: `Free returns within ${f.returnDays} days of delivery, with doorstep pickup. Exchange for another size, or a refund to the way you paid.`,
  intro: `Free returns within ${f.returnDays} days of delivery, with doorstep pickup. Exchange an item for another size at the same visit, or have your money back the way you paid.`,
  blocks: [
    { type: 'h2', text: 'How to return an item', id: 'how' },
    {
      type: 'list',
      ordered: true,
      items: [
        'Sign in and open [Orders & returns](/account). Choose the item you would like to return.',
        'Tell us the reason, and whether you would like a refund or another size.',
        `Choose a pickup date. We offer the next three working days, ${s.pickupHours}.`,
        `Pack the item in its original bag with the tags attached. The ${f.carrier} courier brings the return label and checks the tags at your door.`,
      ],
    },
    {
      type: 'p',
      text: 'We confirm the pickup by email and on your mobile. If you checked out as a guest, call or message a client advisor with your order number and we will book the pickup for you.',
    },

    { type: 'h2', text: 'What can be returned', id: 'conditions' },
    {
      type: 'p',
      text: `You can return any item within ${f.returnDays} days of delivery if it is unworn, unwashed and unaltered, with its tags attached and in its original bag. Sale items can be returned on the same terms.`,
    },
    { type: 'p', text: 'We cannot take back:' },
    {
      type: 'list',
      items: [
        'Items that have been altered, including complimentary sleeve and hem alterations. If you are unsure of the size, exchange it before it is altered.',
        'Items that have been worn or washed, or marked with make-up or perfume.',
        'Items returned without their tags.',
        'Gift cards.',
      ],
    },
    { type: 'p', text: 'None of this affects your rights if an item is faulty.' },

    { type: 'h2', text: 'Exchanges', id: 'exchanges' },
    {
      type: 'p',
      text: `To exchange an item for another size, choose an exchange when you request the return. The courier brings the new size when they collect the original, at no charge. If the new size is not right either, you can return it within ${f.returnDays} days of its delivery.`,
    },
    {
      type: 'p',
      text: 'If the size you need is sold out, we refund you instead. To change to a different item, return the first for a refund and place a new order.',
    },

    { type: 'h2', text: 'Refunds', id: 'refunds' },
    {
      type: 'p',
      text: `Once your return reaches us, we check it within ${s.returnCheckDays} working days and issue your refund. How soon it reaches you depends on how you paid; the times below are counted from the day the item arrives with us. We email you when your refund is on its way.`,
    },
    {
      type: 'table',
      caption: 'Where your refund goes, and when',
      head: ['You paid by', 'We refund to', 'It reaches you'],
      rows: [
        ['UPI', 'The UPI account you paid from', `Within ${s.fastRefundWindow}`],
        ['Credit or debit card', 'The same card', `Within ${s.refundWindow}, depending on your bank`],
        ['Net banking', 'The same bank account', `Within ${s.refundWindow}, depending on your bank`],
        [
          'EMI',
          'The same credit card. Your bank closes the EMI plan and refunds any interest under its own terms.',
          `Within ${s.refundWindow}, depending on your bank`,
        ],
        [
          'Cash on delivery',
          'A UPI ID or bank account in your name, which you give us when you request the return',
          `Within ${s.fastRefundWindow} to a UPI ID, or ${s.refundWindow} to a bank account`,
        ],
        ['Gift card', 'The same gift card, or Tenter credit', `Within ${s.fastRefundWindow}`],
      ],
    },
    {
      type: 'p',
      text: 'You can choose Tenter credit instead of a refund. It is added to your account as soon as the courier collects the parcel, and you can spend it online or at the atelier.',
    },
    {
      type: 'p',
      text: `Standard delivery is free, so there is no delivery charge to refund. The express charge of ${f.expressFee} is refunded if the item is faulty, if we sent the wrong item, or if it arrived late.`,
    },

    { type: 'h2', text: 'If doorstep pickup is not available', id: 'self-ship' },
    {
      type: 'p',
      text: `Doorstep pickup is available at most PIN codes, and we tell you when you request the return. Where it is not, please send the item by a tracked courier to ${f.atelierName}, ${f.atelierAddress}, with your order number inside. We reimburse the courier charge, up to ${s.selfShipCap}, with your refund; please email us a photograph of the receipt.`,
    },

    { type: 'h2', text: 'Faulty or incorrect items', id: 'faulty' },
    {
      type: 'p',
      text: `If an item arrives damaged or faulty, or is not what you ordered, please tell us within ${s.damageReportHours} hours of delivery, with a photograph if you can. We collect it at no cost and send a replacement, or refund you in full, including any delivery charge.`,
    },
    {
      type: 'p',
      text: `If a fault in the making appears within ${s.faultMonths} months of delivery, we repair it free of charge, or replace or refund the item if it cannot be repaired. This does not cover normal wear, accidental damage or moth damage.`,
    },

    { type: 'h2', text: `After ${f.returnDays} days`, id: 'after' },
    {
      type: 'p',
      text: 'Once the return window has closed, we can still look after the piece. We alter and repair what we make for as long as you wear it: see [Fittings & repairs](/services/fittings).',
    },

    { type: 'h2', text: 'Returning a gift', id: 'gifts' },
    {
      type: 'p',
      text: 'If you were given a Tenter piece, we can exchange it for another size or give you Tenter credit for its value. A refund to the original payment method goes to the person who paid.',
    },
  ],
}

/* ------------------------------------------------------------------------------------------ */

const sizeGuidePage: ContentPage = {
  slug: 'size-guide',
  href: '/help/size-guide',
  section: 'help',
  title: 'Size guide',
  description:
    "Women's sizes with UK, India and EU equivalents, men's coat and knitwear sizes, glove sizes, and how to measure yourself and a garment.",
  intro:
    "Women's sizes follow UK and Indian numbering; men's coats are sized by chest in inches. Each product page also gives the garment's own measurements, and the model's height and size.",
  blocks: sizeGuideBlocks,
}

/* ------------------------------------------------------------------------------------------ */

const contactPage: ContentPage = {
  slug: 'contact',
  href: '/help/contact',
  section: 'help',
  title: 'Contact us',
  description: `Speak to a client advisor by phone, WhatsApp or email, ${f.hours}, or visit our atelier in Kala Ghoda, Mumbai.`,
  intro: `Our client advisors can help with sizing, orders, delivery, returns and fittings, ${f.hours}.`,
  actions: [
    { label: 'Chat with a client advisor on WhatsApp', href: f.whatsappHref },
    { label: `Call ${f.phone}`, href: f.phoneHref },
  ],
  blocks: [
    { type: 'h2', text: 'Client services', id: 'client-services' },
    {
      type: 'dl',
      items: [
        { term: 'Phone', text: f.phoneLink },
        { term: 'WhatsApp', text: `${whatsapp('Chat with a client advisor')}. We reply ${s.whatsappReply}.` },
        { term: 'Email', text: `${f.emailLink}. We reply ${s.emailReply}.` },
        { term: 'Opening hours', text: `${f.hours}. Closed on Sundays.` },
      ],
    },

    { type: 'h2', text: 'Visit the atelier', id: 'atelier' },
    {
      type: 'p',
      text: `${f.atelierName}, ${f.atelierAddress}. Open Monday to Saturday, 10 am to 7 pm. You are welcome without an appointment, but for a fitting please book ahead so that a tailor is free.`,
    },
    {
      type: 'p',
      text: '[Book a fitting](/services/fittings) at the atelier, or by video from anywhere in India.',
    },

    { type: 'h2', text: 'About an order', id: 'orders' },
    {
      type: 'p',
      text: 'To track an order or return an item, sign in and open [Orders & returns](/account). When you contact us, please have your order number to hand. It begins with TN and is in your confirmation email.',
    },

    { type: 'h2', text: 'Complaints', id: 'complaints' },
    {
      type: 'p',
      text: `If we have not resolved a problem to your satisfaction, please write to our Grievance Officer, ${f.grievanceName}, at ${f.grievanceEmailLink} or call ${f.grievancePhoneLink}. [Grievance redressal](/legal/grievance) explains how we handle complaints and how long each step takes.`,
    },

    { type: 'h2', text: 'Company details', id: 'company' },
    {
      type: 'dl',
      items: [
        { term: 'Company', text: f.legalName },
        { term: 'Registered office', text: f.registeredOffice },
        { term: 'GSTIN', text: f.gstin },
      ],
    },
  ],
}

/* ------------------------------------------------------------------------------------------ */

const faqsPage: ContentPage = {
  slug: 'faqs',
  href: '/help/faqs',
  section: 'help',
  title: 'Frequently asked questions',
  description:
    'Answers on GST invoices, UPI, cash on delivery, EMI, delivery times, returns, alterations, gift wrapping, sizing and caring for wool.',
  blocks: [
    { type: 'h2', text: 'Orders and payment', id: 'orders' },
    {
      type: 'faq',
      items: [
        {
          question: 'Will I receive a GST invoice?',
          answer:
            'Yes. Every order has a GST invoice, which you can download from [Orders & returns](/account) once the order is dispatched. For a business invoice, add your GSTIN and business name at checkout before you pay; we cannot add a GSTIN to an invoice once it has been issued.',
        },
        {
          question: 'Can I pay with UPI?',
          answer: `Yes, with Google Pay, PhonePe, Paytm or any UPI app, on orders up to ${f.upiMax}. For larger orders, please pay by card, net banking or EMI.`,
        },
        {
          question: 'Do you offer cash on delivery?',
          answer: `Yes, on orders up to ${f.codMax}. Please have the amount ready in cash when the courier arrives. Orders above ${f.codMax} can be paid by UPI, card, net banking or EMI.`,
        },
        {
          question: 'Can I pay in instalments?',
          answer: `Yes. No-cost EMI over ${f.emiNoCostMonths} months is available on orders of ${f.emiMin} or more with ${s.noCostEmiBanks} credit cards: the bank's interest comes back to you as an instant discount, so you pay the order total and nothing more. Plans over ${f.emiInterestMonths} months are also available, with interest charged by your bank. You choose your card and plan at checkout.`,
        },
        {
          question: 'Can I change or cancel my order?',
          answer: `Yes, until it is dispatched. Orders placed by ${f.expressCutoff} usually leave the atelier the same day, so please contact a client advisor as soon as you can. Before dispatch we can change the size, colour or delivery address, or cancel the order for a full refund. Once it has been dispatched, you can return it free of charge within ${f.returnDays} days of delivery.`,
        },
      ],
    },

    { type: 'h2', text: 'Delivery', id: 'delivery' },
    {
      type: 'faq',
      items: [
        {
          question: 'When will my order arrive?',
          answer: `Enter your PIN code on a product page or at checkout to see the date. Standard delivery is free and takes ${standardTimes}, and up to ${days.remote} to the North East, Jammu and Kashmir, Ladakh and the islands. Express delivery the next working day costs ${f.expressFee} in ${f.expressCities} when you order by ${f.expressCutoff}. [Read about delivery](/help/delivery).`,
        },
        {
          question: 'Do you deliver outside India?',
          answer: 'Not at present. We deliver to addresses in India only.',
        },
        {
          question: 'Do you gift wrap?',
          answer:
            'Yes. Gift wrapping and a handwritten card with your message are complimentary; add them at checkout. We never include prices in a gift parcel.',
        },
      ],
    },

    { type: 'h2', text: 'Returns, sizing and alterations', id: 'returns' },
    {
      type: 'faq',
      items: [
        {
          question: 'How do I return something?',
          answer: `Request a return from [Orders & returns](/account) within ${f.returnDays} days of delivery and choose a pickup date; a courier collects it from your door at no charge. Refunds go back to your original payment method: within ${s.fastRefundWindow} of the item reaching us for UPI, and within ${s.refundWindow} for cards, net banking and EMI. [Read our returns policy](/help/returns).`,
        },
        {
          question: 'How do I find my size?',
          answer:
            "Each product page gives the garment's measurements and the model's height and size, and our [size guide](/help/size-guide) explains how to measure. If you are between sizes, a client advisor can help on WhatsApp, or you can book a video fitting.",
        },
        {
          question: 'Can you alter what I buy?',
          answer: `Yes. Sleeve and hem alterations are complimentary within ${f.alterationDays} days of delivery, at our Mumbai atelier or after a video fitting. Other alterations and repairs are quoted before we begin. An altered item cannot be returned, so please try it at home first. [Book a fitting](/services/fittings).`,
        },
        {
          question: 'How should I care for a wool coat?',
          answer:
            'Brush it after wearing, air it overnight before putting it away, and have it dry cleaned once a season at most. Through the monsoon, store it in a cotton bag, never in plastic. Our journal has [a full guide to caring for wool](/journal/wool-that-lasts).',
        },
      ],
    },
  ],
}

export const helpPages: ContentPage[] = [deliveryPage, returnsPage, sizeGuidePage, contactPage, faqsPage]

export function getHelpPage(slug: string): ContentPage | undefined {
  return helpPages.find((p) => p.slug === slug)
}
