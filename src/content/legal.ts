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

import { keptFor, keptForDays } from '@/lib/retention'
import { startingFacts, type FactValues } from '@/lib/site/facts'
import { store } from '@/theme/store'
import { telHref } from '@/lib/site/telephone'
import type { ContentPage, IsoDate } from './types'

/** When the pages last changed: on the 22nd every one took the shop's new name and addresses and its professional wording (design/brand/voice.md), and the terms the words on sale prices, discounts and customer reviews; on the 23rd, refund times by payment method and the personal data kept. */
const UPDATED: IsoDate = '2026-12-26'

/** The legal pages, with each fact's value from `f` (src/lib/site/facts.ts). */
export function legalPagesWith(f: FactValues): ContentPage[] {
  const whatsapp = (label: string) => `[${label}](${f.whatsappHref})`

  const grievanceContact = `our Grievance Officer, ${f.grievanceName}, by email at ${f.grievanceEmailLink}, by phone on ${f.grievancePhoneLink}, or by post at ${f.legalName}, ${f.registeredOffice}`

  /* ------------------------------------------------------------------------------------------ */

  const termsPage: ContentPage = {
    slug: 'terms',
    href: '/legal/terms',
    section: 'legal',
    title: 'Terms of sale',
    description: `Terms of sale for orders placed with ${f.name}, covering prices and GST, payment, delivery, returns, exchanges, refunds and complaints.`,
    intro: `These terms apply to every order you place with ${f.legalName} on this website. Please read them before placing an order. Nothing in these terms affects your rights under the Consumer Protection Act, 2019.`,
    updated: UPDATED,
    blocks: [
      { type: 'h2', text: 'About us', id: 'about-us' },
      {
        type: 'p',
        text: `This website is operated by ${f.legalName}, a company registered in India, with its registered office at ${f.registeredOffice}. Our GSTIN is ${f.gstin}. ${f.clothingMade} In these terms, “we”, “us” and “our” refer to ${f.legalName}, and “you” refers to the person placing the order.`,
      },
      {
        type: 'p',
        text: `You can contact customer care by phone on ${f.phoneLink}, on ${whatsapp('WhatsApp')} or by email at ${f.emailLink}. Our customer care team is available ${f.hours}.`,
      },

      { type: 'h2', text: 'Prices and GST', id: 'prices' },
      {
        type: 'p',
        text: `All prices are in Indian rupees and include GST. The price on a product page is the maximum retail price (MRP), inclusive of all taxes, and is the price you pay unless the item has a sale price. The “was” price beside a sale price is the lowest price at which we offered the item in the 30 days before the reduction. The MRP is stated under Product details. Standard delivery is ${f.deliveryCharges}. Any delivery charge or payment fee is shown separately at checkout, includes GST and is taxed at the same rate as the goods.`,
      },
      {
        type: 'p',
        text: `GST on clothing is ${f.clothingGst}. Your order summary shows the GST included in the total, and your GST invoice gives the full breakdown.`,
      },
      {
        type: 'p',
        text: 'If we have shown an incorrect price, we will notify you before your order is dispatched, and you may confirm the order at the correct price or cancel it for a full refund.',
      },

      { type: 'h2', text: 'Discount codes and offers', id: 'offers' },
      {
        type: 'p',
        text: 'Some discounts apply automatically in your bag, and others require a code, which you can enter in your bag or at checkout. Only one discount can be applied to each order. If more than one is available, we apply the one that saves you the most. Unless we state otherwise, discounts do not apply to sale items, delivery charges or the cash on delivery fee, and cannot be exchanged for cash. Any conditions, such as a minimum order value, an end date or one use per customer, are shown with the discount or when you enter the code.',
      },
      {
        type: 'p',
        text: 'If you return an item bought with a discount, we refund the amount you paid for it after the discount.',
      },

      { type: 'h2', text: 'GST invoices', id: 'invoices' },
      {
        type: 'p',
        text: `We issue a GST invoice for every order when it is dispatched, and you can download it from [Orders & returns](/account). ${f.businessInvoice}`,
      },

      { type: 'h2', text: 'Your order', id: 'orders' },
      {
        type: 'p',
        text: 'You must be at least 18 years old to place an order. After you place an order, we send you a confirmation by email. The confirmation acknowledges that we have received your order. The contract of sale between you and us is formed when we dispatch the order.',
      },
      {
        type: 'p',
        text: `We may decline or cancel an order before it is dispatched if an item is no longer available, if a price or description was shown in error, if we cannot deliver to the address given, or if we have reason to believe that a payment is not authorised. If we do so, we will notify you and refund any payment in full, ${f.refundTimes}, and you will not be charged for the cancellation.`,
      },
      {
        type: 'p',
        text: 'We sell to individual customers, for personal use and as gifts. We may limit the quantity of any item in a single order.',
      },

      { type: 'h2', text: 'Cancelling an order', id: 'cancelling' },
      {
        type: 'p',
        text: `You may cancel an order free of charge until it is dispatched, usually ${f.dispatchTime}. ${f.howToCancel} A cancelled order is refunded in full, including any delivery charge. Once an order has been dispatched, you may refuse the delivery or return the order under our returns policy.`,
      },

      { type: 'h2', text: 'Payment', id: 'payment' },
      { type: 'p', text: 'We accept the following payment methods:' },
      {
        type: 'list',
        items: [
          { text: `UPI, on orders up to ${f.upiMax}`, offered: 'upi' },
          { text: f.cardsListed, offered: 'card' },
          { text: 'Net banking with all major Indian banks', offered: 'netbanking' },
          { text: f.cashOnDeliveryListed, offered: 'cod' },
        ],
      },
      {
        type: 'p',
        text: 'Payments are processed by our payment partner, a payment aggregator authorised by the Reserve Bank of India. Each payment is taken once, for a single order. We do not take recurring payments.',
      },
      {
        type: 'p',
        text: 'Card payments are confirmed with a one-time password from your bank, and we never see or store your full card number. If you dispute a card payment with your bank, please also inform us, so that we can help to resolve the matter.',
        offered: 'card',
      },
      {
        type: 'p',
        text: `If a payment fails but your account has been debited, your bank will reverse the amount within ${f.refundWindow}. An order paid for online is placed only once payment has been confirmed.`,
      },

      { type: 'h2', text: 'Delivery', id: 'delivery' },
      {
        type: 'p',
        text: `We deliver within India only. Standard delivery is ${f.deliveryCharges}. Orders are dispatched ${f.dispatchTime}, and the delivery date for your PIN code is shown at checkout. If your order is going to arrive later than this date, we will notify you. Our [Delivery](/help/delivery) page gives further details.`,
      },
      {
        type: 'p',
        text: 'If your order arrives later than the date we gave you, for a reason within our control, you may return it for a full refund, including any delivery charge. Please inform customer care when you request the return.',
      },
      {
        type: 'p',
        text: `${f.deliveryCodeSent} The courier hands over the parcel when you provide this code.`,
        offered: 'deliveryCode',
      },
      {
        type: 'p',
        text: 'You are responsible for the items from the time they are delivered to you, or to a person you have authorised, at the delivery address. Ownership of the items passes to you once we have received payment in full.',
      },

      { type: 'h2', text: 'Returns and exchanges', id: 'returns' },
      {
        type: 'p',
        text: `You may return an item within ${f.returnDays} days of delivery, with ${f.doorstepPickup} where available, provided that the item is unworn, unwashed and unaltered, with its tags attached and in its original bag. Items that have been worn, washed or altered cannot be returned unless they are faulty. Our [Returns & exchanges](/help/returns) page sets out the full policy, which forms part of these terms.`,
      },
      {
        type: 'p',
        text: 'You may also exchange an item for the same item in another size, and delivery of the new size is free of charge.',
        offered: 'exchanges',
      },
      {
        type: 'p',
        text: `Some items ${f.limitedReturns}. This is stated on the product page, in your bag and at checkout, before you place your order. You can still return these items if they are faulty, delivered late or not what you ordered.`,
        offered: 'returnLimits',
      },
      {
        type: 'p',
        text: `Where doorstep pickup is not available for your PIN code, you may return the item by tracked courier to ${f.returnAddress}. ${f.courierCharge}`,
        offered: 'pickup',
      },
      {
        type: 'p',
        text: `Please request the return in your account, or from customer care if you checked out as a guest, and send the item by tracked courier to ${f.returnAddress}, with your return number inside the parcel. ${f.courierCharge}`,
        offered: 'customerSends',
      },

      { type: 'h2', text: 'Refunds', id: 'refunds' },
      {
        type: 'p',
        text: `We check returned items within ${f.returnCheckDays} working days of receiving them, and then issue the refund to your original payment method, not as store credit. Counted from the day we receive the item, the refund reaches you ${f.refundTimes}, depending on your bank. Refunds for cash on delivery orders are made to a UPI ID or bank account in your name.`,
      },
      {
        type: 'p',
        text: 'The refund for a return is the amount you paid for the items returned. Any delivery charge and cash on delivery fee are not refunded on a return, unless the item is damaged, faulty, not as described or not what you ordered, or the order arrived late for a reason within our control.',
      },
      {
        type: 'p',
        text: `A fee of ${f.returnFee} is deducted from the refund for each return. The fee does not apply if an item is faulty, not as described, delivered late or not what you ordered.`,
        offered: 'returnFee',
      },

      { type: 'h2', text: 'Faulty, damaged or incorrect items', id: 'faults' },
      {
        type: 'p',
        text: `If an item arrives damaged or faulty, is not as described, or is not what you ordered, please notify us within ${f.damageReportHours} hours of delivery. We will collect it and either replace it or refund you in full, including any delivery charge and cash on delivery fee.`,
        offered: 'pickup',
      },
      {
        type: 'p',
        text: `If an item arrives damaged or faulty, is not as described, or is not what you ordered, please notify us within ${f.damageReportHours} hours of delivery. We will either replace it or refund you in full, including any delivery charge and cash on delivery fee. If you send the item back to us, we will reimburse the courier charge in full.`,
        offered: 'customerSends',
      },
      {
        type: 'p',
        text: `If a manufacturing defect appears within ${f.faultMonths} months of delivery, we will replace the item or refund you. This does not cover normal wear and tear, accidental damage or damage caused by not following the care label. Your rights under the Consumer Protection Act, 2019 are not affected.`,
      },

      { type: 'h2', text: 'Product information', id: 'products' },
      {
        type: 'p',
        text: 'We describe our products as accurately as we can. The images of our products and fabrics are illustrations, prepared to match each colour. Colours may also appear slightly different from one screen to another. Cotton and linen fabrics vary slightly from one batch to the next, and the measurements of an item may differ from those listed by up to 1 cm.',
      },
      {
        type: 'p',
        text: 'As required by the Legal Metrology (Packaged Commodities) Rules, 2011, every product page states the generic name of the goods, the name and address of the manufacturer, the country of origin, the MRP inclusive of all taxes, the net quantity, the sizes, the month and year of manufacture and our customer care contact details.',
      },

      { type: 'h2', text: 'Our responsibility to you', id: 'liability' },
      {
        type: 'p',
        text: 'We are responsible for loss or damage you suffer that is a foreseeable result of our breach of these terms or our failure to use reasonable care and skill. We are not responsible for loss that was not foreseeable when you placed your order. Our products are sold for personal use, and we are not responsible for business losses. Nothing in these terms limits our responsibility where the law does not allow it to be limited.',
      },

      { type: 'h2', text: 'Events outside our control', id: 'events' },
      {
        type: 'p',
        text: 'We are not responsible for delays or failures caused by events outside our reasonable control, such as floods, severe weather, strikes, epidemics or disruption to courier networks. If such an event affects your order, we will notify you, and you may cancel the order for a full refund.',
      },

      { type: 'h2', text: 'Your account', id: 'account' },
      {
        type: 'p',
        text: 'You sign in to your account with a one-time code that we send to you. Please do not share this code with anyone. We will never ask you for a sign-in code, a UPI PIN or a card one-time password by phone, on WhatsApp or by email.',
      },

      { type: 'h2', text: 'Website content', id: 'content' },
      {
        type: 'p',
        text: 'The text, images and designs on this website are owned by us or by our licensors, and may not be copied for commercial use without permission. Photographs and typefaces are credited on our [Credits](/credits) page.',
      },

      { type: 'h2', text: 'Customer reviews', id: 'reviews', offered: 'reviews' },
      {
        type: 'p',
        text: 'Only customers who have bought an item from us and received it can review it. We check each review before publishing it, and we publish every review that follows these guidelines, whatever its rating.',
        offered: 'reviews',
      },
      {
        type: 'p',
        text: 'A review should be about the item, in your own words and based on your own use of it. We do not publish reviews that contain personal information, offensive language, advertising or links, or that are not about the item. If we do not publish your review, we tell you why in your account, and you can change it and submit it again.',
        offered: 'reviews',
      },
      {
        type: 'p',
        text: 'We do not edit reviews. You can change or remove your review at any time in [Orders & returns](/account). By submitting a review, you allow us to show it on this website with your first name, the initial of your surname and your city.',
        offered: 'reviews',
      },

      { type: 'h2', text: 'Governing law and disputes', id: 'law' },
      {
        type: 'p',
        text: 'These terms are governed by the laws of India. Subject to the next paragraph, the courts at Mumbai have exclusive jurisdiction over any dispute arising from these terms.',
      },
      {
        type: 'p',
        text: 'This does not limit your right to file a complaint with a consumer commission under the Consumer Protection Act, 2019, including the commission where you live or work. Before you do so, please give us the opportunity to resolve the matter through our [grievance process](/legal/grievance).',
      },

      { type: 'h2', text: 'Grievance Officer', id: 'grievance' },
      {
        type: 'p',
        text: `You can contact ${grievanceContact}. We acknowledge every complaint within 48 hours with a reference number, and resolve it within one month of receiving it. To check the status of your complaint, please quote the reference number by email or phone.`,
      },

      { type: 'h2', text: 'Changes to these terms', id: 'changes' },
      {
        type: 'p',
        text: 'We may update these terms from time to time. The terms in force when you place an order apply to that order. The date on this page shows when the terms were last updated.',
      },
    ],
  }

  /* ------------------------------------------------------------------------------------------ */

  const privacyPage: ContentPage = {
    slug: 'privacy',
    href: '/legal/privacy',
    section: 'legal',
    title: 'Privacy policy',
    description: `How ${f.name} collects, uses, shares and retains personal data, and your rights under the Digital Personal Data Protection Act, 2023.`,
    intro:
      'This policy gives an itemised description of the personal data we collect when you shop with us, and explains why we need it, who we share it with, how long we keep it, and your rights under the Digital Personal Data Protection Act, 2023 (“the Act”) and the rules made under it.',
    updated: UPDATED,
    blocks: [
      { type: 'h2', text: 'Who we are', id: 'who' },
      {
        type: 'p',
        text: `In this policy, “we”, “us” and “our” refer to ${f.legalName}, with its registered office at ${f.registeredOffice}. We determine how and why your personal data is used, and are the Data Fiduciary for that data under the Act. Our Grievance Officer, ${f.grievanceName}, answers questions about how we use your personal data and handles requests about it. You can contact the Grievance Officer by email at ${f.grievanceEmailLink} or by phone on ${f.grievancePhoneLink}.`,
      },
      {
        type: 'p',
        text: 'On request, we will send you this policy in Hindi or any other language listed in the Eighth Schedule to the Constitution of India.',
      },

      { type: 'h2', text: 'Personal data we collect', id: 'collect' },
      {
        type: 'list',
        items: [
          'Contact details: your name, mobile number and email address.',
          'Addresses: your delivery and billing addresses, including a business name if you provide one for billing, any delivery instructions you give us, and your GSTIN if you provide it.',
          'Order details: your orders, returns and exchanges, including any reasons and comments on fit that you give us.',
          'Payment details: the payment method you used, the last four digits of your card or your UPI ID, and the transaction reference. Your full card number is handled by your bank and our payment partner, and we never see it.',
          'Refund details: the UPI ID or bank account you give us to receive a cash on delivery refund or the reimbursement of a courier charge.',
          'Messages: what you tell us by phone, and the messages you send us on WhatsApp or by email.',
          'Reviews: the reviews you write of items you have bought.',
          'Bag and wishlist: the items you have added.',
          { text: 'Notification requests: the sold-out sizes you have asked to be notified about.', offered: 'notify' },
          'Technical data: your IP address, browser and device type, and the times of your visits, which we use to keep the website and your account secure.',
        ],
      },
      {
        type: 'p',
        text: 'We do not knowingly collect personal data from anyone under the age of 18, and we do not track or profile children.',
      },

      { type: 'h2', text: 'How we use your data', id: 'purposes' },
      {
        type: 'table',
        caption: 'Purposes for which we use your personal data',
        head: ['Purpose', 'Data used', 'Legal basis'],
        rows: [
          ['Processing, delivering and invoicing your order, and verifying that payments are genuine', 'Contact details, addresses, order details and payment details', 'Provided by you for this purpose'],
          ['Saving your bag and wishlist', 'Bag and wishlist', 'Provided by you for this purpose'],
          ['Sending order, delivery and return updates', 'Name, mobile number and email address', 'Provided by you for this purpose'],
          ['Sending order updates on WhatsApp', 'Name and mobile number', 'Your consent'],
          ['Signing you in and keeping your account secure', 'Mobile number, email address and technical data', 'Provided by you for this purpose'],
          ['Processing returns, exchanges and refunds', 'Order details, payment details and refund details', 'Provided by you for this purpose'],
          { cells: ['Notifying you when a sold-out size is back in stock', 'Email address or mobile number', 'Provided by you for this purpose'], offered: 'notify' },
          ['Responding to your questions and complaints', 'Contact details and messages', 'Provided by you for this purpose'],
          ['Publishing your reviews on the website', 'Reviews, your first name, the initial of your surname, your city, and the size and colour you bought', 'Provided by you for this purpose'],
          ['Sending our newsletter about new arrivals, collections and offers', 'Email address', 'Your consent'],
          ['Keeping tax and accounting records', 'Invoices and payment records', 'Required by law'],
        ],
      },
      {
        type: 'p',
        text: 'Where we rely on your consent, we ask for it clearly and separately, never with a pre-ticked box, and explain what it covers. We use your personal data only for the purposes listed above. We do not sell it, and we do not use it for advertising on other websites.',
      },

      { type: 'h2', text: 'Withdrawing your consent', id: 'consent' },
      {
        type: 'p',
        text: 'You may withdraw your consent at any time, as easily as you gave it, by using the unsubscribe link in any marketing email from us, changing your message preferences in [your account](/account) or writing to us. Once you withdraw your consent, we will stop using your personal data for that purpose. This does not affect our use of the data before that time, or your orders. When Consent Managers registered with the Data Protection Board of India become available, you may also give, manage and withdraw your consent through one of them.',
      },

      { type: 'h2', text: 'Sharing your data', id: 'sharing' },
      {
        type: 'p',
        text: 'We share only the personal data that each recipient needs to perform its role, under contracts that require it to protect the data and to use it only on our instructions:',
      },
      {
        type: 'list',
        items: [
          `${f.couriers}, to deliver orders and collect returns: your name, address and mobile number.`,
          'Our payment partner and your bank, to process payments and refunds.',
          'The service providers that send messages on our behalf.',
          'The service providers that host our website and store our data.',
          'Our accountants and auditors, for our tax and company records.',
          'Government authorities, courts and regulators, where required by law.',
        ],
      },

      { type: 'h2', text: 'Data stored outside India', id: 'transfers' },
      {
        type: 'p',
        text: 'Some of our service providers store data on servers outside India. We transfer personal data outside India only as permitted by the Act, and never to a country to which the Government of India has restricted transfers.',
      },

      { type: 'h2', text: 'Data retention', id: 'retention' },
      {
        type: 'table',
        caption: 'How long we keep your personal data',
        head: ['Data', 'Retention period'],
        rows: [
          ['Your account', `Until you ask us to close it. If you have not signed in or placed an order for ${f.inactiveAccountYears} years, we delete the account after giving you 48 hours’ notice.`],
          ['Orders, invoices and payment records', '8 years from the end of the financial year, as required by company and tax law'],
          ['Returns and exchanges', `${keptFor('returns')} after the return is completed`],
          ['Complaints and our answers', `${keptFor('complaints')} after we have answered them`],
          ['Messages with customer care', keptFor('messages')],
          { cells: ['Notification requests', `${keptForDays('notifyRequests')} after we have notified you, or ${keptFor('notifyRequests')} after your request if the size has not returned`], offered: 'notify' },
          ['Reviews', 'Until you remove them or we close your account'],
          ['Marketing consent', 'Until you withdraw it. We may then keep a record that you have opted out, so that we do not contact you again.'],
          ['Security and access logs', `${keptFor('accessLog')}, as required by the rules made under the Act`],
        ],
      },
      { type: 'p', text: 'When personal data is no longer needed, we delete it or remove all information that identifies you.' },

      { type: 'h2', text: 'Data security', id: 'security' },
      {
        type: 'p',
        text: 'Your personal data is sent over encrypted connections and stored with access limited to the people who need it, and every change our staff make to an order or an account is recorded. Sign-in codes expire after 10 minutes. The identifier that keeps you signed in is stored only in a form that cannot be converted back to the original. If a breach affects your personal data, we will notify you and the Data Protection Board of India without delay, as the Act requires, and explain what happened, the likely consequences for you, the measures we are taking and the steps you can take.',
      },

      { type: 'h2', text: 'Your rights', id: 'rights' },
      { type: 'p', text: 'Under the Act, you have the right to:' },
      {
        type: 'list',
        items: [
          'Request a summary of the personal data we hold about you, how we use it and who we have shared it with.',
          'Have inaccurate or incomplete personal data corrected, completed or updated.',
          'Have your personal data erased once it is no longer needed for the purpose for which you provided it, unless the law requires us to keep it.',
          'Withdraw any consent you have given.',
          'Have a grievance about your personal data addressed by us.',
          'Nominate another person to exercise these rights on your behalf in the event of your death or incapacity.',
        ],
      },
      {
        type: 'p',
        text: `You can correct most of your details in [your account](/account). For any other request, please write to ${f.grievanceEmailLink} or call ${f.grievancePhoneLink}, quoting the mobile number or email address on your account. To confirm your identity, we may ask you to sign in to your account before we act on your request. We acknowledge requests within 48 hours and respond within one month.`,
      },
      {
        type: 'p',
        text: 'If you are not satisfied with our response, you may complain to the Data Protection Board of India once you have used our grievance process. The Board accepts complaints online, through its portal and its mobile app, where you can also track your complaint. When you exercise these rights, the Act requires you to give accurate details and not to impersonate anyone.',
      },

      { type: 'h2', text: 'Cookies', id: 'cookies' },
      {
        type: 'p',
        text: 'We use one essential cookie, which remembers your bag and wishlist and keeps you signed in. We do not use advertising or analytics cookies. Our [Cookies](/legal/cookies) page gives further details.',
      },

      { type: 'h2', text: 'Changes to this policy', id: 'changes' },
      {
        type: 'p',
        text: 'If we change this policy in a way that affects how we use your personal data, we will notify you by email before the change takes effect, and ask for your consent again where it is needed.',
      },
    ],
  }

  /* ------------------------------------------------------------------------------------------ */

  const cookiesPage: ContentPage = {
    slug: 'cookies',
    href: '/legal/cookies',
    section: 'legal',
    title: 'Cookies',
    description: `${f.name} uses one essential cookie for your bag, wishlist and sign-in, and does not use advertising or analytics cookies.`,
    intro: 'We use one essential cookie, which is required for this website to work. We do not use advertising or analytics cookies, so there are no cookie preferences to manage.',
    updated: UPDATED,
    blocks: [
      { type: 'h2', text: 'Essential cookie', id: 'essential' },
      {
        type: 'table',
        caption: 'Cookies set by this website',
        head: ['Cookie', 'Purpose', 'Duration'],
        rows: [[f.sessionCookie, 'Remembers your bag and wishlist, keeps you signed in and helps to keep checkout secure.', '90 days']],
      },
      {
        type: 'p',
        text: 'This cookie is required for the website to work, so it is always active. It is set only by us, contains no personal details and is not used to track you on other websites.',
      },

      { type: 'h2', text: 'Browser storage', id: 'storage' },
      {
        type: 'p',
        text: `When you check delivery for a PIN code, or enter a delivery address at checkout, the PIN code is saved in your browser’s local storage as ${store.storageKeys.pin}, so that it can be used again for delivery dates and at checkout. It remains on your device until you clear it.`,
      },
      {
        type: 'p',
        text: `As one page gives way to the next, the address you are going to, the confirmation on your screen and, at checkout, the details you have entered are held in your browser’s session storage as ${store.storageKeys.note}, so that nothing is lost if our website is updated at that moment. The entry remains on your device and is removed as soon as the next page of our website loads, or when you close the tab.`,
      },

      { type: 'h2', text: 'Optional cookies', id: 'optional' },
      {
        type: 'p',
        text: 'We do not currently use any optional cookies. If we introduce analytics or other optional cookies, we will ask for your consent before setting them, and you will be able to change your choice on this page at any time.',
      },

      { type: 'h2', text: 'Payments and WhatsApp', id: 'others' },
      {
        type: 'p',
        text: 'When you make a payment, our payment partner and your bank may set their own cookies on their pages to protect the payment. WhatsApp chats open in WhatsApp and are subject to its own privacy terms.',
      },

      { type: 'h2', text: 'Deleting cookies', id: 'removing' },
      {
        type: 'p',
        text: 'You can delete cookies in your browser settings at any time. You will then be signed out, and any bag or wishlist created without signing in will be emptied. Your orders, and the bag and wishlist in your account, are kept and will be available when you sign in again.',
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
    description: 'We aim to meet WCAG 2.2 at level AA. Read about the accessibility features of our website, its known limitations and how to report a problem.',
    intro: 'We want every customer to be able to shop with us comfortably, whatever device or assistive technology they use.',
    updated: UPDATED,
    blocks: [
      { type: 'h2', text: 'Accessibility standard', id: 'standard' },
      {
        type: 'p',
        text: 'We aim to meet the Web Content Accessibility Guidelines (WCAG) 2.2 at level AA across our website. Accessibility is part of how we design and build each page, and we check new pages with automated accessibility tests, with a keyboard alone, on small screens and at high zoom.',
      },

      { type: 'h2', text: 'Accessibility features', id: 'features' },
      {
        type: 'list',
        items: [
          'Every page can be used with a keyboard alone, and a clear outline shows your position on the page.',
          'Text and controls meet the AA contrast standard, and colour is never the only way information is given. For example, a sold-out size is marked “Sold out”, and a reduced price is followed by the word “was” and the earlier price.',
          'Every form field has a visible label, and errors are explained in words and announced to screen readers.',
          'Images have text descriptions, and the care symbols on our labels are also written out in words.',
          'Pages adjust to a single column on small screens and at high zoom, without horizontal scrolling.',
          'Links and controls are at least 44 pixels high on touch screens.',
          'Animation is kept to a minimum and is switched off when your device is set to reduce motion, and image galleries never move automatically.',
        ],
      },

      { type: 'h2', text: 'Known limitations', id: 'limitations' },
      {
        type: 'p',
        text: `Some payment steps take place on pages operated by your bank, your UPI app or our payment partner, which we do not control. If you have difficulty making a payment, please call customer care on ${f.phoneLink} for assistance.`,
      },

      { type: 'h2', text: 'Report an accessibility problem', id: 'report' },
      {
        type: 'p',
        text: `If you have difficulty using any part of our website, please contact us. You can email ${f.emailLink} with “Accessibility” in the subject line, call ${f.phoneLink} or message us on ${whatsapp('WhatsApp')}. Please tell us which page you were using, what you were trying to do, and the device and any assistive technology you use. We will send you a full reply within ${f.accessibilityReplyDays} working days, explaining the action we will take.`,
      },
      {
        type: 'p',
        text: 'On request, we can also send you any of our policies as plain text, or read them to you over the phone.',
      },
    ],
  }

  /* ------------------------------------------------------------------------------------------ */

  const grievancePage: ContentPage = {
    slug: 'grievance',
    href: '/legal/grievance',
    section: 'legal',
    title: 'Grievance redressal',
    description: `How to raise a complaint with our Grievance Officer, ${f.grievanceName}. We acknowledge complaints within 48 hours and resolve them within one month.`,
    intro: 'If we have not resolved a problem to your satisfaction, you may raise a complaint with our Grievance Officer. This page explains the process and how long each step takes.',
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
          { term: 'Postal address', text: `${f.legalName}, ${f.registeredOffice}` },
        ],
      },

      { type: 'h2', text: 'How to raise a complaint', id: 'how' },
      {
        type: 'list',
        ordered: true,
        items: [
          'Contact the Grievance Officer by email, post or phone. Please include your name and mobile number, your order number if you have one, the details of your complaint and the resolution you would like.',
          'We acknowledge your complaint within 48 hours, give you a reference number and send you a copy of your complaint as we recorded it.',
          'We resolve your complaint within one month of receiving it, and inform you in writing of the action we have taken and the reasons for it.',
        ],
      },
      {
        type: 'p',
        text: 'You can check the status of your complaint by contacting the Grievance Officer by email or phone and quoting its reference number.',
      },
      {
        type: 'p',
        text: '[Customer care](/help/contact) can usually answer questions about an order, a delivery or a return more quickly, and can also forward your complaint to the Grievance Officer.',
      },

      { type: 'h2', text: 'Complaints we handle', id: 'scope' },
      {
        type: 'p',
        text: 'You may raise a complaint about an order, a payment, a delivery, a return, an exchange or a refund, about the products we sell, or about the way we handle your personal data. We follow the Consumer Protection (E-Commerce) Rules, 2020 and the Digital Personal Data Protection Act, 2023.',
      },

      { type: 'h2', text: 'If you are not satisfied', id: 'escalation' },
      {
        type: 'p',
        text: `You may contact the National Consumer Helpline on [1915](tel:1915) or [1800-11-4000](${telHref('1800-11-4000')}), or at [consumerhelpline.gov.in](https://consumerhelpline.gov.in), or file a complaint with a consumer commission online through [e-Jagriti](https://e-jagriti.gov.in). For a complaint about your personal data, you may approach the Data Protection Board of India once our grievance process is complete.`,
      },

      { type: 'h2', text: 'Seller details', id: 'seller' },
      {
        type: 'dl',
        items: [
          { term: 'Seller', text: f.legalName },
          { term: 'Registered office', text: f.registeredOffice },
          { term: 'GSTIN', text: f.gstin },
          { term: 'Customer care', text: `${f.phoneLink} or ${f.emailLink}, ${f.hours}` },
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
