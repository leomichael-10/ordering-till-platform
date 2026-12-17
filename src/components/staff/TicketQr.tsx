'use client'

import { useEffect, useRef } from 'react'
import QRCode from 'qrcode'
import { ticketUrl } from './format'

/** The order's QR on a white card, large enough to photograph and to scan from a photo. */
export function TicketQr({ token, code, size = 260 }: { token: string; code: string; size?: number }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    if (canvasRef.current) {
      QRCode.toCanvas(canvasRef.current, ticketUrl(token), { width: size, errorCorrectionLevel: 'M', margin: 2 })
    }
  }, [token, size])

  return (
    <div className="rounded bg-white p-4 text-center">
      <canvas ref={canvasRef} width={size} height={size} className="mx-auto" />
      <p className="mt-2 text-3xl font-bold tracking-wider text-black">{code}</p>
    </div>
  )
}
