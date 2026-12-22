/**
 * The help pages: /help/delivery, /help/returns, /help/size-guide, /help/contact and /help/faqs, in
 * Stitchford's voice (design/brand/voice.md; STITCHFORD.md §2.5, §8): the answer first, one idea to a
 * sentence, and the usual retail terms (dispatched, tracking number, doorstep pickup, original
 * payment method, manufacturing defect). Outside the size guide they say "item", never "shirt", so
 * they stay true for everything the shop sells. Every money or time fact is a fact (src/lib/site/facts.ts):
 * `helpPagesWith(f)` builds the pages from a value for each, so the same words serve as today's
 * pages (`helpPages`, the starting facts) and as the starting content stored for the office (each
 * fact written {{name}}). The delivery rule, the cash on delivery terms and the return window word
 * themselves through their facts, so the pages read right when a setting changes, ₹0 included.
 * Express delivery is off to start with (STITCHFORD.md §5), so no page states it: words for it are
 * written once it is switched on. Delivery times follow the delivery rules (src/lib/delivery.ts):
 * orders are dispatched on the next working day, Monday to Saturday, and arrive a number of working
 * days later by where they are going. Refunds and fees follow the money rules: a return refunds the
 * items; a faulty, misdescribed or incorrect item has the fees refunded too; no store credit.
 */

import { startingFacts, type FactValues } from '@/lib/site/facts'
import { sizeCharts, toHalfInch } from './size-charts'
import type { Block, ContentPage } from './types'

