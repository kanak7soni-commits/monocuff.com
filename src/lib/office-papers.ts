/**
 * The picking list: everything in the orders waiting to be packed, gathered by product and size, so
 * the shelves are walked once. Pure; src/server/admin/order-papers.ts reads the orders.
 */

export interface PickInput {
  orderNumber: string
  /** Null once the size has left the catalogue. */
  variantId: number | null
  name: string
  colourName: string
  sizeLabel: string
  sku: string | null
  /** The size's place in its product's order, so sizes read S, M, L. */
  sort: number
  quantity: number
}

export interface PickRow {
  key: string
  name: string
  colourName: string
  sizeLabel: string
  sku: string | null
  quantity: number
  /** The orders it is for, in the order they were placed, each with how many it needs. */
  orders: { number: string; quantity: number }[]
}

export function pickingRows(lines: readonly PickInput[]): PickRow[] {
  const rows = new Map<string, { row: PickRow; sort: number }>()
  for (const line of lines) {
    const key = [line.name, line.colourName, line.sizeLabel, line.sku ?? ''].join('|')
    const row: PickRow = rows.get(key)?.row ?? { key, name: line.name, colourName: line.colourName, sizeLabel: line.sizeLabel, sku: line.sku, quantity: 0, orders: [] }
    row.quantity += line.quantity
    const order = row.orders.find((o) => o.number === line.orderNumber)
    if (order) order.quantity += line.quantity
    else row.orders.push({ number: line.orderNumber, quantity: line.quantity })
    rows.set(key, { row, sort: line.sort })
  }
  const by = (a: string, b: string) => a.localeCompare(b, 'en-IN')
  return [...rows.values()]
    .sort((a, b) => by(a.row.name, b.row.name) || by(a.row.colourName, b.row.colourName) || a.sort - b.sort || by(a.row.sizeLabel, b.row.sizeLabel))
    .map(({ row }) => row)
}
