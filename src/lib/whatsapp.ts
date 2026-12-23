/** A WhatsApp chat with a mobile number (E.164), opened with a message ready to send. */
export function whatsappChat(mobile: string, text?: string): string {
  return `https://wa.me/${mobile.replace(/\D/g, '')}${text ? `?text=${encodeURIComponent(text)}` : ''}`
}
