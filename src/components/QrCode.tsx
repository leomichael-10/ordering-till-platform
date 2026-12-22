'use client'

import { useEffect, useRef } from 'react'
import QRCode from 'qrcode'

export function QrCode({ value, size = 220 }: { value: string; size?: number }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    if (canvasRef.current) {
      QRCode.toCanvas(canvasRef.current, value, { width: size, errorCorrectionLevel: 'M', margin: 2 })
    }
  }, [value, size])

  return <canvas ref={canvasRef} width={size} height={size} />
}
