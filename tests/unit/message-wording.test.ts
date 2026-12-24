import { describe, expect, it } from 'vitest'
import { MESSAGE_ENDS, MESSAGE_WORDS } from '@/content/messages'
import { MESSAGE_TEMPLATES } from '@/lib/admin-messages'
import {
  compose,
  composeMessage,
  composeWords,
  detailDefinition,
  detailsFor,
  detailsToKeep,
  detailOptions,
  detailToken,
  endOptions,
  fieldsOf,
  isMessageOn,
  isReworded,
  MESSAGE_GROUPS,
  MESSAGE_KINDS,
  messageEnds,
  messageFieldLabel,
  messageKind,
  messagePartLabel,
  messagesNotInUse,
  messagesToCorrect,
  messageTextProblem,
  messageProblems,
  messagesChanged,
  messageSender,
  messageSettingsSchema,
  namesIn,
  smsLength,
  specialInWords,
  startingWords,
  withDetailNames,
  withMessage,
  wordsFor,
  wordsProblem,
  type MessageSettings,
} from '@/lib/site/messages'
import { startingSettings } from '@/lib/site/starting-settings'
import { NO_LINKS_IN_MESSAGES } from '@/lib/written-links'

/*
 * The owner's words for the shop's messages (src/lib/site/messages.ts): the kinds and their details, how
 * a text is put together, what a save refuses, and the length of an SMS. That every starting text still
 * reads as it always has is tests/integration/message-words.test.ts.
 */

const NOTHING: MessageSettings = { kinds: {} }
const order = { orderNumber: 'SF-0419', storeName: 'Stitchford' }

describe('the kinds of message', () => {
  it('are each listed once, in a group, with a name in the list of messages', () => {
    expect(new Set(MESSAGE_KINDS.map((kind) => kind.key)).size).toBe(Object.keys(MESSAGE_WORDS).length)
    expect(new Set(MESSAGE_KINDS.map((kind) => kind.label)).size).toBe(MESSAGE_KINDS.length)
    for (const kind of MESSAGE_KINDS) expect(MESSAGE_TEMPLATES.map((template) => template.value as string), kind.key).toContain(kind.template)
    expect([...new Set(MESSAGE_KINDS.map((kind) => kind.group))]).toEqual([...MESSAGE_GROUPS])
  })

  it('start with words that pass their own checks, and use every detail that must stay', () => {
    for (const { key, keep, sometimes, details } of MESSAGE_KINDS) {
      for (const name of sometimes) expect(details, `${key}: ${name}`).toContain(name)
      for (const field of fieldsOf(key)) expect(messageTextProblem(key, field, startingWords(key)[field]!), `${key}, ${field}`).toBeNull()
      const kept = fieldsOf(key).flatMap((field) => detailsToKeep(key, field))
      for (const name of keep) expect(kept, `${key}: ${name}`).toContain(name)
      for (const name of details) expect(detailDefinition(name), `${key}: ${name}`).toBeDefined()
    }
    for (const text of Object.values(MESSAGE_ENDS)) expect(wordsProblem(text, endOptions({}).map((option) => option.name))).toBeNull()
  })

  it('name the shop in every text message, and have none where only an email is sent', () => {
    for (const { key, channels } of MESSAGE_KINDS) {
      const { mobile } = startingWords(key)
      if (mobile) expect(namesIn(mobile), key).toContain('storeName')
      expect(Boolean(mobile), key).toBe(channels.includes('sms'))
    }
  })

  it('say why they are always sent, or what customers miss without them', () => {
    for (const kind of MESSAGE_KINDS) expect([kind.always, kind.without].filter(Boolean), kind.key).toHaveLength(1)
    expect(MESSAGE_KINDS.filter((kind) => kind.always === null).map((kind) => kind.key)).toEqual(['out-for-delivery', 'order-delivered', 'return-picked-up', 'exchange-completed', 'return-received', 'exchange-received'])
  })

  it('keep what the shop reads in a message once it is written: the number it is about, the product still on sale', () => {
    for (const { key, details } of MESSAGE_KINDS) {
      const number = (['orderNumber', 'returnNumber', 'complaintNumber'] as const).find((name) => details.includes(name) && !(name === 'orderNumber' && details.includes('returnNumber')))
      if (number) for (const field of ['email', 'mobile'] as const) expect(detailsToKeep(key, field), `${key}, ${field}`).toContain(number)
    }
    expect(detailsToKeep('back-in-stock', 'email')).toContain('productLink')
    // The office hides the code in the text of a message, not in its subject.
    expect(detailsFor('sign-in-code', 'subject')).not.toContain('code')
  })
})

