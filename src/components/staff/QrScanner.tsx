'use client'

import { useEffect, useRef, useState } from 'react'

type Detector = { detect: (source: HTMLVideoElement) => Promise<{ rawValue: string }[]> }
type DetectorConstructor = new (options: { formats: string[] }) => Detector

/**
 * Reads a QR with the laptop or phone camera using the browser's built-in BarcodeDetector
 * (Chrome on Android, macOS and ChromeOS). Where the browser has none (Chrome on Windows,
 * Safari), it says so, and the cashier uses the text box: a USB QR scanner types into it, or
 * the code under the QR can be typed by hand.
 */
export function QrScanner({ onResult, onClose }: { onResult: (text: string) => void; onClose: () => void }) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const [message, setMessage] = useState<string | null>(null)

  useEffect(() => {
    const DetectorClass = (globalThis as { BarcodeDetector?: DetectorConstructor }).BarcodeDetector
    if (!DetectorClass) {
      setMessage("This browser can't read QR codes from the camera. Use a USB QR scanner or type the code.")
      return
    }
    const detector = new DetectorClass({ formats: ['qr_code'] })
    let stream: MediaStream | null = null
    let timer: ReturnType<typeof setInterval> | null = null
    let stopped = false

    function stop() {
      stopped = true
      if (timer) clearInterval(timer)
      stream?.getTracks().forEach((track) => track.stop())
    }

    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: 'environment' } })
      .then(async (media) => {
        if (stopped) {
          media.getTracks().forEach((track) => track.stop())
          return
        }
        stream = media
        const video = videoRef.current
        if (!video) return
        video.srcObject = media
        await video.play()
        timer = setInterval(async () => {
          if (stopped || video.readyState < 2) return
          try {
            const codes = await detector.detect(video)
            if (codes.length > 0 && !stopped) {
              // Stop at once so one QR never fires twice.
              stop()
              onResult(codes[0].rawValue)
            }
          } catch {
            // A frame that could not be read; try the next one.
          }
        }, 300)
      })
      .catch(() => setMessage('The camera is blocked. Allow camera access for this site, or type the code.'))

    return stop
  }, [onResult])

  return (
    <div className="rounded border border-white/15 p-3">
      {message ? <p className="text-sm text-amber-300">{message}</p> : <video ref={videoRef} muted playsInline className="w-full rounded" />}
      <button type="button" onClick={onClose} className="mt-2 text-sm underline">
        Close camera
      </button>
    </div>
  )
}
