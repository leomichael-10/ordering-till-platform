/** The back camera, preferred but not required (a laptop webcam still works for testing). */
export const BACK_CAMERA: MediaStreamConstraints = { video: { facingMode: { ideal: 'environment' } }, audio: false }

type DetectorClass = { getSupportedFormats?: () => Promise<string[]> }

/**
 * Picks the QR reader (C2): the browser's own BarcodeDetector where it reads QR codes (Android
 * Chrome), otherwise zxing (iPhones have no BarcodeDetector). zxing is only loaded in that case,
 * so phones that do not need it never download it.
 */
export async function chooseDecoder(
  scope: { BarcodeDetector?: DetectorClass },
  loadZxing: () => Promise<unknown>
): Promise<'native' | 'zxing'> {
  const Detector = scope.BarcodeDetector
  if (Detector?.getSupportedFormats) {
    try {
      if ((await Detector.getSupportedFormats()).includes('qr_code')) return 'native'
    } catch {
      // Fall through to zxing.
    }
  }
  await loadZxing()
  return 'zxing'
}

/** What to tell the cashier when the camera cannot start; the code box always works. */
export function cameraErrorMessage(error: unknown): string {
  const name = error instanceof DOMException || error instanceof Error ? error.name : ''
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return 'The camera is blocked. Allow camera access for this site in the browser settings, or type the code below.'
  }
  if (name === 'NotFoundError' || name === 'OverconstrainedError') {
    return 'No camera was found on this device. Type the code below.'
  }
  return 'The camera could not start. Type the code below.'
}

/** Width from which the till is a laptop screen: no Scan button there (C3). Matches Tailwind md. */
export const WIDE_SCREEN_QUERY = '(min-width: 768px)'

/**
 * Whether to show the big Scan button (C3): only on phone-width screens with a camera. While the
 * camera check is still running (null) a phone keeps the button; the code box is always there.
 */
export function shouldOfferScan({ wide, hasCamera }: { wide: boolean; hasCamera: boolean | null }): boolean {
  return !wide && hasCamera !== false
}

/** Whether the device has any camera; null when the browser cannot tell. */
export async function detectCamera(media: Pick<MediaDevices, 'enumerateDevices'> | undefined): Promise<boolean | null> {
  if (!media?.enumerateDevices) return null
  try {
    return (await media.enumerateDevices()).some((d) => d.kind === 'videoinput')
  } catch {
    return null
  }
}
