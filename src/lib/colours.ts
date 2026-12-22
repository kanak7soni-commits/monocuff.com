/**
 * The colour families the shop's colour filter can list a colour under (Catalogue, Products, Edit
 * colour, "Filter as"): "Sky" and "Navy stripe" both under Blue, so that a customer can ask for blue.
 * The swatches stand for the family beside its name. Pure data.
 */
export const COLOUR_FAMILIES = [
  { name: 'White', hex: '#FFFFFF' },
  { name: 'Blue', hex: '#3E6A9E' },
  { name: 'Green', hex: '#4F6B4A' },
  { name: 'Grey', hex: '#8A8C8E' },
  { name: 'Black', hex: '#1C1C1E' },
  { name: 'Brown', hex: '#7A5638' },
  { name: 'Pink', hex: '#E3A7AE' },
  { name: 'Red', hex: '#A3312F' },
  { name: 'Yellow', hex: '#E2BC4A' },
  { name: 'Purple', hex: '#6E5484' },
] as const

export const COLOUR_FAMILY_NAMES = COLOUR_FAMILIES.map((f) => f.name) as [string, ...string[]]
