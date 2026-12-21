/**
 * The help pages: /help/delivery, /help/returns, /help/size-guide, /help/contact and /help/faqs, in
 * Stitchford's voice (STITCHFORD.md §2.5, §8). Every money or time fact is a fact (src/lib/site/facts.ts):
 * `helpPagesWith(f)` builds the pages from a value for each, so the same words serve as today's
 * pages (`helpPages`, the starting facts) and as the starting content stored for the office (each
 * fact written {{name}}). The delivery rule, the cash on delivery terms and the return window word
 * themselves through their facts, so the pages read right when a setting changes, ₹0 included.
 * Express delivery is off to start with (STITCHFORD.md §5), so no page states it: words for it are
 * written once it is switched on. Delivery times follow the delivery rules (src/lib/delivery.ts):
 * orders leave on the next working day, Monday to Saturday, and arrive a number of working days
 * later by where they are going. Refunds and fees follow the money rules: a return refunds the
 * shirts; a faulty, misdescribed or wrong item has the fees refunded too; no store credit.
 */

import { startingFacts, type FactValues } from '@/lib/site/facts'
import { sizeCharts, toHalfInch } from './size-charts'
import type { Block, ContentPage } from './types'

export { sizeCharts, toHalfInch }
export type { ShirtSizeRow } from './size-charts'

