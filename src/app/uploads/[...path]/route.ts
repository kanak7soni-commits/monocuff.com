import { fileStorage, isStorageKey } from '@/server/storage'

/**
 * GET /uploads/<key>: files uploaded in the office (product photographs), from the file storage
 * (src/server/storage). In development Next.js serves public/uploads itself; a production server
 * only serves the public files that were there when it started, so a photograph uploaded after
 * that is answered here. Keys hold a random id, so a file never changes: browsers and the image
 * optimiser may keep it for a year.
 */
const TYPES: Record<string, string> = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' }

export async function GET(_request: Request, { params }: { params: Promise<{ path: string[] }> }) {
  const { path } = await params
  const key = path.join('/')
  if (!isStorageKey(key)) return notFound()
  const bytes = await fileStorage().read(key)
  if (!bytes) return notFound()
  return new Response(new Uint8Array(bytes), {
    headers: {
      'Content-Type': TYPES[key.slice(key.lastIndexOf('.') + 1)] ?? 'application/octet-stream',
      'Content-Length': String(bytes.byteLength),
      'Cache-Control': 'public, max-age=31536000, immutable',
      'X-Content-Type-Options': 'nosniff',
    },
  })
}

function notFound() {
  return new Response('Not found', { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } })
}
