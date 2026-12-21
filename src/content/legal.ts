/**
 * Legal pages: /legal/terms, /legal/privacy, /legal/cookies, /legal/accessibility and
 * /legal/grievance, written for Stitchford and for what India asks of an online seller of its own goods
 * (an inventory e-commerce entity): the Consumer Protection Act, 2019 and the Consumer Protection
 * (E-Commerce) Rules, 2020 (the seller's legal name, address and contacts, a Grievance Officer who
 * acknowledges a complaint within 48 hours with a reference number the customer can follow it by
 * and resolves it within one month, the return, refund, exchange, delivery and payment terms, no
 * cancellation charge, consent never pre-ticked, a refund for goods delivered late), with the copy
 * of a complaint as recorded that their amendment of 2026 asks for from 1 January 2027, the Legal
 * Metrology (Packaged Commodities) Rules, 2011 (what a product page declares), and the Digital
 * Personal Data Protection Act, 2023 with the Digital Personal Data Protection Rules, 2025 (what is
 * collected and why, consent and its withdrawal, the person's rights, the policy in a language of
 * the Eighth Schedule, the contact for questions, breach notice and how to complain to the Data
 * Protection Board). Every money and time fact is a fact (src/lib/site/facts.ts). The pages are for
 * the owner's lawyer to confirm before launch (STITCHFORD.md §11), with the stand-ins of DESIGN.md §16
 * (the company, its address, GSTIN and Grievance Officer) replaced, the payment partner named with
 * its contact details once one is connected, and the 2026 amendment's other duties in place (the
 * yearly self-audit certificate, the National Consumer Helpline). The amendment's prior price of a
 * reduction is in place: the terms say what "was" means, and src/lib/prior-price.ts works it out.
 */

import { startingFacts, type FactValues } from '@/lib/site/facts'
import { store } from '@/theme/store'
import { telHref } from './facts'
import type { ContentPage, IsoDate } from './types'

/** When the pages last changed: every one took the shop's new name and addresses on the 22nd, and the terms the words on sale prices. */
const UPDATED: IsoDate = '2026-12-22'

