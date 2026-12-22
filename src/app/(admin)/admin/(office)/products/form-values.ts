import { asSizeSystem } from '@/lib/sizes'
import type { OfficeProduct } from '@/server/admin/products'
import type { ProductFormValues } from './ProductDetailsForm'

/** A new product's form: shirt sizes, the clothing GST rate, made in India as the range is (HSN 6205 20 00, cotton shirts). */
export function blankValues(): ProductFormValues {
  return {
    name: '',
    fabricLine: '',
    slug: '',
    categoryId: '',
    fabricId: '',
    summary: '',
    searchWords: '',
    description: '',
    features: '',
    composition: '',
    outer: '',
    lining: '',
    care: [],
    careNote: '',
    countryOfOrigin: 'India',
    manufactureMonth: '',
    importMonth: '',
    styleCode: '',
    sizeSystem: 'shirt',
    fit: '',
    guideNote: '',
    modelHeight: '',
    modelSize: '',
    modelNote: '',
    measurements: [],
    hsn: '62052000',
    gstKind: 'apparel',
    gstRate: '',
    label: '',
    isNew: true,
    look: [],
  }
}

/** An existing product's form, from what the office reads. */
export function valuesFor(product: OfficeProduct): ProductFormValues {
  const d = product.details
  return {
    name: product.name,
    fabricLine: product.fabricLine,
    slug: product.slug,
    categoryId: String(product.categoryId),
    fabricId: product.fabricId ? String(product.fabricId) : '',
    summary: product.summary,
    searchWords: product.searchWords ?? '',
    description: d.description.join('\n\n'),
    features: (d.features ?? []).join('\n'),
    composition: d.composition,
    outer: d.outer ?? '',
    lining: d.lining ?? '',
    care: d.care.map((c) => ({ symbol: c.symbol, label: c.label })),
    careNote: d.careNote ?? '',
    countryOfOrigin: d.countryOfOrigin,
    manufactureMonth: d.manufactureMonth ?? '',
    importMonth: d.importMonth ?? '',
    styleCode: d.styleCode,
    sizeSystem: asSizeSystem(product.sizeSystem, product.sizes.length),
    fit: d.fit ?? '',
    guideNote: d.guideNote ?? '',
    modelHeight: d.model ? String(d.model.heightCm) : '',
    modelSize: d.model?.size ?? '',
    modelNote: d.model?.note ?? '',
    measurements: (d.measurements ?? []).map((m) => ({
      label: m.label,
      point: m.point,
      bySize: Object.fromEntries(Object.entries(m.bySize).map(([size, cm]) => [size, String(cm)])),
    })),
    hsn: product.hsn,
    gstKind: product.gstRule.kind,
    gstRate: product.gstRule.kind === 'fixed' ? String(product.gstRule.ratePercent) : '',
    label: product.label ?? '',
    isNew: product.isNew,
    look: d.completeTheLook ?? [],
  }
}
