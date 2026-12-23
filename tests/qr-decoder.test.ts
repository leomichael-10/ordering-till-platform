import { describe, it, expect, vi } from 'vitest'
import { cameraErrorMessage, chooseDecoder, BACK_CAMERA } from '../src/lib/qrDecoder'

function detectorWith(formats: string[]) {
  return class {
    static async getSupportedFormats() {
      return formats
    }
  }
}

describe('chooseDecoder (C2)', () => {
  it("uses the browser's BarcodeDetector when it reads QR codes, without loading zxing", async () => {
    const loadZxing = vi.fn()
    expect(await chooseDecoder({ BarcodeDetector: detectorWith(['qr_code', 'ean_13']) }, loadZxing)).toBe('native')
    expect(loadZxing).not.toHaveBeenCalled()
  })

  it('loads zxing only when there is no BarcodeDetector (iPhone)', async () => {
    const loadZxing = vi.fn(async () => {})
    expect(await chooseDecoder({}, loadZxing)).toBe('zxing')
    expect(loadZxing).toHaveBeenCalledTimes(1)
  })

  it('loads zxing when BarcodeDetector exists but cannot read QR codes', async () => {
    const loadZxing = vi.fn(async () => {})
    expect(await chooseDecoder({ BarcodeDetector: detectorWith(['ean_13']) }, loadZxing)).toBe('zxing')
  })
})

describe('the camera (C2)', () => {
  it('asks for the back camera', () => {
    expect(BACK_CAMERA).toEqual({ video: { facingMode: { ideal: 'environment' } }, audio: false })
  })

  it('says plainly when the camera is blocked or missing, and offers the code box', () => {
    expect(cameraErrorMessage(new DOMException('denied', 'NotAllowedError'))).toMatch(/blocked.*type the code/i)
    expect(cameraErrorMessage(new DOMException('none', 'NotFoundError'))).toMatch(/no camera.*type the code/i)
    expect(cameraErrorMessage(new Error('weird'))).toMatch(/type the code/i)
  })
})
