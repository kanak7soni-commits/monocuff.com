'use client'

import { Button } from '@/ui/Button'

/** Opens the browser's print dialog, where the invoice can also be saved as a PDF. */
export function PrintButton({ className }: { className?: string }) {
  return (
    <Button className={className} onClick={() => window.print()} data-print-button>
      Print or save as PDF
    </Button>
  )
}
