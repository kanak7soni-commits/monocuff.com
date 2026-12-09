import type { OfficeProduct } from '@/server/admin/products'
import type { ProductFormValues } from './ProductDetailsForm'

/** A new product's form: women's clothing, apparel GST, made in Portugal as most of the range is. */
export function blankValues(): ProductFormValues {
  return {
    name: '',
    fabricLine: '',
    slug: '',
    side: 'women',
    categoryId: '',
    fabricId: '',
    summary: '',
    description: '',
    features: '',
    composition: '',
    outer: '',
    lining: '',
    care: [],
    careNote: '',
    countryOfOrigin: 'Portugal',
    importMonth: '',
    styleCode: '',
    sizeSystem: 'women-letter',
    fit: '',
    guideNote: '',
    modelHeight: '',
    modelSize: '',
    modelNote: '',
    measurements: [],
    hsn: '',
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
    side: product.side,
    categoryId: String(product.categoryId),
    fabricId: product.fabricId ? String(product.fabricId) : '',
    summary: product.summary,
    description: d.description.join('\n\n'),
    features: (d.features ?? []).join('\n'),
    composition: d.composition,
    outer: d.outer ?? '',
    lining: d.lining ?? '',
    care: d.care.map((c) => ({ symbol: c.symbol, label: c.label })),
    careNote: d.careNote ?? '',
    countryOfOrigin: d.countryOfOrigin,
    importMonth: d.importMonth ?? '',
    styleCode: d.styleCode,
    sizeSystem: product.sizeSystem,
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