describe('Insert a detail', () => {
  it('offers a text its own details first and then the store’s, with what each says in the sample', () => {
    const options = detailOptions('refund-issued', 'email', { orderNumber: 'SF-0419', refundAmount: '₹1,598', storeName: 'Stitchford' })
    expect(options[0]).toEqual({ name: 'orderNumber', label: 'Order number', token: '{{orderNumber}}', example: 'SF-0419', mustStay: true, sometimes: false })
    expect(options.find((option) => option.name === 'lowerReason')).toMatchObject({ example: '', mustStay: false, sometimes: true })
    expect(options.findIndex((option) => option.name === 'storeName')).toBe(messageKind('refund-issued').details.length)
    expect(detailOptions('stall-receipt', 'subject', {}).map((option) => option.name)).not.toContain('invoice')
    expect(endOptions({ careHours: 'every day' }).map((option) => option.name)).toContain('careHours')
  })
})

describe('a text with its details', () => {

  it('has each detail in its place', () => {
    expect(compose('Your {{storeName}} order {{ orderNumber }} is ready.', order)).toBe('Your Stitchford order SF-0419 is ready.')
  })

  it('leaves out a sentence with a detail that does not apply', () => {
    const words = 'Order {{orderNumber}} is confirmed. A discount of {{discount}} has been applied. Thank you.'
    expect(compose(words, order)).toBe('Order SF-0419 is confirmed. Thank you.')
    expect(compose(words, { ...order, discount: '₹200' })).toBe('Order SF-0419 is confirmed. A discount of ₹200 has been applied. Thank you.')
    expect(compose('It leaves with {{usualCourier}}, less {{discount}}.', { usualCourier: 'Delhivery' })).toBe('')
  })

  it('leaves out a line of which nothing remains, and no blank line is left double', () => {
    expect(compose('Order {{orderNumber}}.\n\n{{deliveryCodeSentence}}\n\nThank you.', order)).toBe('Order SF-0419.\n\nThank you.')
    expect(compose('One.\n{{deliveryCodeSentence}}\nTwo.', order)).toBe('One.\nTwo.')
    expect(compose('{{deliveryCodeSentence}}\n\nOne.\n\n\n\nTwo.\n\n{{invoice}}', order)).toBe('One.\n\nTwo.')
  })

  it('leaves out the words in brackets on their own', () => {
    const words = 'A discount of {{discount}} has been applied ({{discountName}}).'
    expect(compose(words, { discount: '₹200' })).toBe('A discount of ₹200 has been applied.')
    expect(compose(words, { discount: '₹200', discountName: 'any 2 shirts for ₹1,598' })).toBe('A discount of ₹200 has been applied (any 2 shirts for ₹1,598).')
    expect(compose('Your tracking number (AWB) is {{trackingNumber}}.', { trackingNumber: '773' })).toBe('Your tracking number (AWB) is 773.')
    // With one detail of two, the words around the other would be left with a hole.
    expect(compose('A discount of {{discount}} has been applied ({{discountName}}, {{discount}}).', { discount: '₹200' })).toBe('A discount of ₹200 has been applied.')
  })

  it('never leaves out a sentence that gives what must stay', () => {
    const words = 'Your order {{orderNumber}} is with {{courier}} (AWB {{trackingNumber}}).'
    expect(compose(words, { ...order, courier: 'our own delivery team' }, ['orderNumber', 'trackingNumber'])).toBe('Your order SF-0419 is with our own delivery team.')
    // Of its own message only: the total must stay in a stall receipt, and here it carries nothing.
    expect(compose('Your total is {{total}}, after {{discount}} off. Thank you.', { ...order, total: '₹1,598' }, messageKind('order-confirmed').keep)).toBe('Thank you.')
    expect(compose('Order {{orderNumber}}, {{discount}} off.', order, ['orderNumber'])).toBe('Order SF-0419 off.')
  })

  it('keeps a sentence whose joining words do not apply', () => {
    expect(compose('We cancelled order {{orderNumber}} {{cancelReason}}.', order)).toBe('We cancelled order SF-0419.')
    expect(compose('It was not delivered: {{attemptReason}}. Sorry.', order)).toBe('It was not delivered. Sorry.')
  })

  it('takes a whole sentence, or an address without a full stop, as a sentence of its own', () => {
    const words = 'Order {{orderNumber}} is on its way. {{arrivalSentence}} Track it at {{trackingLink}} Please call us.'
    expect(compose(words, { ...order, trackingLink: 'https://a.example/1' })).toBe('Order SF-0419 is on its way. Track it at https://a.example/1 Please call us.')
    expect(compose(words, { ...order, arrivalSentence: 'It will arrive on Thursday.' })).toBe('Order SF-0419 is on its way. It will arrive on Thursday. Please call us.')
    // Within a sentence, an address is a word like any other.
    expect(compose('Visit {{trackingPage}} and enter {{orderNumber}}.', order)).toBe('')
  })

  it('is divided into sentences in Hindi, which ends them with a danda and has no capital letters', () => {
    const words = 'धन्यवाद, {{firstName}}। आपका ऑर्डर {{orderNumber}} पक्का हो गया है। आपको {{discount}} की छूट मिली है। {{totalSentence}} हम आपको सूचित करेंगे।'
    const customer = { ...order, firstName: 'अनन्या', totalSentence: 'The total is ₹1,598.' }
    expect(compose(words, customer, ['orderNumber'])).toBe('धन्यवाद, अनन्या। आपका ऑर्डर SF-0419 पक्का हो गया है। The total is ₹1,598. हम आपको सूचित करेंगे।')
    expect(compose(words, { ...customer, discount: '₹200' }, ['orderNumber'])).toContain('है। आपको ₹200 की छूट मिली है। The total')
    // Typed without a space after the danda.
    expect(compose('ऑर्डर {{orderNumber}} पक्का है।आपको {{discount}} की छूट मिली है।धन्यवाद।', order, ['orderNumber'])).toBe('ऑर्डर SF-0419 पक्का है।धन्यवाद।')
    expect(compose('{{changes}}। धन्यवाद।', { changes: 'It will arrive on Friday.' })).toBe('It will arrive on Friday. धन्यवाद।')
    expect(messageTextProblem('order-confirmed', 'mobile', words)).toBeNull()
  })

  it('is divided into sentences that start with a small letter or a figure, and not after an abbreviation', () => {
    expect(compose('order {{orderNumber}} confirmed. you got {{discount}} off. thanks!', order, ['orderNumber'])).toBe('order SF-0419 confirmed. thanks!')
    expect(compose('Order {{orderNumber}} is confirmed. 10% off with {{discountName}}. Thank you.', order, ['orderNumber'])).toBe('Order SF-0419 is confirmed. Thank you.')
    expect(compose('Thank you. Your parcel has AWB No. {{trackingNumber}}.', order)).toBe('Thank you.')
    expect(compose('Thank you. You saved Rs. {{discount}} today.', order)).toBe('Thank you.')
    expect(compose('Thank you. It arrives by 2 p.m. with {{courier}}.', order)).toBe('Thank you.')
    expect(compose('It arrives by 2 p.m. You saved {{discount}}.', order)).toBe('It arrives by 2 p.m.')
    expect(compose('1. {{discount}} off\n2. Order {{orderNumber}}', order, ['orderNumber'])).toBe('2. Order SF-0419')
  })

  it('fits what a detail says into the sentence', () => {
    // The full stop of a sentence, and a comma that only more words need.
    expect(compose('For this reason: {{lowerReason}}.', { lowerReason: 'A button is missing.' })).toBe('For this reason: A button is missing.')
    expect(compose('{{item}} is back in stock.', { item: 'the Oxford Shirt, size M,' })).toBe('The Oxford Shirt, size M, is back in stock.')
    expect(compose('Your request for {{item}}', { item: 'the Oxford Shirt, size M,' })).toBe('Your request for the Oxford Shirt, size M')
    expect(compose('Look for {{item}}.', { item: 'the Oxford Shirt, size M,' })).toBe('Look for the Oxford Shirt, size M.')
  })

  it('sets the order summary and the invoice in a paragraph of their own, wherever a text puts them', () => {
    const orderSummary = 'Order summary\nThe Oxford Shirt in Sky, size M: ₹999\nTotal, including GST: ₹999'
    const alone = `Thank you.\n\n${orderSummary}\n\nWe will be in touch.`
    for (const text of ['Thank you.\n\n{{orderSummary}}\n\nWe will be in touch.', 'Thank you.\n{{orderSummary}}\nWe will be in touch.', 'Thank you. {{orderSummary}}. We will be in touch.', 'Thank you.\n\n\n{{ orderSummary }}\nWe will be in touch.'])
      expect(compose(text, { orderSummary }), text).toBe(alone)
    expect(compose('Your order:\n{{orderSummary}}', { orderSummary })).toBe(`Your order:\n\n${orderSummary}`)
    expect(compose('{{orderSummary}}', { orderSummary })).toBe(orderSummary)
    // The invoice too; one that does not apply leaves no gap behind.
    expect(compose('Your invoice is below. {{invoice}}', { invoice: 'GST tax invoice SF/2026-27/0418\nTotal ₹999.00' })).toBe('Your invoice is below.\n\nGST tax invoice SF/2026-27/0418\nTotal ₹999.00')
    expect(compose('Your order is on its way.\n\n{{invoice}}\n\nThank you.', { invoice: '' })).toBe('Your order is on its way.\n\nThank you.')
    // A detail of one line keeps its place in the sentence.
    expect(compose('Your order {{orderNumber}} is confirmed.', order)).toBe('Your order SF-0419 is confirmed.')
  })

  it('never reads what a detail says as words of the text', () => {
    const words = 'The parcel was open (twice).\n\n\n{{orderNumber}} {{answer}} $& $1'
    expect(compose('Your complaint:\n{{complaint}}', { ...order, complaint: words })).toBe(`Your complaint:\n${words}`)
  })

  it('is put together whole: a subject on one line, and the closing words after every email', () => {
    const details = { ...order, deliveredOn: 'Thursday 29 October', callUs: 'call us on 1', careHours: 'every day', careEmail: 'care@example.com' }
    const settings = withMessage({ ...NOTHING, signOff: 'Warmly,\n{{storeName}}' }, 'order-delivered', { email: 'Order {{orderNumber}} is with you.' })
    expect(composeMessage(settings, 'order-delivered', { email: details, mobile: details })).toEqual({
      subject: 'Your order SF-0419 has been delivered',
      email: 'Order SF-0419 is with you.\n\nWarmly,\nStitchford',
      mobile: 'Your Stitchford order SF-0419 was delivered on Thursday 29 October.',
    })
    expect(composeMessage(NOTHING, 'email-changed', { email: details, mobile: details }).mobile).toBeNull()
  })
})

