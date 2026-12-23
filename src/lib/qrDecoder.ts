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
