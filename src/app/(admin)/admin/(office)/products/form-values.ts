import { productReturns } from '@/lib/admin-products'
import { asSizeSystem } from '@/lib/sizes'
import type { OfficeProduct } from '@/server/admin/products'
import type { ProductFormValues } from './ProductDetailsForm'

/** The details form of a product, from what the office reads. */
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
    genericName: d.genericName ?? '',
    label: product.label ?? '',
    isNew: product.isNew,
    facts: d.facts ?? [],
    makerName: d.maker?.name ?? '',
    makerAddress: d.maker?.address ?? '',
    piecesInPack: d.piecesInPack ? String(d.piecesInPack) : '',
    returns: productReturns(d),
    shareTitle: d.sharing?.title ?? '',
    shareDescription: d.sharing?.description ?? '',
    shareImageId: d.sharing?.imageId ? String(d.sharing.imageId) : '',
  }
}