describe('what a save refuses', () => {
  const save = (change: Parameters<typeof withMessage>[2], key: Parameters<typeof withMessage>[1] = 'order-dispatched') => messageProblems(messageSettingsSchema.parse(withMessage(NOTHING, key, change)))

  it('a detail the message does not have, by its name in the office', () => {
    expect(save({ subject: 'Order {{orderNumber}}: {{refundAmount}}' })).toEqual({
      'kinds.order-dispatched.subject': '“Refund amount” cannot be used in this text. Remove it, or choose another with Insert a detail.',
    })
    expect(save({ subject: 'Order {{ordernumber}} {{code}}' })['kinds.order-dispatched.subject']).toBe('“ordernumber” and “Sign-in code” cannot be used in this text. Remove them, or choose another with Insert a detail.')
    expect(save({ subject: 'Order {{orderNumber}' })['kinds.order-dispatched.subject']).toBe('Remove the curly brackets, or use Insert a detail.')
  })

  it('a text without what must stay in it, saying what to do', () => {
    expect(save({ mobile: 'Your parcel {{trackingNumber}} is on its way. {{deliveryCodeSentence}}' })).toEqual({
      'kinds.order-dispatched.mobile': '“Order number” must stay in this text. Use Insert a detail to put it back.',
    })
    expect(save({ email: 'It is on its way.' })['kinds.order-dispatched.email']).toBe('“Order number”, “Tracking number (AWB)”, “Delivery code”, “GST invoice” must stay in this text. Use Insert a detail to put them back.')
    expect(save({ mobile: 'Your code is on its way.' }, 'sign-in-code')['kinds.sign-in-code.mobile']).toContain('“Sign-in code” must stay')
    expect(save({ email: 'We have refunded order {{orderNumber}}.' }, 'refund-issued')['kinds.refund-issued.email']).toContain('“Refund amount” must stay')
    // The subject may leave out the number: the text has it.
    expect(save({ subject: 'Your order is on its way' })).toEqual({})
  })

  it('curly brackets that are not those of a detail', () => {
    const refusal = 'Remove the curly brackets, or use Insert a detail.'
    expect(save({ mobile: 'Thank you, {firstName}. Order {{orderNumber}}.' }, 'order-confirmed')).toEqual({ 'kinds.order-confirmed.mobile': refusal })
    expect(save({ subject: 'Order {{{orderNumber}}}' })).toEqual({ 'kinds.order-dispatched.subject': refusal })
  })

  it('a detail that does not always apply beside one that must stay, whose sentence is never left out', () => {
    const apart = (label: string) => `“${label}” does not always apply. Put it in a sentence of its own, or in brackets, so that it can be left out.`
    expect(save({ mobile: 'Thank you, {{firstName}}. You saved {{ discount }} on your order {{orderNumber}}.' }, 'order-confirmed')).toEqual({ 'kinds.order-confirmed.mobile': apart('Discount amount') })
    expect(save({ mobile: 'Refund of {{refundAmount}} for order {{orderNumber}}, plus {{courierCharge}} for your courier.' }, 'refund-issued')).toEqual({ 'kinds.refund-issued.mobile': apart('Courier charge reimbursed') })
    // One that must stay may itself not apply: the shop's own deliveries have no tracking number.
    expect(save({ mobile: 'Order {{orderNumber}} is with {{courier}}, AWB {{trackingNumber}}. {{deliveryCodeSentence}}' })).toEqual({ 'kinds.order-dispatched.mobile': apart('Tracking number (AWB)') })
    expect(save({ mobile: 'It is with {{courier}} (order {{orderNumber}}, AWB {{trackingNumber}}). {{deliveryCodeSentence}}' })).toEqual({ 'kinds.order-dispatched.mobile': apart('Tracking number (AWB)') })
    expect(save({ mobile: 'Order {{orderNumber}} is with {{courier}} (AWB {{trackingNumber}}). {{deliveryCodeSentence}}' })).toEqual({})
    expect(save({ mobile: 'Order {{orderNumber}} is confirmed. You saved {{discount}}. {{firstName}}, thank you.' }, 'order-confirmed')).toEqual({})
  })

  it('a text of which nothing would be left', () => {
    expect(save({ subject: 'Track it with {{courierPage}}' })['kinds.order-dispatched.subject']).toBe('“Courier and its tracking page” does not always apply, and nothing would be left of this text. Add a sentence without it.')
    expect(save({ subject: 'You saved {{discount}} with {{discountName}}!' }, 'order-confirmed')['kinds.order-confirmed.subject']).toBe('“Discount amount” and “Discount name” do not always apply, and nothing would be left of this text. Add a sentence without them.')
    expect(save({ subject: 'Your order is confirmed. You saved {{discount}}!' }, 'order-confirmed')).toEqual({})
  })

  it('the switch of a message that is always sent, which is not kept, so it never holds up the others', () => {
    expect(messageSettingsSchema.parse(withMessage(NOTHING, 'order-dispatched', { off: true, subject: 'Order {{orderNumber}}' }))).toEqual({ kinds: { 'order-dispatched': { subject: 'Order {{orderNumber}}' } } })
    expect(save({ off: true })).toEqual({})
    expect(messageSettingsSchema.parse(withMessage(NOTHING, 'order-delivered', { off: true }))).toEqual({ kinds: { 'order-delivered': { off: true } } })
    expect(isMessageOn(withMessage(NOTHING, 'order-dispatched', { off: true }), 'order-dispatched')).toBe(true)
    expect(isMessageOn(withMessage(NOTHING, 'order-delivered', { off: true }), 'order-delivered')).toBe(false)
  })

  it('a detail of one message in the closing words or the foot line', () => {
    expect(messageProblems({ kinds: {}, signOff: 'About {{orderNumber}}', footer: '{{legalName}}' })).toEqual({ signOff: expect.stringContaining('“Order number” cannot be used in this text.') })
  })

  it('a link written in square brackets, which customers would read as it is typed, wherever it stands', () => {
    const linked: MessageSettings = {
      kinds: { 'order-delivered': { subject: 'Delivered', email: 'Order {{orderNumber}} has been delivered. See our [size guide](/help/size-guide).' }, 'notify-me': { mobile: '{{item}} is back: [shop now](https://www.stitchford.com).' } },
      signOff: 'Write to [customer care](mailto:care@stitchford.com)',
      footer: 'An address on its own opens: https://www.stitchford.com/help/care (in full).',
    }
    expect(messagesToCorrect(linked)).toEqual({
      'kinds.order-delivered.email': NO_LINKS_IN_MESSAGES,
      'kinds.notify-me.mobile': NO_LINKS_IN_MESSAGES,
      signOff: NO_LINKS_IN_MESSAGES,
    })
    // Words published before with such a link are still the ones sent: only a save refuses it.
    expect(messageProblems(linked)).toEqual({})
    expect(wordsFor(linked, 'order-delivered').email).toContain('[size guide](/help/size-guide)')
    expect(messagesNotInUse(linked)).toEqual([])
    // What stops the text from being sent at all is said first.
    expect(messagesToCorrect(withMessage(linked, 'order-delivered', { email: 'See our [size guide](/help/size-guide).' }))['kinds.order-delivered.email']).toContain('must stay in this text')
  })

  it('a blank or overlong text, by the field’s name', () => {
    const problem = (value: unknown) => messageSettingsSchema.safeParse(value).error?.issues.map((issue) => [issue.path.join('.'), issue.message])
    expect(problem({ kinds: { 'order-delivered': { email: '  ', subject: 'x'.repeat(121) } } })).toEqual([
      ['kinds.order-delivered.subject', 'Keep the subject to 120 characters.'],
      ['kinds.order-delivered.email', 'Enter the email text.'],
    ])
    expect(problem({ kinds: {}, replyTo: 'care' })).toEqual([['replyTo', 'Enter an email address, such as care@example.com.']])
  })
})