export { sizeCharts, toHalfInch }
export type { SizeChartRow } from './size-charts'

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
      text: 'The Indian size is the chest measurement in inches, so M (40) fits a 40-inch chest. To find your size, look for your chest measurement in the “Fits chest” column. The other columns give the measurements of the shirt: the chest all the way round, the length from the collar seam at the back to the hem, the shoulder from seam to seam, and the full sleeve from the shoulder seam to the end of the cuff.',
    },
    { type: 'sizeChart', chart: 'shirts', unit: 'cm' },
    { type: 'sizeChart', chart: 'shirts', unit: 'in' },
    {
      type: 'p',
      text: 'The shirt measurements in the chart are for our regular fit. In your size, the shirt is 5 to 9 cm bigger around the chest than your body measurement. We recommend your usual size. If you are between sizes, choose the larger size. Cuban collar shirts have a relaxed, boxy fit and are 9 to 13 cm bigger around the chest, with half sleeves of about 23 to 25 cm from the shoulder seam. Choose your usual size, or one size down for a closer fit. Every product page gives the fit and the garment measurements for each size.',
    },

    // Shown with the T-shirts section (Catalogue, Categories), hidden with it (STITCHFORD.md §4.6).
    { type: 'h2', text: 'T-shirt sizes', id: 't-shirts', category: 't-shirts' },
    {
      type: 'p',
      category: 't-shirts',
      text: 'T-shirts follow the same chest sizes as shirts, so you can choose the size you usually wear. The other columns give the measurements of the T-shirt: the chest all the way round, the length from the shoulder, beside the neckline, to the hem, the shoulder from seam to seam, and the short sleeve from the shoulder seam to its hem.',
    },
    { type: 'sizeChart', chart: 'tShirts', unit: 'cm', category: 't-shirts' },
    { type: 'sizeChart', chart: 'tShirts', unit: 'in', category: 't-shirts' },
    {
      type: 'p',
      category: 't-shirts',
      text: 'The T-shirt measurements in the chart are for our regular fit. In your size, the T-shirt is 5 to 9 cm bigger around the chest than your body measurement. Relaxed-fit T-shirts are 12 to 16 cm bigger around the chest, with dropped shoulders and longer sleeves. Choose your usual size, or one size down for a closer fit.',
    },

    { type: 'h2', text: 'How to measure', id: 'measure' },
    {
      type: 'p',
      text: 'Measure over a vest or a thin T-shirt, with the tape close to your body but not tight. For the most accurate measurement, ask someone to help you.',
    },
    {
      type: 'p',
      text: 'Chest: measure around the fullest part of your chest, under your arms and across your shoulder blades, keeping the tape level. Then find this measurement in the “Fits chest” column of the chart.',
    },
    { type: 'h3', text: 'Measuring a shirt you own', id: 'garment' },
    {
      type: 'image',
      layout: 'aside',
      // The tape across A, as in the size guide on every product page (src/lib/drawings/shirt-flat.ts).
      src: '/images/drawings/measuring-a-shirt.svg',
      alt: 'Drawing of a shirt laid flat with a tape measure across the chest, marked A for chest, B for length, C for sleeve and D for shoulder',
      title: 'Where to measure.',
      caption: 'The chest (A), from armpit to armpit.',
    },
    {
      type: 'p',
      text: 'To compare sizes, measure a shirt that already fits you well. Button it, lay it flat and take the four measurements marked on the technical drawing on every product page:',
    },
    {
      type: 'list',
      items: [
        'Chest (A): across the front, from armpit to armpit.',
        'Length (B): from the collar seam at the centre of the back to the hem.',
        'Sleeve (C): from the shoulder seam to the end of the cuff, or to the hem of a half sleeve.',
        'Shoulder (D): across the back, from one shoulder seam to the other.',
      ],
    },
    {
      type: 'p',
      category: 't-shirts',
      text: 'Measure a T-shirt in the same way, without stretching the fabric. Its length is taken from the shoulder, beside the neckline, to the hem.',
    },
    {
      type: 'p',
      text: 'Compare your measurements with those on the product page. A difference of up to 2 cm is a good match. Our guide, [How a shirt should fit](/journal/how-a-shirt-should-fit), explains what to check when you try a shirt on.',
    },

    { type: 'h2', text: 'Size assistance', id: 'advice' },
    {
      type: 'p',
      text: `Unsure of your size? Our customer care team will help you choose. ${whatsapp('Chat with us on WhatsApp')} or call ${f.phoneLink}, ${f.hours}. If an item does not fit, you can ${f.fitPromise} within ${f.returnDays} days of delivery. See [Returns & exchanges](/help/returns) for details.`,
    },
  ]

  /* ------------------------------------------------------------------------------------------ */

  const deliveryPage: ContentPage = {
    slug: 'delivery',
    href: '/help/delivery',
    section: 'help',
    title: 'Delivery',
    description: `Standard delivery across India is ${f.deliveryCharges}. See dispatch and delivery times, and how to track your order.`,
    intro: `We deliver across India, and orders are dispatched ${f.dispatchTime}. Enter your PIN code on any product page or at checkout to see your delivery date.`,
    blocks: [
      { type: 'h2', text: 'Delivery charges', id: 'charges' },
      {
        type: 'p',
        text: `Standard delivery is ${f.deliveryCharges}. Any delivery charge is shown in your bag before you pay and includes GST.`,
      },
      { type: 'p', text: `${f.cashOnDelivery}.`, offered: 'cod' },

      { type: 'h2', text: 'Dispatch times', id: 'dispatch' },
      {
        type: 'p',
        text: `Standard delivery orders are dispatched ${f.dispatchTime}. Our working days are ${f.dispatchDays}, except holidays.`,
      },

      { type: 'h2', text: 'Delivery times', id: 'times' },
      {
        type: 'p',
        text: `Delivery times are in working days, counted from the day your order is dispatched. Deliveries are made ${f.courierDays}, except holidays, and the delivery date shown for your PIN code allows for this.`,
      },
      {
        type: 'table',
        caption: 'Standard delivery times by location',
        head: ['Location', 'Delivery time'],
        rows: [
          [f.expressCities, `${f.standardDaysMetro} working days`],
          [`Rest of ${f.homeState}`, `${f.standardDaysSameState} working days`],
          ['Rest of India', `${f.standardDaysRest} working days`],
          ['North East, Jammu and Kashmir, Ladakh, Andaman and Nicobar Islands, Lakshadweep', `Up to ${f.standardDaysRemote} working days`],
        ],
      },
      {
        type: 'note',
        text: 'Delivery may take an extra day around national holidays. If your delivery date changes, we will notify you.',
      },

      { type: 'h2', text: 'Order tracking', id: 'tracking' },
      {
        type: 'p',
        text: `Orders are delivered by ${f.couriers}. When your order is dispatched, we will send you the tracking number (AWB) by email. To track your order, sign in and open [Orders & returns](/account), or enter your order number and mobile number on the [Track an order](/track) page.`,
      },

      { type: 'h2', text: 'On the day of delivery', id: 'handover' },
      {
        type: 'p',
        text: `${f.deliveryCodeSent} Please share it with the courier only at the time of delivery. This ensures that your parcel is delivered to the right person.`,
        offered: 'deliveryCode',
      },
      {
        type: 'p',
        text: 'For cash on delivery orders, please have the amount ready in cash when the courier arrives.',
        offered: 'cod',
      },
      {
        type: 'p',
        text: `If the parcel appears damaged or opened, please do not accept it. Call us on ${f.phoneLink}, and we will send a replacement or refund you in full.`,
      },
      {
        type: 'p',
        text: `If no one is available to receive the parcel, the courier will call you and attempt delivery again on the next working day. After ${f.deliveryAttempts} unsuccessful attempts, the parcel will be returned to us, and we will contact you to arrange another delivery or a full refund.`,
      },
      { type: 'h2', text: 'Where we deliver', id: 'where' },
      {
        type: 'p',
        text: `We currently deliver within India only. If the courier cannot deliver to your address, we will notify you and refund your order in full.`,
      },
      {
        type: 'p',
        text: 'Some PIN codes are currently outside our delivery area. To check yours, enter it on any product page or at checkout.',
        offered: 'limitedArea',
      },
    ],
  }

  /* ------------------------------------------------------------------------------------------ */

  const returnsPage: ContentPage = {
    slug: 'returns',
    href: '/help/returns',
    section: 'help',
    title: 'Returns & exchanges',
    description: `${f.returnsAndExchanges}, with doorstep pickup. Refunds are made to your original payment method.`,
    intro: `${f.returnPolicy}`,
    blocks: [
      { type: 'h2', text: 'Returning or exchanging an item', id: 'how' },
      {
        type: 'list',
        ordered: true,
        items: [
          'Sign in and open [Orders & returns](/account). Choose the order and the item you would like to return.',
          'Give a reason for the return.',
          { text: 'Choose a refund or an exchange for another size.', offered: 'exchanges' },
          { text: `Choose a pickup date from the next three working days. Pickups take place ${f.pickupHours}.`, offered: 'pickup' },
          { text: 'Pack the item in its original bag with all tags attached. The courier will check the tags at pickup.', offered: 'pickup' },
          { text: 'Pack the item in its original bag with all tags attached, with your return number inside the parcel.', offered: 'customerSends' },
          { text: `Send the parcel by tracked courier to ${f.returnAddress}.`, offered: 'customerSends' },
        ],
      },
      {
        type: 'p',
        text: 'We will confirm the pickup by email. If you checked out as a guest, please call or message customer care with your order number, and we will arrange the pickup for you.',
        offered: 'pickup',
      },
      {
        type: 'p',
        text: 'We will email you your return number. If you checked out as a guest, please call or message customer care with your order number, and we will book the return for you.',
        offered: 'customerSends',
      },

      { type: 'h2', text: 'The courier charge', id: 'courier-charge', offered: 'customerSends' },
      { type: 'p', text: `${f.courierCharge}`, offered: 'customerSends' },

      { type: 'h2', text: 'Return conditions', id: 'conditions' },
      {
        type: 'p',
        text: `Items can be returned within ${f.returnDays} days of delivery if they are unworn, unwashed and unaltered, with all tags attached and in their original bag. ${f.saleReturns}`,
      },
      {
        type: 'p',
        text: 'Some items cannot be returned, or can only be exchanged for another size. This is stated on the product page, in your bag and at checkout, before you place your order. You can still return these items if they are faulty, delivered late or not what you ordered.',
        offered: 'returnLimits',
      },
      {
        type: 'p',
        text: 'We cannot accept items that have been worn, washed or altered, that have make-up or perfume marks, or that are returned without their tags. These conditions do not affect your rights if an item is faulty.',
      },

      { type: 'h2', text: 'Exchanges', id: 'exchanges', offered: 'exchanges' },
      {
        type: 'p',
        text: `You can exchange an item for another size, and delivery of the new size is free. When you request the return, choose an exchange and the size you would like. ${f.exchangeDelivery} If the new size does not fit, please call or message customer care within ${f.returnDays} days of the original delivery, and we will arrange its return.`,
        offered: 'exchanges',
      },
      {
        type: 'p',
        text: 'If the size you need is sold out, we will refund you instead. To change to a different style or colour, please return the item for a refund and place a new order.',
        offered: 'exchanges',
      },

      { type: 'h2', text: 'Refunds', id: 'refunds' },
      {
        type: 'p',
        text: `Refunds are made to your original payment method. We check returned items within ${f.returnCheckDays} working days of receiving them, and will email you when your refund has been issued. Refund times depend on your payment method and are counted from the day we receive the item:`,
      },
      {
        type: 'table',
        caption: 'Refund times by payment method',
        head: ['Payment method', 'Refunded to', 'Refund time'],
        rows: [
          ['UPI', 'The UPI account you paid from', `Within ${f.fastRefundWindow}`],
          ['Credit or debit card', 'The card you paid with', `Within ${f.refundWindow}, depending on your bank`],
          ['Net banking', 'The bank account you paid from', `Within ${f.refundWindow}, depending on your bank`],
          [
            'Cash on delivery',
            'A UPI ID or bank account in your name. We will call you for the details.',
            `Within ${f.fastRefundWindow} to a UPI ID, or ${f.refundWindow} to a bank account`,
          ],
        ],
      },
      {
        type: 'p',
        text: 'We refund the amount you paid for the items you return. Delivery charges and cash on delivery fees are not refunded on a return, unless the item is damaged, faulty, not as described or not what you ordered, or the order arrived late for a reason within our control. If an order is cancelled before it is dispatched, we refund the full amount you paid, including any delivery charge.',
      },
      {
        type: 'p',
        text: `A fee of ${f.returnFee} is taken from the refund for each return. The fee does not apply if an item is faulty, not as described, delivered late or not what you ordered.`,
        offered: 'returnFee',
      },

      { type: 'h2', text: 'If pickup is not available', id: 'self-ship', offered: 'pickup' },
      {
        type: 'p',
        text: `Doorstep pickup is available for most PIN codes. If it is not available for yours, we will notify you after you request the return. You can then send the item by tracked courier to ${f.returnAddress}, with your return number inside the parcel. ${f.courierCharge}`,
        offered: 'pickup',
      },

      { type: 'h2', text: 'Faulty, damaged or incorrect items', id: 'faulty' },
      {
        type: 'p',
        text: `If an item arrives damaged or faulty, is not as described or is not what you ordered, please contact us within ${f.damageReportHours} hours of delivery, with a photograph if possible. We will collect it free of charge and send a replacement, or refund you in full, including any delivery charge and cash on delivery fee.`,
        offered: 'pickup',
      },
      {
        type: 'p',
        text: `If an item arrives damaged or faulty, is not as described or is not what you ordered, please contact us within ${f.damageReportHours} hours of delivery, with a photograph if possible. We will send a replacement, or refund you in full, including any delivery charge and cash on delivery fee. If you send the item back to us, we will reimburse the courier charge in full.`,
        offered: 'customerSends',
      },
      {
        type: 'p',
        text: `If a manufacturing defect appears within ${f.faultMonths} months of delivery, we will replace the item or refund you. This does not cover normal wear and tear, accidental damage, or damage caused by not following the care label.`,
      },

      { type: 'h2', text: 'Returning a gift', id: 'gifts', offered: 'exchanges' },
      {
        type: 'p',
        text: `If you received an item as a gift and would like another size, please call or message customer care with the order number within ${f.returnDays} days of delivery, and we will arrange the exchange. Refunds are made to the original payment method of the person who placed the order.`,
        offered: 'exchanges',
      },
    ],
  }

  /* ------------------------------------------------------------------------------------------ */

  const sizeGuidePage: ContentPage = {
    slug: 'size-guide',
    href: '/help/size-guide',
    section: 'help',
    title: 'Size guide',
    description: 'Men’s shirt sizes S to 3XL by chest measurement, with garment measurements in centimetres and inches, and advice on how to measure yourself.',
    intro: 'Our sizes run from S to 3XL. Measure your chest, find your size in the chart below, and check the garment measurements on the product page.',
    blocks: sizeGuideBlocks,
  }

  /* ------------------------------------------------------------------------------------------ */

  const contactPage: ContentPage = {
    slug: 'contact',
    href: '/help/contact',
    section: 'help',
    title: 'Contact us',
    description: `Contact customer care by phone, WhatsApp or email for help with sizes, orders, delivery and returns. Available ${f.hours}.`,
    intro: `Our customer care team is available ${f.hours}, to help with sizes, orders, delivery and returns.`,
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

      { type: 'h2', text: 'Size assistance', id: 'sizes' },
      {
        type: 'p',
        text: 'Unsure of your size? Our customer care team will help you choose. Please share your chest measurement, the size you usually wear and the fit you prefer. Our [size guide](/help/size-guide) explains how to measure.',
      },

      { type: 'h2', text: 'Order enquiries', id: 'orders' },
      {
        type: 'p',
        text: 'To track an order or request a return, sign in and open [Orders & returns](/account). You can also [track an order](/track) without signing in, using your order number and mobile number. When you contact us, please have your order number ready. It begins with SF and is shown in your confirmation email.',
      },

      { type: 'h2', text: 'Complaints', id: 'complaints' },
      {
        type: 'p',
        text: `If your concern has not been resolved, please contact our Grievance Officer, ${f.grievanceName}, at ${f.grievanceEmailLink} or on ${f.grievancePhoneLink}. Our [Grievance redressal](/legal/grievance) page explains how we handle complaints and how long each step takes.`,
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
    description: 'Answers to common questions about sizes, fabric and care, payment, delivery, returns and exchanges, and changing or cancelling an order.',
    blocks: [
      { type: 'h2', text: 'Sizes, returns and exchanges', id: 'sizes' },
      {
        type: 'faq',
        items: [
          {
            question: 'How do I find my size?',
            answer:
              'Measure around the fullest part of your chest and compare the measurement with our [size guide](/help/size-guide). The number given with each size is the chest measurement in inches, so M (40) fits a 40-inch chest. If you are between sizes, choose the larger size. For a closer fit in our relaxed Cuban collar shirts, choose one size down. The garment measurements are listed on every product page.',
          },
          {
            question: 'What if an item does not fit?',
            answer: `${f.fitHelp}`,
          },
          {
            question: 'How do I return an item?',
            answer: `Request a return in [Orders & returns](/account) within ${f.returnDays} days of delivery, and choose a date for ${f.doorstepPickup}. Refunds are made to your original payment method once we receive the item, within ${f.fastRefundWindow} for UPI and ${f.refundWindow} for cards and net banking. See [Returns & exchanges](/help/returns) for details.`,
            offered: 'pickup',
          },
          {
            question: 'How do I return an item?',
            answer: `Request a return in [Orders & returns](/account) within ${f.returnDays} days of delivery, then send us the item by tracked courier with your return number inside the parcel. Refunds are made to your original payment method once we receive the item, within ${f.fastRefundWindow} for UPI and ${f.refundWindow} for cards and net banking. See [Returns & exchanges](/help/returns) for details.`,
            offered: 'customerSends',
          },
          {
            question: 'Is there a fee for returns?',
            answer: `Yes. A fee of ${f.returnFee} is taken from the refund for each return. The fee does not apply if an item is faulty, not as described, delivered late or not what you ordered.`,
            offered: 'returnFee',
          },
          {
            question: 'Can every item be returned?',
            answer: 'Most items can. Some cannot be returned, or can only be exchanged for another size, which is stated on the product page, in your bag and at checkout. You can still return these items if they are faulty, delivered late or not what you ordered.',
            offered: 'returnLimits',
          },
        ],
      },

      { type: 'h2', text: 'Fabric and care', id: 'care' },
      {
        type: 'faq',
        items: [
          {
            question: 'What fabrics do you use?',
            answer:
              'We use cotton and cotton-linen fabrics, including Oxford cotton, cotton poplin, denim and chambray. The composition and weight are listed on every product page, and our [Fabrics](/fabrics) page gives the origin of each fabric.',
          },
          {
            question: 'How should I care for my clothes?',
            answer:
              'Machine wash at 30\u00a0°C with similar colours, and do not bleach or tumble dry. Line dry in the shade, and iron at medium heat while slightly damp. The care instructions for each item are listed under Fabric & care on its product page, and our guide, [Caring for cotton and linen](/journal/caring-for-cotton-and-linen), explains each step.',
          },
        ],
      },

      { type: 'h2', text: 'Orders and payment', id: 'orders' },
      {
        type: 'faq',
        items: [
          {
            question: 'Can I pay with UPI?',
            answer: `Yes. You can pay with Google Pay, PhonePe, Paytm or any other UPI app on orders up to ${f.upiMax}. At checkout, you can pay by ${f.paymentMethods}.`,
            offered: 'upi',
          },
          {
            question: 'Do you offer cash on delivery?',
            answer: `${f.cashOnDelivery}. At checkout, you can pay by ${f.paymentMethods}.`,
            offered: 'cod',
          },
          {
            question: 'Can I change or cancel my order?',
            answer: `You can cancel your order free of charge until it is dispatched, usually ${f.dispatchTime}, and we will refund the full amount you paid. ${f.howToCancel} To change a size, please contact customer care before your order is dispatched. To change a colour, cancel the order and place a new one. If an item does not fit, you can ${f.fitPromise} within ${f.returnDays} days of delivery.`,
          },
          {
            question: 'Will I receive a GST invoice?',
            answer: `Yes. A GST invoice is issued for every order, and you can download it from [Orders & returns](/account) once the order has been dispatched. ${f.businessInvoice}`,
          },
          {
            question: 'How do I contact you about an order?',
            answer: `Call ${f.phoneLink}, ${whatsapp('chat with us on WhatsApp')} or email ${f.emailLink}. Our customer care team is available ${f.hours}. Please have your order number ready.`,
          },
        ],
      },

      { type: 'h2', text: 'Delivery', id: 'delivery' },
      {
        type: 'faq',
        items: [
          {
            question: 'When will my order arrive?',
            answer: `Enter your PIN code on any product page or at checkout to see your delivery date. After dispatch, standard delivery takes ${f.standardTimes}, and up to ${f.standardDaysRemote} to the North East, Jammu and Kashmir, Ladakh, the Andaman and Nicobar Islands and Lakshadweep. Standard delivery is ${f.deliveryCharges}. See [Delivery](/help/delivery) for details.`,
          },
          {
            question: 'Do you deliver outside India?',
            answer: 'We currently deliver within India only.',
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
