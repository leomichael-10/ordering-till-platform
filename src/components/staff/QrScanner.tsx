'use client'

import { useEffect, useRef, useState } from 'react'
import { BACK_CAMERA, cameraErrorMessage, chooseDecoder } from '../../lib/qrDecoder'

type Detector = { detect: (source: HTMLVideoElement) => Promise<{ rawValue: string }[]> }
type DetectorConstructor = (new (options: { formats: string[] }) => Detector) & { getSupportedFormats?: () => Promise<string[]> }

/**
 * Reads a QR with the back camera (C2): the browser's BarcodeDetector where it reads QR codes,
 * otherwise zxing, loaded only then (iPhones). If the camera is blocked or missing it says so and
 * calls onBlocked, so the screen can put the cursor in the code box.
 */
export function QrScanner({
  onResult,
  onClose,
  onBlocked,
}: {
  onResult: (text: string) => void
  onClose: () => void
  onBlocked?: () => void
}) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const [message, setMessage] = useState<string | null>(null)

  useEffect(() => {
    let stopped = false
    let stopCamera: () => void = () => {}
    const finish = (text: string) => {
      if (stopped) return
      // Stop at once so one QR never fires twice.
      stopped = true
      stopCamera()
      onResult(text)
    }
    const fail = (error: unknown) => {
      if (stopped) return
      setMessage(cameraErrorMessage(error))
      onBlocked?.()
    }

    let zxing: typeof import('@zxing/browser') | null = null
    const scope = globalThis as { BarcodeDetector?: DetectorConstructor }

    chooseDecoder(scope, async () => {
      zxing = await import('@zxing/browser')
    })
      .then(async (kind) => {
        const video = videoRef.current
        if (stopped || !video) return
        if (kind === 'zxing' && zxing) {
          const reader = new zxing.BrowserQRCodeReader()
          const controls = await reader.decodeFromConstraints(BACK_CAMERA, video, (result) => {
            if (result) finish(result.getText())
          })
          stopCamera = () => controls.stop()
          if (stopped) controls.stop()
          return
        }
        const detector = new scope.BarcodeDetector!({ formats: ['qr_code'] })
        const stream = await navigator.mediaDevices.getUserMedia(BACK_CAMERA)
        const timer = setInterval(async () => {
          if (stopped || video.readyState < 2) return
          try {
            const codes = await detector.detect(video)
            if (codes.length > 0) finish(codes[0].rawValue)
          } catch {
            // A frame that could not be read; try the next one.
          }
        }, 250)
        stopCamera = () => {
          clearInterval(timer)
          stream.getTracks().forEach((track) => track.stop())
        }
        if (stopped) {
          stopCamera()
          return
        }
        video.srcObject = stream
        await video.play()
      })
      .catch(fail)

    return () => {
      stopped = true
      stopCamera()
    }
  }, [onResult, onBlocked])

  return (
    <div className="rounded border border-white/15 p-3">
      {message ? (
        <p role="alert" className="text-base text-amber-300">{message}</p>
      ) : (
        <video ref={videoRef} muted playsInline aria-label="Camera" className="w-full rounded" />
      )}
      <button type="button" onClick={onClose} className="mt-2 min-h-12 w-full rounded bg-white/10 px-4 py-3">
        Close camera
      </button>
    </div>
  )
}