describe('what is kept', () => {
  it('is only what differs from the starting words', () => {
    const { subject, email, mobile } = startingWords('order-delivered')
    expect(messageSettingsSchema.parse({ kinds: { 'order-delivered': { off: false, subject, email: email.replace(/\n/g, '\r\n'), mobile } }, signOff: MESSAGE_ENDS.signOff, footer: MESSAGE_ENDS.footer, senderName: ' ', replyTo: '' })).toEqual({ kinds: {} })
    expect(messageSettingsSchema.parse({ kinds: { 'order-delivered': { subject: 'Delivered', email }, 'no-such-kind': { subject: 'x' } }, senderName: ' Stitchford orders ' })).toEqual({ kinds: { 'order-delivered': { subject: 'Delivered' } }, senderName: 'Stitchford orders' })
    // An email has no text message beside it to keep.
    expect(messageSettingsSchema.parse({ kinds: { 'email-changed': { mobile: 'x' } } })).toEqual({ kinds: {} })
  })

  it('changes one message at a time, and gives back its original words', () => {
    const own = withMessage(withMessage(NOTHING, 'order-delivered', { subject: 'Delivered', off: true }), 'notify-me', { mobile: 'Noted: {{item}}' })
    expect(isReworded(own, 'order-delivered')).toBe(true)
    expect(wordsFor(own, 'order-delivered')).toEqual({ ...startingWords('order-delivered'), subject: 'Delivered' })
    const back = withMessage(own, 'order-delivered', { subject: undefined })
    expect(back).toEqual({ kinds: { 'order-delivered': { off: true }, 'notify-me': { mobile: 'Noted: {{item}}' } } })
    expect(isReworded(back, 'order-delivered')).toBe(false)
    expect(withMessage(back, 'order-delivered', { off: false }).kinds).toEqual({ 'notify-me': { mobile: 'Noted: {{item}}' } })
  })

  it('falls back to the starting words of one text that names a detail the shop no longer has', () => {
    const old: MessageSettings = { kinds: { 'order-delivered': { subject: 'Delivered', mobile: '{{orderNumber}} {{gone}}' } }, signOff: 'From {{gone}}' }
    expect(wordsFor(old, 'order-delivered')).toEqual({ ...startingWords('order-delivered'), subject: 'Delivered' })
    expect(messageEnds(old).signOff).toBe(MESSAGE_ENDS.signOff)
    // The office says where, as the list otherwise calls them changed.
    expect(isReworded(old, 'order-delivered')).toBe(true)
    expect(messagesNotInUse(old)).toEqual(['order-delivered', 'emails'])
    expect(messagesNotInUse(withMessage(NOTHING, 'order-delivered', { subject: 'Delivered' }))).toEqual([])
  })

  it('never writes a message without a subject or a text, whatever is stored', () => {
    const details = { ...order, deliveredOn: '' }
    const own = withMessage(NOTHING, 'order-delivered', { subject: '{{deliveredOn}}' })
    expect(composeMessage(own, 'order-delivered', { email: details, mobile: details }).subject).toBe('Your order SF-0419 has been delivered')
  })

  it('names the sender and the address for replies after the store’s until they are set', () => {
    const { store, contact } = startingSettings
    expect(messageSender(NOTHING, startingSettings)).toEqual({ name: store.name, replyTo: contact.clientServices.email })
    expect(messageSender({ kinds: {}, senderName: 'Orders', replyTo: 'orders@example.com' }, startingSettings)).toEqual({ name: 'Orders', replyTo: 'orders@example.com' })
    // Typed and emptied again, before it is saved.
    expect(messageSender({ kinds: {}, senderName: '', replyTo: ' ' }, startingSettings)).toEqual({ name: store.name, replyTo: contact.clientServices.email })
    expect(messageEnds({ kinds: {}, signOff: ' ', footer: '' })).toEqual({ signOff: MESSAGE_ENDS.signOff, footer: MESSAGE_ENDS.footer })
  })

  it('reads in the office with each detail by its name', () => {
    expect(withDetailNames(`Order ${detailToken('orderNumber')} {{gone}}`)).toBe('Order “Order number” “gone”')
    expect(messageKind('sign-in-code').label).toBe('Sign-in code')
  })
})

