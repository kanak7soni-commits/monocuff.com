'use client'

import { useEffect } from 'react'
import { galleryForColour, withModelNote } from '@/lib/product-photos'
import type { GarmentMeasurement } from '@/lib/size-chart'
import { SizeGuideLink, useProductChoice } from '@/ui/BuyBox'
import { MeasurementsPanel, ProductGallery, type GalleryImage } from '@/ui/ProductGallery'

export interface ProductPhoto extends GalleryImage {
  /** The colour the photograph shows; null for the drawing and anything not tied to a colour. */
  colourId: number | null
}

export interface ProductPhotosProps {
  productName: string
  photos: ProductPhoto[]
  /** The product's colours in order: a colour without photographs is shown in the first that has some. */
  colourOrder: number[]
  /** "The model is 5 ft 10 in (177 cm) and wears size S.", added to the first photograph's caption. */
  modelNote: string | null
  measurements: GarmentMeasurement[] | null
  /** The size measured beside the drawing until one is chosen: the model's. */
  measuredSize: string | null
  className?: string
}

/**
 * The gallery for the colour chosen in the buy box, with the measurements beside the technical
 * drawing for the size chosen (the model's size until then) and the link to the size guide.
 */
export function ProductPhotos({
  productName,
  photos,
  colourOrder,
  modelNote,
  measurements,
  measuredSize,
  className,
}: ProductPhotosProps) {
  const choice = useProductChoice()
  const colourId = choice?.colourId ?? colourOrder[0] ?? 0
  const { images } = galleryForColour(photos, colourId, colourOrder)
  const chosen = choice?.size && measurements?.some((m) => m.bySize[choice.size!] != null) ? choice.size : null
  const size = chosen ?? measuredSize
  const aside =
    measurements?.length && size ? (
      <MeasurementsPanel size={size} measurements={measurements} action={<SizeGuideLink />} />
    ) : null

  return (
    <ProductGallery
      productName={productName}
      images={withModelNote(images, modelNote)}
      flatAside={aside}
      className={className}
    />
  )
}

/**
 * The Product board opens Description, Fabric & care and Size & fit on a desktop; phones open
 * only the first (MProduct board). The panels are <details>, so this opens the others once the
 * page is interactive on a wide screen, below the fold where nothing visible moves.
 */
export function OpenOnDesktop({ ids }: { ids: string[] }) {
  const key = ids.join(' ')
  useEffect(() => {
    if (!window.matchMedia('(min-width: 1080px)').matches) return
    for (const id of key.split(' ')) {
      const panel = document.getElementById(id)
      if (panel instanceof HTMLDetailsElement) panel.open = true
    }
  }, [key])
  return null
}
