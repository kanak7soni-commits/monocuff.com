/**
 * A photograph on its way from a person's computer or phone to the office (products, and the
 * photographs library): opened, reduced and sent by the browser. A photograph from a camera is
 * often 10 to 20 MB, more than the website's host lets through in one request, so it is made at
 * most 2,400 pixels wide and under 4 MB before it is sent; the server then saves it 2,000 pixels
 * wide. For Client Components only.
 */

import { IMAGE_MIN_WIDTH, IMAGE_TYPES } from './admin-products'
import type { AdminResult } from './admin-result'

/** The widest a photograph is sent. */
export const SEND_WIDTH = 2400
/** The most a photograph is sent in: a host's limit for one request is often 4.5 MB. */
export const SEND_BYTES = 4 * 1024 * 1024
/** What the file chooser offers: the types the shop saves, and an iPhone's own, which Safari can open. */
export const PHOTO_ACCEPT = [...IMAGE_TYPES, 'image/heic', 'image/heif', '.heic', '.heif'].join(',')

const UNREADABLE = 'This file could not be opened as a photograph. Please save it as a JPEG and upload the new file.'
const UNREADABLE_HEIC =
  'This is a HEIC photograph from an iPhone, which this browser cannot open. Open it in Photos and export it as a JPEG, or upload it from Safari. For new photographs, choose Settings, Camera, Formats, Most Compatible on the iPhone.'
/** It may have arrived all the same: sent again with its key, it is not added twice (src/server/once.ts). */
const LOST = 'The connection was lost before the upload was confirmed. Please check your connection and try again.'
const STILL_TOO_LARGE = 'This photograph is still larger than 4 MB after it was reduced. Please save it as a JPEG at a smaller size and upload the new file.'

export type PreparedPhotograph = { ok: true; file: File; width: number; height: number } | { ok: false; message: string }

/** "4.2 MB", "380 KB". */
export function fileSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024)).toLocaleString('en-IN')} KB`
  return `${(bytes / (1024 * 1024)).toLocaleString('en-IN', { maximumFractionDigits: 1 })} MB`
}

/** The size a photograph is sent at: no wider than `width`, in its own proportions. */
export function sendSize(photo: { width: number; height: number }, width = SEND_WIDTH): { width: number; height: number } {
  const scale = Math.min(1, width / photo.width)
  return { width: Math.round(photo.width * scale), height: Math.round(photo.height * scale) }
}

/** Whether a file is in the iPhone's own format; many browsers give it no type, so its name says so. */
export function isHeic(file: { type: string; name: string }): boolean {
  return /^image\/hei[cf]/.test(file.type) || /\.hei[cf]$/i.test(file.name)
}

/** Whether a file can be sent as it is: a type the shop saves, small enough and not too wide. */
export function sentAsItIs(file: { type: string; size: number }, width: number): boolean {
  return (IMAGE_TYPES as readonly string[]).includes(file.type) && file.size < SEND_BYTES && width <= SEND_WIDTH
}

/** Opens the file as the browser shows it, turned the right way up; null when it is not a photograph it can read. */
async function open(file: File): Promise<{ source: CanvasImageSource; width: number; height: number; close: () => void } | null> {
  const url = URL.createObjectURL(file)
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    return { source: image, width: image.naturalWidth, height: image.naturalHeight, close: () => URL.revokeObjectURL(url) }
  } catch {
    URL.revokeObjectURL(url)
    return null
  }
}

/**
 * A chosen file made ready to send, or why it cannot be in words for the person who chose it. A
 * file already small enough is sent untouched; any other becomes a JPEG, at a lower quality step by
 * step until it is under 4 MB.
 */
export async function preparePhotograph(file: File): Promise<PreparedPhotograph> {
  const opened = await open(file)
  if (!opened) return { ok: false, message: isHeic(file) ? UNREADABLE_HEIC : UNREADABLE }
  const { source, width, height, close } = opened
  try {
    if (width < IMAGE_MIN_WIDTH) {
      return { ok: false, message: `This photograph is ${width.toLocaleString('en-IN')} pixels wide. Please use a photograph at least ${IMAGE_MIN_WIDTH.toLocaleString('en-IN')} pixels wide.` }
    }
    if (sentAsItIs(file, width)) return { ok: true, file, width, height }
    const size = sendSize({ width, height })
    const canvas = document.createElement('canvas')
    canvas.width = size.width
    canvas.height = size.height
    const context = canvas.getContext('2d')
    if (!context) return { ok: false, message: UNREADABLE }
    // A transparent PNG is set on white, as the server sets it.
    context.fillStyle = 'white'
    context.fillRect(0, 0, size.width, size.height)
    context.imageSmoothingQuality = 'high'
    context.drawImage(source, 0, 0, size.width, size.height)
    for (const quality of [0.92, 0.85, 0.75, 0.6]) {
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality))
      if (!blob) return { ok: false, message: UNREADABLE }
      if (blob.size < SEND_BYTES) return { ok: true, file: new File([blob], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' }), ...size }
    }
    return { ok: false, message: STILL_TOO_LARGE }
  } finally {
    close()
  }
}

/**
 * Sends an upload form to one of the office's upload addresses and answers as a Server Action does,
 * with a true reason when there is no answer to read: too large for the website, signed out, or no
 * connection.
 */
export async function sendPhotograph<T extends object = object>(address: string, form: FormData): Promise<AdminResult<T>> {
  let response: Response
  try {
    response = await fetch(address, { method: 'POST', body: form, credentials: 'same-origin' })
  } catch {
    return { ok: false, message: LOST }
  }
  const answer = (await response.json().catch(() => null)) as AdminResult<T> | null
  if (answer && typeof answer.ok === 'boolean') return answer
  // Cut off on its way.
  if (response.ok) return { ok: false, message: LOST }
  if (response.status === 413) {
    const message = 'This photograph is too large to upload. Please choose a photograph of 4 MB or less.'
    return { ok: false, message, fieldErrors: { file: message } }
  }
  if (response.status === 401 || response.status === 403) return { ok: false, message: 'Please sign in to the office again, then upload the photograph.' }
  return { ok: false, message: `The photograph could not be uploaded (error ${response.status}). Please try again.` }
}