describe('the length of an SMS', () => {
  it('is one part up to 160 characters, then 153 a part', () => {
    expect(smsLength('')).toEqual({ characters: 0, parts: 0, room: 160, special: [] })
    expect(smsLength('a'.repeat(160))).toEqual({ characters: 160, parts: 1, room: 160, special: [] })
    expect(smsLength('a'.repeat(161))).toEqual({ characters: 161, parts: 2, room: 306, special: [] })
    expect(smsLength('a'.repeat(306)).parts).toBe(2)
    expect(smsLength('a'.repeat(307)).parts).toBe(3)
  })

  it('is one part up to 70 characters, then 67, with a character outside the SMS alphabet', () => {
    expect(smsLength(`₹${'a'.repeat(69)}`)).toEqual({ characters: 70, parts: 1, room: 70, special: ['₹'] })
    expect(smsLength(`₹₹’${'a'.repeat(68)}`)).toEqual({ characters: 71, parts: 2, room: 134, special: ['₹', '’'] })
    expect(smsLength(`₹${'a'.repeat(134)}`).parts).toBe(3)
  })

  it('names the characters that shorten it while they are few, and in general otherwise', () => {
    expect(specialInWords(['₹'])).toBe('₹')
    expect(specialInWords(['₹', '’', '–'])).toBe('₹, ’ and –')
    expect(specialInWords(['₹', '\u00a0', '\u200b'])).toBe('₹ and an invisible space')
    expect(specialInWords(['₹', '’', '–', '“'])).toBe('Hindi or other special characters')
    expect(specialInWords(smsLength('धन्यवाद, ₹200').special)).toBe('Hindi or other special characters')
    expect(specialInWords(['न', 'म'])).toBe('Hindi or other special characters')
  })

  it('counts some characters as two, never divided between two parts', () => {
    expect(smsLength('€').characters).toBe(2)
    expect(smsLength('€'.repeat(80)).parts).toBe(1)
    // 152 characters, then one of two that no longer fits the first part.
    expect(smsLength(`${'a'.repeat(152)}€${'a'.repeat(151)}`)).toMatchObject({ characters: 305, parts: 2 })
    expect(smsLength(`${'a'.repeat(152)}€${'a'.repeat(152)}`)).toMatchObject({ characters: 306, parts: 3 })
    // Two code units, as a phone counts them.
    expect(smsLength('\u{1F600}').characters).toBe(2)
  })
})