/** The legal pages, with each fact's value from `f` (src/lib/site/facts.ts). */
export function legalPagesWith(f: FactValues): ContentPage[] {
  const whatsapp = (label: string) => `[${label}](${f.whatsappHref})`

  const grievanceContact = `${f.grievanceName}, Grievance Officer, at ${f.grievanceEmailLink} or ${f.grievancePhoneLink}, or by post to ${f.legalName}, ${f.registeredOffice}`

  /* ------------------------------------------------------------------------------------------ */

  const termsPage: ContentPage = {
    slug: 'terms',
    href: '/legal/terms',
    section: 'legal',
    title: 'Terms of sale',
    description: `The terms on which ${f.name} sells you shirts: prices and GST, payment, delivery, returns, exchanges, refunds and how complaints are resolved.`,
    intro: `These terms apply to every order you place with ${f.legalName} on this website. Please read them before you order. Nothing in them takes away your rights under the Consumer Protection Act, 2019.`,
    updated: UPDATED,
    blocks: [
      { type: 'h2', text: 'About us', id: 'about-us' },
      {
        type: 'p',
        text: `This website is run by ${f.legalName}, a company registered in India, with its registered office at ${f.registeredOffice}. Our GSTIN is ${f.gstin}. We sell the shirts we make, under our own name. In these terms, “we” and “us” mean ${f.legalName}, and “you” means the person placing the order.`,
      },
      {
        type: 'p',
        text: `You can reach customer care on ${f.phoneLink}, on ${whatsapp('WhatsApp')} or at ${f.emailLink}, ${f.hours}.`,
      },

      { type: 'h2', text: 'Prices and GST', id: 'prices' },
      {
        type: 'p',
        text: `Prices are in Indian rupees and include GST. The price on a product page is the maximum retail price (MRP), inclusive of all taxes, and it is the price you pay unless the shirt has a sale price. The “was” price beside a sale price is the lowest price we offered the shirt at in the 30 days before the reduction; the MRP stays under Product details. Standard delivery is ${f.deliveryCharges}. ${f.cashOnDelivery}. Any delivery charge and cash on delivery fee are shown separately at checkout, include GST and are taxed at the rate of the goods.`,
      },
      {
        type: 'p',
        text: 'GST on clothing is 5% where the value of a piece before tax is ₹2,500 or less, and 18% where it is more, at the rates in force from 22 September 2025. Every shirt we sell is at 5%. Your order summary shows the GST included in the total, and your GST invoice sets it out in full.',
      },
      {
        type: 'p',
        text: 'If we have shown a wrong price, we tell you before your order leaves us, and you can confirm the order at the correct price or cancel it for a full refund.',
      },

      { type: 'h2', text: 'GST invoices', id: 'invoices' },
      {
        type: 'p',
        text: 'We issue a GST invoice for every order once it leaves us, and you can download it from [Orders & returns](/account). If you are buying for a registered business, add your GSTIN at checkout and give the business’s name and address as the billing address, so that the invoice carries them. We cannot add or change a GSTIN once an invoice has been issued.',
      },

      { type: 'h2', text: 'Your order', id: 'orders' },
      {
        type: 'p',
        text: 'You must be 18 or over to place an order. When you place an order, we send a confirmation by email and to your mobile. The confirmation means we have received your order; the contract between us is made when we send it.',
      },
      {
        type: 'p',
        text: `We may decline or cancel an order before it leaves us if a shirt is no longer available, if a price or description was shown in error, if we cannot deliver to the address given, or if we have reason to believe a payment is not authorised. If we do, we tell you and refund any payment in full within ${f.refundWindow}, and we never charge you for it.`,
      },
      {
        type: 'p',
        text: 'We sell to individual customers, for their own use and as gifts. We may limit the number of any shirt in a single order.',
      },

      { type: 'h2', text: 'Cancelling an order', id: 'cancelling' },
      {
        type: 'p',
        text: 'You can cancel an order free until it leaves us, usually on the next working day, so please call or message us as soon as you can. We never charge a cancellation fee, and a cancelled order is refunded in full, delivery included. Once an order has left us, you can refuse the delivery or return it under our returns policy.',
      },

      { type: 'h2', text: 'Payment', id: 'payment' },
      { type: 'p', text: 'We accept:' },
      {
        type: 'list',
        items: [
          `UPI, on orders up to ${f.upiMax}`,
          'Credit and debit cards: RuPay, Visa, Mastercard and American Express',
          'Net banking with all major Indian banks',
          f.cashOnDelivery,
        ],
      },
      {
        type: 'p',
        text: 'Card payments are confirmed with a one-time password from your bank, and we never see or keep your full card number. Payments are processed by our payment partner, a payment aggregator authorised by the Reserve Bank of India. We take each payment once, for one order: we never take recurring payments.',
      },
      {
        type: 'p',
        text: `If a payment fails but your account has been debited, your bank reverses the amount within ${f.refundWindow}. Except for cash on delivery, an order is placed only once payment is confirmed. If you dispute a card payment with your bank, please tell us too, so that we can help put it right.`,
      },

      { type: 'h2', text: 'Delivery', id: 'delivery' },
      {
        type: 'p',
        text: `We deliver within India only. Standard delivery is ${f.deliveryCharges}. Orders leave us on the next working day, and the delivery date shown at checkout is our date for your PIN code; if your order is going to arrive later, we tell you. Our [Delivery](/help/delivery) page gives the details.`,
      },
      {
        type: 'p',
        text: 'If your order reaches you later than the date we gave you, for a reason within our control, you can return it for a full refund, delivery included: tell customer care when you request the return.',
      },
      {
        type: 'p',
        text: 'When your order leaves us, we send a delivery code to the mobile number on the order, and the courier hands over the parcel when you share it. The shirts are your responsibility from the moment they are delivered to you, or to someone you have authorised, at the delivery address. They become yours once we have received payment in full.',
      },

      { type: 'h2', text: 'Returns and exchanges', id: 'returns' },
      {
        type: 'p',
        text: `You can return any shirt within ${f.returnDays} days of delivery, with free doorstep pickup where it is available, if it is unworn, unwashed and unaltered, with its tags on and in its original bag. You can exchange a shirt for another size of the same shirt, free. Shirts that have been altered, worn or washed cannot be returned unless they are faulty. Our [Returns & exchanges](/help/returns) page sets out the full policy, which forms part of these terms.`,
      },
      {
        type: 'p',
        text: `Where doorstep pickup is not available at your PIN code, you can return the shirt by a tracked courier, and we pay the courier charge back, up to ${f.selfShipCap}, separately from your refund, to a UPI ID or bank account in your name.`,
      },

      { type: 'h2', text: 'Refunds', id: 'refunds' },
      {
        type: 'p',
        text: `We check returned shirts within ${f.returnCheckDays} working days of receiving them, and then refund the way you paid, never as credit to spend with us. Counted from the day the shirt reaches us, a refund reaches you within ${f.fastRefundWindow} for UPI, and within ${f.refundWindow} for cards and net banking, depending on your bank. Refunds for cash on delivery orders are paid to a UPI ID or bank account in your name.`,
      },
      {
        type: 'p',
        text: 'A refund for a return is what you paid for the shirts returned. Any delivery charge and the cash on delivery fee are not refunded on a return, unless the item is faulty or not what you ordered.',
      },

      { type: 'h2', text: 'Faulty items', id: 'faults' },
      {
        type: 'p',
        text: `If a shirt arrives damaged or faulty, is not as described, or is not what you ordered, please tell us within ${f.damageReportHours} hours of delivery. We collect it, and replace it or refund you in full, including any delivery charge and cash on delivery fee. If a fault in the making shows within ${f.faultMonths} months of delivery, we replace the shirt or refund you. This does not cover normal wear, accidental damage or damage from care that does not follow the label. Your rights under the Consumer Protection Act, 2019 are not affected.`,
      },

      { type: 'h2', text: 'Product information', id: 'products' },
      {
        type: 'p',
        text: 'We describe our shirts as accurately as we can. Until our photographs are ready, the pictures of our shirts and cloths are illustrations drawn to match each colour; colours also look a little different from one screen to another. Cotton and linen vary slightly from one roll of cloth to the next, and a shirt’s measurements may differ from those listed by up to 1 cm.',
      },
      {
        type: 'p',
        text: 'As the Legal Metrology (Packaged Commodities) Rules, 2011 require, every product page gives what the goods are, the name and address of the manufacturer, the country of origin, the MRP inclusive of all taxes, the net quantity, the sizes, the month and year of manufacture and our customer care contact details.',
      },

      { type: 'h2', text: 'Our responsibility to you', id: 'liability' },
      {
        type: 'p',
        text: 'We are responsible for loss or damage you suffer that is a foreseeable result of our breaking these terms or failing to use reasonable care and skill. We are not responsible for loss that was not foreseeable when you placed your order. Our shirts are sold for personal use, and we are not responsible for business losses. Nothing in these terms limits our responsibility where the law does not allow it to be limited.',
      },

      { type: 'h2', text: 'Events outside our control', id: 'events' },
      {
        type: 'p',
        text: 'We are not responsible for delays or failures caused by events outside our reasonable control, such as floods, severe weather, strikes, epidemics or disruption to courier networks. If such an event affects your order, we tell you, and you can cancel it for a full refund.',
      },

      { type: 'h2', text: 'Your account', id: 'account' },
      {
        type: 'p',
        text: 'We sign you in with a one-time code sent to your mobile, or with your email address and password. Please keep them private. We never ask you for a sign-in code, a UPI PIN or a card one-time password, by phone, on WhatsApp or by email.',
      },

      { type: 'h2', text: 'Website content', id: 'content' },
      {
        type: 'p',
        text: 'The words, pictures and designs on this website belong to us or to those who have licensed them to us, and may not be copied for commercial use without permission. Photograph and typeface credits are on our [Credits](/credits) page.',
      },

      { type: 'h2', text: 'Governing law and disputes', id: 'law' },
      {
        type: 'p',
        text: 'These terms are governed by the laws of India. Subject to the next paragraph, the courts at Mumbai have exclusive jurisdiction over any dispute arising from them.',
      },
      {
        type: 'p',
        text: 'This does not limit your right to file a complaint with a consumer commission under the Consumer Protection Act, 2019, including the commission where you live or work. Before doing so, we ask you to give us the chance to put things right through our [grievance process](/legal/grievance).',
      },

      { type: 'h2', text: 'Grievance Officer', id: 'grievance' },
      {
        type: 'p',
        text: `You can contact ${grievanceContact}. We acknowledge every complaint within 48 hours with a reference number, and resolve it within one month of receiving it. Quote the reference number by email or phone to find out where your complaint stands.`,
      },

      { type: 'h2', text: 'Changes to these terms', id: 'changes' },
      {
        type: 'p',
        text: 'We may update these terms from time to time. The terms in force when you place an order apply to that order, and the date on this page shows when they last changed.',
      },
    ],
  }

  /* ------------------------------------------------------------------------------------------ */

  const privacyPage: ContentPage = {
    slug: 'privacy',
    href: '/legal/privacy',
    section: 'legal',
    title: 'Privacy policy',
    description: `What personal data ${f.name} collects and why, who we share it with, how long we keep it, and your rights under the Digital Personal Data Protection Act, 2023.`,
    intro:
      'This policy explains, item by item, what personal data we collect when you shop with us, why we need it, who we share it with, how long we keep it, and the rights you have over it under the Digital Personal Data Protection Act, 2023 and the rules made under it.',
    updated: UPDATED,
    blocks: [
      { type: 'h2', text: 'Who we are', id: 'who' },
      {
        type: 'p',
        text: `${f.legalName}, ${f.registeredOffice}, decides how and why your personal data is used, and is its data fiduciary under the Act. Our Grievance Officer, ${f.grievanceName}, answers questions about how we use your data and handles requests about it, at ${f.grievanceEmailLink} or ${f.grievancePhoneLink}.`,
      },
      {
        type: 'p',
        text: 'You can ask us for this policy in Hindi or in any other language of the Eighth Schedule to the Constitution of India, and we send it to you.',
      },

      { type: 'h2', text: 'What we collect', id: 'collect' },
      {
        type: 'list',
        items: [
          'Contact details: your name, mobile number and email address.',
          'Delivery and billing addresses, with a business’s name if you give one as the billing address, and your GSTIN if you add it.',
          'Your orders, returns and exchanges, with any reasons and notes on fit you give us.',
          'Payment details: the method you used, the last four digits of a card or your UPI ID, and the transaction reference. Your bank and our payment partner handle your full card number; we never see it.',
          'For a cash on delivery refund, the UPI ID or bank account you give us to receive it.',
          'Messages you send us by phone, on WhatsApp or by email.',
          'Your wishlist and bag, and any request to be told when a sold-out size is back.',
          'Technical data: your IP address, browser and device type, and the times you visit, which we use to keep the site and your account secure.',
        ],
      },
      {
        type: 'p',
        text: 'We do not knowingly collect personal data from anyone under 18, and we do not track or profile children.',
      },

      { type: 'h2', text: 'Why we use it', id: 'purposes' },
      {
        type: 'table',
        caption: 'How we use your personal data',
        head: ['Purpose', 'Data we use', 'Basis'],
        rows: [
          ['Taking, delivering and invoicing your order, and checking that payments are genuine', 'Contact details, addresses, order and payment details', 'You give it to us for this purpose'],
          ['Order, delivery and return updates by email and SMS', 'Name, mobile number, email address', 'You give it to us for this purpose'],
          ['Order updates on WhatsApp', 'Name, mobile number', 'Your consent'],
          ['Signing you in and keeping your account secure', 'Mobile number, email address, technical data', 'You give it to us for this purpose'],
          ['Returns, exchanges and refunds', 'Order details, payment details, the account for a cash on delivery refund', 'You give it to us for this purpose'],
          ['Telling you when a sold-out size is back', 'Email address or mobile number', 'You give it to us for this purpose'],
          ['Answering your questions and complaints', 'Contact details and messages', 'You give it to us for this purpose'],
          ['Our monthly email about new shirts', 'Email address', 'Your consent'],
          ['Keeping tax and accounting records', 'Invoices and payment records', 'Required by law'],
        ],
      },
      {
        type: 'p',
        text: 'Where we rely on your consent, we ask for it clearly and separately, never with a box ticked in advance, and tell you what it covers. We use your data only for the purposes listed here. We do not sell it, and we do not use it for advertising on other websites.',
      },

      { type: 'h2', text: 'Your consent, and withdrawing it', id: 'consent' },
      {
        type: 'p',
        text: 'You can withdraw your consent at any time, as easily as you gave it: use the unsubscribe link in any email from us, reply STOP to any WhatsApp message from us, change your choices in [your account](/account), or write to us. Withdrawing consent stops that use from then on. It does not affect what we did before, or your orders. Once consent managers registered with the Data Protection Board of India are available, you may also give, manage and withdraw your consent through one.',
      },

      { type: 'h2', text: 'Who we share it with', id: 'sharing' },
      {
        type: 'p',
        text: 'We share only what each needs to do its job, under contracts that require it to protect your data and use it only on our instructions:',
      },
      {
        type: 'list',
        items: [
          `${f.carrier}, to collect and deliver parcels and returns: your name, address and mobile number.`,
          'Our payment partner and your bank, to take payments and make refunds.',
          'The providers that send our emails, SMS and WhatsApp messages.',
          'The providers that host our website and store our data.',
          'Our accountants and auditors, for our tax and company records.',
          'Government authorities, courts and regulators, where the law requires it.',
        ],
      },

      { type: 'h2', text: 'Data stored outside India', id: 'transfers' },
      {
        type: 'p',
        text: 'Some of our service providers store data on servers outside India. We transfer personal data abroad only as the Act allows, and never to a country to which the Government of India has restricted transfers.',
      },

      { type: 'h2', text: 'How long we keep it', id: 'retention' },
      {
        type: 'table',
        caption: 'How long we keep your personal data',
        head: ['Data', 'How long we keep it'],
        rows: [
          ['Your account', `Until you ask us to close it. If you have not signed in or ordered for ${f.inactiveAccountYears} years, we delete it, after giving you 48 hours’ notice.`],
          ['Orders, invoices and payment records', '8 years from the end of the financial year, as company and tax law require'],
          ['Returns and exchanges', '3 years after the return is completed'],
          ['Messages with customer care', '2 years'],
          ['Marketing consent', 'Until you withdraw it. We then keep a note that you have opted out, so that we do not contact you again.'],
          ['Security and access logs', '1 year, as the rules require'],
        ],
      },
      { type: 'p', text: 'When we no longer need data, we delete it or remove anything that identifies you.' },

      { type: 'h2', text: 'Keeping it safe', id: 'security' },
      {
        type: 'p',
        text: 'Your data travels over encrypted connections and is stored with access limited to the people who need it, and every change our staff make to an order or an account is recorded. Sign-in codes expire after 10 minutes. We keep your password, and the code that keeps you signed in, only in a form that cannot be turned back into the original. If a breach affects your data, we tell you and the Data Protection Board of India without delay, as the Act requires: what happened, what it may mean for you, what we are doing about it and what you can do.',
      },

      { type: 'h2', text: 'Your rights', id: 'rights' },
      { type: 'p', text: 'Under the Act you have the right to:' },
      {
        type: 'list',
        items: [
          'Ask for a summary of the personal data we hold about you, what we do with it, and who we have shared it with.',
          'Have data that is inaccurate or incomplete corrected, completed or updated.',
          'Have your data erased once it is no longer needed for the purpose you gave it for, unless the law requires us to keep it.',
          'Withdraw any consent you have given.',
          'Have a grievance about your data answered by us.',
          'Nominate someone to exercise these rights on your behalf if you die or are unable to.',
        ],
      },
      {
        type: 'p',
        text: `You can correct most details yourself in [your account](/account). For anything else, write to ${f.grievanceEmailLink} or call ${f.grievancePhoneLink}, giving the mobile number or email address on your account. We may ask you to confirm it is you with a one-time code before we act. We acknowledge requests within 48 hours and respond within one month.`,
      },
      {
        type: 'p',
        text: 'If you are not satisfied with our response, you can complain to the Data Protection Board of India once you have used our grievance process. The Board takes complaints online, through its portal and its mobile app, and you can follow your complaint there. The Act also asks you to give accurate details and not to impersonate anyone when you use these rights.',
      },

      { type: 'h2', text: 'Cookies', id: 'cookies' },
      {
        type: 'p',
        text: 'We use one cookie, needed for the site to work: it keeps your bag, wishlist and sign-in. We do not use advertising or analytics cookies. Our [cookie page](/legal/cookies) gives the details.',
      },

      { type: 'h2', text: 'Changes to this policy', id: 'changes' },
      {
        type: 'p',
        text: 'If we change this policy in a way that affects how we use your data, we email you before the change takes effect, and ask for your consent again where it is needed.',
      },
    ],
  }

  /* ------------------------------------------------------------------------------------------ */

  const cookiesPage: ContentPage = {
    slug: 'cookies',
    href: '/legal/cookies',
    section: 'legal',
    title: 'Cookies',
    description: `${f.name} uses only the cookie the site needs to work, for your bag and sign-in. No advertising or analytics cookies.`,
    intro: 'We use only the cookie the site needs to work. We do not use advertising or analytics cookies, so there is nothing to switch on or off.',
    updated: UPDATED,
    blocks: [
      { type: 'h2', text: 'The cookie we use', id: 'essential' },
      {
        type: 'table',
        caption: 'Cookies set by this website',
        head: ['Cookie', 'What it does', 'How long it lasts'],
        rows: [[f.sessionCookie, 'Keeps your bag, wishlist and sign-in as you move between pages, and keeps checkout secure.', '90 days']],
      },
      {
        type: 'p',
        text: 'It is needed for the site to work, so it is always on. It is set by us alone, holds no personal details, and is not used to follow you around other websites.',
      },

      { type: 'h2', text: 'Storage in your browser', id: 'storage' },
      {
        type: 'p',
        text: `When you check delivery to a PIN code, we remember it in your browser’s own storage, under ${store.storageKeys.pin}, so that delivery dates and checkout can use it again. It stays on your device until you clear it.`,
      },

      { type: 'h2', text: 'Optional cookies', id: 'optional' },
      {
        type: 'p',
        text: 'We do not use any at present. If we add analytics or other optional cookies, we will ask for your consent before setting them, and you will be able to change your choice on this page at any time.',
      },

      { type: 'h2', text: 'Payments and WhatsApp', id: 'others' },
      {
        type: 'p',
        text: 'When you pay, our payment partner and your bank may set their own cookies on their pages to protect the payment. A WhatsApp chat opens in WhatsApp, under its own privacy terms.',
      },

      { type: 'h2', text: 'Removing cookies', id: 'removing' },
      {
        type: 'p',
        text: 'You can delete cookies in your browser settings at any time. You will then be signed out, and a bag or wishlist you filled without signing in will be emptied. Your orders, and the bag and wishlist in your account, are kept and will be there when you sign in again.',
      },
      { type: 'p', text: 'Our [privacy policy](/legal/privacy) explains how we use personal data.' },
    ],
  }

  /* ------------------------------------------------------------------------------------------ */

  const accessibilityPage: ContentPage = {
    slug: 'accessibility',
    href: '/legal/accessibility',
    section: 'legal',
    title: 'Accessibility statement',
    description: 'We aim to meet WCAG 2.2 at level AA. What we do to make the site accessible, its known limits, and how to tell us about a barrier.',
    intro: 'We want everyone to be able to shop with us comfortably, whatever device or assistive technology they use.',
    updated: UPDATED,
    blocks: [
      { type: 'h2', text: 'Our standard', id: 'standard' },
      {
        type: 'p',
        text: 'We aim to meet the Web Content Accessibility Guidelines (WCAG) 2.2 at level AA across the site. We design for it as we build, and check new pages with automated accessibility tests, with a keyboard alone, and on small screens and at high zoom.',
      },

      { type: 'h2', text: 'What this means for you', id: 'features' },
      {
        type: 'list',
        items: [
          'Every page can be used with a keyboard alone, with a clear outline showing where you are.',
          'Text and controls meet the AA contrast standard, and colour is never the only way information is given: a size that has sold out says Sold out, and a reduced price is followed by the word “was” and the earlier price.',
          'Every form field has a visible label, and mistakes are explained in words and announced to screen readers.',
          'Pictures have text descriptions, and the care symbols on our labels are also written out.',
          'Pages reflow to a single column on small screens and at high zoom, without sideways scrolling.',
          'Links and controls are at least 44 pixels high on touch screens.',
          'Movement is kept to a minimum and switched off when your device asks for reduced motion, and picture galleries never move on their own.',
        ],
      },

      { type: 'h2', text: 'Known limitations', id: 'limitations' },
      {
        type: 'p',
        text: `Some payment steps take place on pages run by your bank, your UPI app or our payment partner, which we do not control. If you have difficulty paying, call us on ${f.phoneLink} and we will help.`,
      },

      { type: 'h2', text: 'Tell us about a barrier', id: 'report' },
      {
        type: 'p',
        text: `If anything on the site is difficult to use, please tell us. Email ${f.emailLink} with “Accessibility” in the subject, call ${f.phoneLink}, or message us on ${whatsapp('WhatsApp')}. Let us know the page, what you were trying to do, and the device and any assistive technology you use. We reply within ${f.accessibilityReplyDays} working days and tell you what we will do about it.`,
      },
      {
        type: 'p',
        text: 'We can also send any of our policies as plain text, or read them to you over the phone.',
      },
    ],
  }

  /* ------------------------------------------------------------------------------------------ */

  const grievancePage: ContentPage = {
    slug: 'grievance',
    href: '/legal/grievance',
    section: 'legal',
    title: 'Grievance redressal',
    description: `How to raise a complaint with our Grievance Officer, ${f.grievanceName}. We acknowledge it within 48 hours and resolve it within one month.`,
    intro: 'If something has gone wrong and we have not put it right, you can raise a complaint with our Grievance Officer. This page explains how, and how long each step takes.',
    updated: UPDATED,
    blocks: [
      { type: 'h2', text: 'Grievance Officer', id: 'officer' },
      {
        type: 'dl',
        items: [
          { term: 'Name', text: f.grievanceName },
          { term: 'Designation', text: 'Grievance Officer' },
          { term: 'Email', text: f.grievanceEmailLink },
          { term: 'Phone', text: `${f.grievancePhoneLink}, ${f.hours}` },
          { term: 'Post', text: `${f.legalName}, ${f.registeredOffice}` },
        ],
      },

      { type: 'h2', text: 'How to raise a complaint', id: 'how' },
      {
        type: 'list',
        ordered: true,
        items: [
          'Write to the Grievance Officer by email or post, or call. Please give your name, mobile number and order number if you have one, tell us what went wrong, and what you would like us to do.',
          'We acknowledge your complaint within 48 hours, give you a reference number and send you a copy of your complaint as we recorded it.',
          'We resolve it within one month of receiving it, and tell you in writing what we have done and why.',
        ],
      },
      {
        type: 'p',
        text: 'To find out where your complaint stands, quote its reference number to the Grievance Officer by email or phone, and we tell you.',
      },
      {
        type: 'p',
        text: 'Questions about an order, a delivery or a return are usually answered fastest by [customer care](/help/contact), who can also pass your complaint to the Grievance Officer.',
      },

      { type: 'h2', text: 'What this covers', id: 'scope' },
      {
        type: 'p',
        text: 'Any complaint about an order, a payment, delivery, a return, an exchange or a refund, the shirts we sell, or the way we handle your personal data. We follow the Consumer Protection (E-Commerce) Rules, 2020 and the Digital Personal Data Protection Act, 2023.',
      },

      { type: 'h2', text: 'If you are not satisfied', id: 'escalation' },
      {
        type: 'p',
        text: `You can contact the National Consumer Helpline on [1915](tel:1915) or [1800-11-4000](${telHref('1800-11-4000')}), or at [consumerhelpline.gov.in](https://consumerhelpline.gov.in), or file a complaint with a consumer commission online through [e-Jagriti](https://e-jagriti.gov.in). For a complaint about your personal data, once our process is complete you can approach the Data Protection Board of India.`,
      },

      { type: 'h2', text: 'Seller details', id: 'seller' },
      {
        type: 'dl',
        items: [
          { term: 'Seller', text: f.legalName },
          { term: 'Registered office', text: f.registeredOffice },
          { term: 'GSTIN', text: f.gstin },
          { term: 'Customer care', text: `${f.phoneLink} and ${f.emailLink}, ${f.hours}` },
        ],
      },
    ],
  }

  return [termsPage, privacyPage, cookiesPage, accessibilityPage, grievancePage]
}

export const legalPages: ContentPage[] = legalPagesWith(startingFacts)

export function getLegalPage(slug: string): ContentPage | undefined {
  return legalPages.find((p) => p.slug === slug)
}