/** The help pages, with each fact's value from `f`. */
export function helpPagesWith(f: FactValues): ContentPage[] {
  const whatsapp = (label: string) => `[${label}](${f.whatsappHref})`

  /* ------------------------------------------------------------------------------------------ */
  /* The size guide. Its tables are drawn from the live shirt chart when the page renders.      */
  /* ------------------------------------------------------------------------------------------ */

  const sizeGuideBlocks: Block[] = [
    { type: 'h2', text: 'Shirt sizes', id: 'shirts' },
    {
      type: 'p',
      text: 'Our shirts come in six sizes, S to 3XL, and the number beside each letter is the chest it fits, in inches: M (40) fits a 40 inch chest. Find your chest measurement in the Fits chest column. The other columns measure the shirt itself: its chest all the way round, its length from the collar seam at the back to the hem, the shoulder from seam to seam, and the full sleeve from the shoulder seam to the end of the cuff.',
    },
    { type: 'sizeChart', chart: 'shirts', unit: 'cm' },
    { type: 'sizeChart', chart: 'shirts', unit: 'in' },
    {
      type: 'p',
      text: 'Two fits share this chart. A regular fit is 5 to 9 cm bigger than the chest it fits, all the way round, in every size: take your usual size, and if you are between two sizes, take the larger one. The Cuban collar shirts are relaxed and boxy, 9 to 13 cm bigger: take your usual size, or one down for a closer fit. Their half sleeves measure about 23 cm from the shoulder seam. Each product page says which fit a shirt is and gives its own measurements.',
    },

    { type: 'h2', text: 'How to measure', id: 'measure' },
    {
      type: 'p',
      text: 'Measure over a vest or a thin T-shirt, with the tape snug but not tight. It is easier, and more accurate, with someone to help.',
    },
    {
      type: 'p',
      text: 'Chest: around the fullest part of your chest, under the arms and across the shoulder blades, keeping the tape level. That is the figure to find in the Fits chest column.',
    },
    { type: 'h3', text: 'Measuring a shirt you own', id: 'garment' },
    {
      type: 'image',
      layout: 'aside',
      // The tape across A, as in the size guide on every product page (src/lib/drawings/shirt-flat.ts).
      src: '/images/drawings/measuring-a-shirt.svg',
      alt: 'Drawing of a shirt laid flat with a tape measure across the chest, marked A for chest, B for length, C for sleeve and D for shoulder',
      title: 'Four points.',
      caption: 'The tape lies across A, the chest, from armpit to armpit.',
    },
    {
      type: 'p',
      text: 'The surest guide is a shirt that already fits you well. Button it, lay it flat and measure it at the four points marked on the technical drawing every product page gives:',
    },
    {
      type: 'list',
      items: [
        'A, chest: across the front, from armpit to armpit.',
        'B, length: from the collar seam at the centre of the back to the hem.',
        'C, sleeve: from the shoulder seam to the end of the cuff, or to the hem of a half sleeve.',
        'D, shoulder: across the back, from one shoulder seam to the other.',
      ],
    },
    {
      type: 'p',
      text: 'Compare your figures with the product page: within a centimetre or two is a match. [How a shirt should fit](/journal/how-a-shirt-should-fit) explains what to look for in the mirror.',
    },

    { type: 'h2', text: 'Still unsure?', id: 'advice' },
    {
      type: 'p',
      text: `Ask us before you order: customer care helps with sizes on ${whatsapp('WhatsApp')} and on ${f.phoneLink}, ${f.hours}. If a shirt does not fit, you can exchange it for another size, free, within ${f.returnDays} days of delivery: see [returns and exchanges](/help/returns).`,
    },
  ]

  /* ------------------------------------------------------------------------------------------ */

  const deliveryPage: ContentPage = {
    slug: 'delivery',
    href: '/help/delivery',
    section: 'help',
    title: 'Delivery',
    description: `Standard delivery across India is ${f.deliveryCharges}. When orders leave us, how long they take, and the delivery code.`,
    intro: `Standard delivery is ${f.deliveryCharges}. Enter your PIN code on a product page or at checkout and we show the day your order will arrive.`,
    blocks: [
      { type: 'h2', text: 'What delivery costs', id: 'charges' },
      {
        type: 'p',
        text: `Standard delivery is ${f.deliveryCharges}, wherever we deliver. Your bag shows what delivery costs before you pay, and any delivery charge includes GST.`,
      },
      { type: 'p', text: `${f.cashOnDelivery}.` },

      { type: 'h2', text: 'When your order leaves us', id: 'dispatch' },
      {
        type: 'p',
        text: 'Orders sent by standard delivery leave us on the next working day. Our working days are Monday to Saturday, so an order placed on a Saturday or a Sunday leaves on Monday.',
      },

      { type: 'h2', text: 'How long it takes', id: 'times' },
      {
        type: 'p',
        text: 'Delivery times are counted in working days from the day your order leaves us. The date we show for your PIN code already allows for Sundays, when couriers do not deliver.',
      },
      {
        type: 'table',
        caption: 'Delivery times',
        head: ['Delivering to', 'Standard delivery'],
        rows: [
          [f.expressCities, `${f.standardDaysMetro} working days`],
          [`Rest of ${f.homeState}`, `${f.standardDaysSameState} working days`],
          ['Rest of India', `${f.standardDaysRest} working days`],
          ['North East, Jammu and Kashmir, Ladakh, Andaman and Nicobar Islands, Lakshadweep', `Up to ${f.standardDaysRemote} working days`],
        ],
      },
      {
        type: 'note',
        text: `Around national holidays ${f.carrier} may take a day longer. If your date changes, we tell you by SMS or on WhatsApp.`,
      },

      { type: 'h2', text: 'Following your order', id: 'tracking' },
      {
        type: 'p',
        text: `We send every order with ${f.carrier}. When the courier collects it, we email you the tracking number (AWB) and send it to your mobile. You can follow your order in [Orders & returns](/account), or with its number on [Track an order](/track).`,
      },

      { type: 'h2', text: 'On the day of delivery', id: 'handover' },
      {
        type: 'p',
        text: 'When your order leaves us, we send a delivery code to the mobile number on the order. Share it with the courier only when they are at your door, and they hand over your parcel. The code makes sure your order reaches you and no one else.',
      },
      {
        type: 'p',
        text: 'If you chose cash on delivery, please have the amount ready in cash when the courier arrives.',
      },
      {
        type: 'p',
        text: `If the parcel looks damaged or opened, please do not accept it. Call us on ${f.phoneLink} and we send a replacement or refund you in full.`,
      },
      {
        type: 'p',
        text: `If no one is at home, the courier calls you and tries again on the next working day. After ${f.deliveryAttempts} attempts the parcel comes back to us, and we contact you to send it again or refund you in full.`,
      },

      { type: 'h2', text: 'Where we deliver', id: 'where' },
      {
        type: 'p',
        text: `We deliver to addresses in India only. Parcels to the North East, Jammu and Kashmir, Ladakh, the Andaman and Nicobar Islands and Lakshadweep can take up to ${f.standardDaysRemote} working days. If ${f.carrier} cannot deliver to your address, we tell you and refund your order in full.`,
      },
    ],
  }

  /* ------------------------------------------------------------------------------------------ */

  const returnsPage: ContentPage = {
    slug: 'returns',
    href: '/help/returns',
    section: 'help',
    title: 'Returns & exchanges',
    description: `Free returns within ${f.returnDays} days of delivery, collected from your door, and free exchanges for another size. Refunds go back the way you paid.`,
    intro: `You can return a shirt within ${f.returnDays} days of delivery, free, and we collect it from your door. Exchanging it for another size is free too: the courier brings the new size when they collect the first.`,
    blocks: [
      { type: 'h2', text: 'How to return or exchange a shirt', id: 'how' },
      {
        type: 'list',
        ordered: true,
        items: [
          'Sign in and open [Orders & returns](/account). Choose the order and the shirt you would like to return.',
          'Tell us why, and whether you would like your money back or another size.',
          `Choose a pickup date: we offer the next three working days, ${f.pickupHours}.`,
          'Pack the shirt in its original bag with its tags on. The courier checks the tags when they collect it.',
        ],
      },
      {
        type: 'p',
        text: 'We confirm the pickup by email and on your mobile. If you checked out as a guest, call or message us with your order number and we book the pickup for you.',
      },

      { type: 'h2', text: 'What can be returned', id: 'conditions' },
      {
        type: 'p',
        text: `Any shirt can be returned within ${f.returnDays} days of delivery if it is unworn, unwashed and unaltered, with its tags on and in its original bag. Sale shirts are returned on the same terms.`,
      },
      {
        type: 'p',
        text: 'We cannot take back a shirt that has been worn, washed or altered, marked with make-up or perfume, or sent back without its tags. None of this affects your rights if a shirt is faulty.',
      },

      { type: 'h2', text: 'Exchanges', id: 'exchanges' },
      {
        type: 'p',
        text: `Choose an exchange when you request the return, and the size you would like. The courier brings it when they collect the first shirt, and the exchange is free. If the new size does not fit either, call or message customer care within ${f.returnDays} days of the first delivery, and we will arrange its return.`,
      },
      {
        type: 'p',
        text: 'If the size you need is sold out, we refund you instead. To change to a different shirt or colour, return the first for a refund and place a new order.',
      },

      { type: 'h2', text: 'Refunds', id: 'refunds' },
      {
        type: 'p',
        text: `Once your shirt reaches us, we check it within ${f.returnCheckDays} working days and refund you the way you paid, never as credit to spend with us. We email you when the refund is on its way. How soon it reaches you depends on how you paid, counted from the day the shirt arrives with us:`,
      },
      {
        type: 'table',
        caption: 'Where your refund goes, and when',
        head: ['You paid by', 'We refund to', 'It reaches you'],
        rows: [
          ['UPI', 'The UPI account you paid from', `Within ${f.fastRefundWindow}`],
          ['Credit or debit card', 'The same card', `Within ${f.refundWindow}, depending on your bank`],
          ['Net banking', 'The same bank account', `Within ${f.refundWindow}, depending on your bank`],
          [
            'Cash on delivery',
            'A UPI ID or bank account in your name, which you give us when we call you before the pickup',
            `Within ${f.fastRefundWindow} to a UPI ID, or ${f.refundWindow} to a bank account`,
          ],
        ],
      },
      {
        type: 'p',
        text: 'We refund what you paid for the shirts you return. Any delivery charge and the cash on delivery fee are not refunded on a return, unless the item is faulty or not what you ordered: then we refund them too. If an order is cancelled before it leaves us, we refund everything you paid, delivery included.',
      },

      { type: 'h2', text: 'If doorstep pickup is not available', id: 'self-ship' },
      {
        type: 'p',
        text: `Doorstep pickup is available at most PIN codes. Where it is not, we tell you after you request the return, and you can send the shirt by a tracked courier to ${f.legalName}, ${f.registeredOffice}, with your order number inside. We pay the courier charge back, up to ${f.selfShipCap}, separately from your refund, to a UPI ID or bank account in your name: email us a photograph of the receipt.`,
      },

      { type: 'h2', text: 'Faulty, damaged or wrong items', id: 'faulty' },
      {
        type: 'p',
        text: `If a shirt arrives damaged or faulty, is not as described, or is not what you ordered, please tell us within ${f.damageReportHours} hours of delivery, with a photograph if you can. We collect it free and send a replacement, or refund you in full, including any delivery charge and cash on delivery fee.`,
      },
      {
        type: 'p',
        text: `If a fault in the making shows within ${f.faultMonths} months of delivery, we replace the shirt or refund you. This does not cover normal wear, accidental damage or care that does not follow the label.`,
      },

      { type: 'h2', text: 'Returning a gift', id: 'gifts' },
      {
        type: 'p',
        text: 'If someone bought you a shirt, we can exchange it for another size. A refund goes back the way it was paid for, to the person who paid.',
      },
    ],
  }

  /* ------------------------------------------------------------------------------------------ */

  const sizeGuidePage: ContentPage = {
    slug: 'size-guide',
    href: '/help/size-guide',
    section: 'help',
    title: 'Size guide',
    description: 'Shirt sizes S to 3XL, each named for the chest it fits in inches, the measurements of every size, and how to measure yourself and a shirt you own.',
    intro: 'Six sizes, S to 3XL, each named for the chest it fits. Measure your chest, find it in the chart, and check the shirt’s own measurements on its product page.',
    blocks: sizeGuideBlocks,
  }

  /* ------------------------------------------------------------------------------------------ */

  const contactPage: ContentPage = {
    slug: 'contact',
    href: '/help/contact',
    section: 'help',
    title: 'Contact us',
    description: `Customer care by phone, WhatsApp or email, ${f.hours}: help with sizes, orders, delivery and returns.`,
    intro: `Customer care answers questions about sizes, orders, delivery and returns, ${f.hours}.`,
    actions: [
      { label: 'Chat with us on WhatsApp', href: f.whatsappHref },
      { label: `Call ${f.phone}`, href: f.phoneHref },
    ],
    blocks: [
      { type: 'h2', text: 'Customer care', id: 'customer-care' },
      {
        type: 'dl',
        items: [
          { term: 'Phone', text: f.phoneLink },
          { term: 'WhatsApp', text: `${whatsapp('Chat with us')}. We reply ${f.whatsappReply}.` },
          { term: 'Email', text: `${f.emailLink}. We reply ${f.emailReply}.` },
          { term: 'Opening hours', text: `${f.hours}.` },
        ],
      },

      { type: 'h2', text: 'Help with size', id: 'sizes' },
      {
        type: 'p',
        text: 'Not sure which size to take? Tell us your chest measurement, a shirt you wear now and how you like it to fit, and we will help you choose. The [size guide](/help/size-guide) shows how to measure.',
      },

      { type: 'h2', text: 'About an order', id: 'orders' },
      {
        type: 'p',
        text: 'To follow an order or return a shirt, sign in and open [Orders & returns](/account), or [track an order](/track) with its number. When you contact us, please have your order number to hand: it begins with SF and is in your confirmation email.',
      },

      { type: 'h2', text: 'Complaints', id: 'complaints' },
      {
        type: 'p',
        text: `If we have not put a problem right, please write to our Grievance Officer, ${f.grievanceName}, at ${f.grievanceEmailLink} or call ${f.grievancePhoneLink}. [Grievance redressal](/legal/grievance) explains how we handle complaints and how long each step takes.`,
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
    description: 'Answers about sizes, fabric and care, delivery, cash on delivery, returns and exchanges, payment, changing an order and reaching us.',
    blocks: [
      { type: 'h2', text: 'Sizes, returns and exchanges', id: 'sizes' },
      {
        type: 'faq',
        items: [
          {
            question: 'How do I find my size?',
            answer:
              'Each size is named for the chest it fits, in inches: M (40) fits a 40 inch chest. Measure around the fullest part of your chest and find the figure in our [size guide](/help/size-guide). Each product page gives the shirt’s own measurements. In a regular fit, if you are between two sizes, take the larger one; the relaxed Cuban collar shirts can be taken one size down for a closer fit.',
          },
          {
            question: 'What if my shirt does not fit?',
            answer: `Exchange it for another size, free, within ${f.returnDays} days of delivery. Request the exchange from [Orders & returns](/account): the courier brings the new size when they collect the first shirt. If your size is sold out, we refund you instead.`,
          },
          {
            question: 'How do I return a shirt?',
            answer: `Request a return from [Orders & returns](/account) within ${f.returnDays} days of delivery and choose a pickup date; a courier collects it from your door, free. We refund the way you paid: within ${f.fastRefundWindow} of the shirt reaching us for UPI, and within ${f.refundWindow} for cards and net banking. [Returns & exchanges](/help/returns) has the details.`,
          },
        ],
      },

      { type: 'h2', text: 'Fabric and care', id: 'care' },
      {
        type: 'faq',
        items: [
          {
            question: 'What are your shirts made of?',
            answer:
              'Cotton, or linen and cotton together. We use five cloths: Oxford cotton, cotton poplin, cotton-linen, denim and chambray, with no synthetic fibres. Each product page gives the composition and weight, and [Fabrics](/fabrics) says where each cloth is woven.',
          },
          {
            question: 'How should I wash my shirt?',
            answer:
              'Machine wash it at 30 °C with similar colours, do not bleach it, and dry it on a hanger in the shade rather than in a tumble dryer. Iron it at medium heat while it is still slightly damp. Each shirt’s care symbols are on its page under Fabric & care, and [Caring for cotton and linen](/journal/caring-for-cotton-and-linen) explains each step.',
          },
        ],
      },

      { type: 'h2', text: 'Orders and payment', id: 'orders' },
      {
        type: 'faq',
        items: [
          {
            question: 'Can I pay with UPI?',
            answer: `Yes, with Google Pay, PhonePe, Paytm or any UPI app, on orders up to ${f.upiMax}. You can also pay by credit or debit card (RuPay, Visa, Mastercard and American Express) or by net banking.`,
          },
          {
            question: 'Do you offer cash on delivery?',
            answer: `${f.cashOnDelivery}. You can also pay by UPI, card or net banking.`,
          },
          {
            question: 'Can I change or cancel my order?',
            answer: `You can cancel it free until it leaves us, usually on the next working day, and we refund everything you paid. Call or message us as soon as you can. To change a size or colour, cancel and order again, or exchange the shirt for another size once it arrives, free, within ${f.returnDays} days of delivery.`,
          },
          {
            question: 'Will I receive a GST invoice?',
            answer:
              'Yes. Every order has a GST invoice, which you can download from [Orders & returns](/account) once the order leaves us. For a business invoice, add your GSTIN at checkout before you pay, and give the business’s name and address as the billing address; we cannot add a GSTIN to an invoice once it has been issued.',
          },
          {
            question: 'How do I reach you about an order?',
            answer: `Call ${f.phoneLink}, ${whatsapp('message us on WhatsApp')} or write to ${f.emailLink}, ${f.hours}. Please have your order number to hand.`,
          },
        ],
      },

      { type: 'h2', text: 'Delivery', id: 'delivery' },
      {
        type: 'faq',
        items: [
          {
            question: 'When will my order arrive?',
            answer: `Enter your PIN code on a product page or at checkout to see the day. Standard delivery takes ${f.standardTimes}, and up to ${f.standardDaysRemote} to the North East, Jammu and Kashmir, Ladakh and the islands. It is ${f.deliveryCharges}. [Delivery](/help/delivery) has the details.`,
          },
          {
            question: 'Do you deliver outside India?',
            answer: 'Not at present. We deliver to addresses in India only.',
          },
        ],
      },
    ],
  }

  return [deliveryPage, returnsPage, sizeGuidePage, contactPage, faqsPage]
}

export const helpPages: ContentPage[] = helpPagesWith(startingFacts)

export function getHelpPage(slug: string): ContentPage | undefined {
  return helpPages.find((p) => p.slug === slug)
}