describe('what a draft changes, in the office’s words', () => {
  it('names the messages in their order, then what every email shares', () => {
    const published: MessageSettings = { kinds: { 'order-delivered': { off: true }, 'notify-me': { mobile: 'Noted: {{item}}' } }, signOff: 'Regards' }
    expect(messagesChanged(published, structuredClone(published))).toEqual([])
    const draft: MessageSettings = { kinds: { 'order-delivered': {}, 'notify-me': { mobile: 'Noted: {{item}}' }, 'order-confirmed': { subject: 'Thank you' } }, senderName: 'Orders' }
    const changed = messagesChanged(published, draft)
    expect(changed).toEqual(['order-confirmed', 'order-delivered', 'emails'])
    expect(changed.map(messagePartLabel)).toEqual(['Order confirmed', 'Order delivered', 'Sender and closing words'])
  })

  it('names a field by its path', () => {
    expect(['kinds.order-confirmed.email', 'kinds.sign-in-code.mobile', 'kinds.order-delivered.off', 'replyTo'].map(messageFieldLabel)).toEqual(['Order confirmed: email text', 'Sign-in code: SMS and WhatsApp text', 'Order delivered: on or off', 'Reply address'])
  })

  it('shows the words as they are typed, a problem in them included', () => {
    const words = { subject: 'Order {{orderNumber}}', email: 'Refund {{gone}}. Thank you.', mobile: 'Hello' }
    expect(composeWords('order-delivered', words, { kinds: {}, signOff: 'Regards' }, { email: { orderNumber: 'SF-0419' }, mobile: {} })).toEqual({ subject: 'Order SF-0419', email: 'Thank you.\n\nRegards', mobile: 'Hello' })
  })
})
