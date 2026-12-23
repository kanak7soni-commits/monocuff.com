import { describe, expect, it } from 'vitest'
import { stateByCode } from '@/lib/states'
import data from '@/server/data/pincodes.json'

/*
 * The town a PIN code fills in (src/server/data/pincodes.json, which src/server/pincode.ts reads). The
 * source gives districts; for a city's own PIN codes the shop gives the city customers write on a parcel.
 */

const towns = data as unknown as Record<string, [town: string, state: string]>

describe('the towns of the PIN codes', () => {
  it.each([
    ['110001', 'New Delhi'], ['208001', 'Kanpur'], ['211001', 'Prayagraj'], ['201301', 'Noida'], ['160017', 'Chandigarh'], ['160055', 'Mohali'], ['247667', 'Roorkee'],
    ['380001', 'Ahmedabad'], ['382010', 'Gandhinagar'], ['396191', 'Vapi'], ['400001', 'Mumbai'], ['400601', 'Thane'], ['400703', 'Navi Mumbai'], ['410206', 'Panvel'], ['421301', 'Kalyan'], ['411001', 'Pune'],
    ['403001', 'Panaji'], ['403601', 'Margao'], ['490001', 'Bhilai'], ['495001', 'Bilaspur'], ['500081', 'Hyderabad'], ['520001', 'Vijayawada'], ['533101', 'Rajahmundry'], ['517501', 'Tirupati'],
    ['560001', 'Bengaluru'], ['570001', 'Mysuru'], ['575001', 'Mangaluru'], ['580020', 'Hubballi'], ['600001', 'Chennai'], ['641601', 'Tiruppur'], ['643001', 'Ooty'], ['605001', 'Puducherry'],
    ['682001', 'Kochi'], ['682555', 'Kavaratti'], ['695001', 'Thiruvananthapuram'], ['700001', 'Kolkata'], ['713201', 'Durgapur'], ['713301', 'Asansol'], ['734001', 'Siliguri'], ['751001', 'Bhubaneswar'],
    ['769001', 'Rourkela'], ['831001', 'Jamshedpur'], ['781001', 'Guwahati'], ['788001', 'Silchar'], ['793001', 'Shillong'], ['795001', 'Imphal'], ['799001', 'Agartala'], ['791111', 'Itanagar'], ['737101', 'Gangtok'],
  ])('%s is %s', (pin, town) => {
    expect(towns[pin]?.[0]).toBe(town)
  })

  it('are written as customers write them: a state that exists, no notes in brackets and no capitals throughout', () => {
    for (const [pin, [town, state]] of Object.entries(towns)) {
      expect(town, pin).toMatch(/^[A-Z][a-z]+(?:[ -](?:[A-Z][a-z]+|and|da|24))*$/)
      expect(stateByCode(state), pin).toBeDefined()
    }
  })
})
