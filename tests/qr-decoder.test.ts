import { describe, it, expect, vi } from 'vitest'
import { cameraErrorMessage, chooseDecoder, BACK_CAMERA, shouldOfferScan, detectCamera } from '../src/lib/qrDecoder'
import { parseLookupQuery } from '../src/lib/lookupQuery'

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

describe('shouldOfferScan (C3)', () => {
  it('offers Scan on a phone-width screen with a camera', () => {
    expect(shouldOfferScan({ wide: false, hasCamera: true })).toBe(true)
  })
  it('hides Scan on a wide screen, even with a webcam', () => {
    expect(shouldOfferScan({ wide: true, hasCamera: true })).toBe(false)
  })
  it('hides Scan when the device has no camera', () => {
    expect(shouldOfferScan({ wide: false, hasCamera: false })).toBe(false)
  })
  it('offers Scan while camera presence is still unknown on a phone', () => {
    expect(shouldOfferScan({ wide: false, hasCamera: null })).toBe(true)
  })
})

describe('parseLookupQuery keeps the code box working (C3)', () => {
  it('accepts the code with and without the prefix', () => {
    expect(parseLookupQuery('4K7P', 'CH')).toEqual({ code: 'CH-4K7P' })
    expect(parseLookupQuery('CH-4K7P', 'CH')).toEqual({ code: 'CH-4K7P' })
  })
})

describe('detectCamera (C3)', () => {
  const devices = (kinds: string[]) => ({ enumerateDevices: async () => kinds.map((kind) => ({ kind })) as MediaDeviceInfo[] })
  it('is false on a laptop with no camera', async () => {
    expect(await detectCamera(devices(['audioinput', 'audiooutput']))).toBe(false)
  })
  it('is true when there is a video input', async () => {
    expect(await detectCamera(devices(['videoinput']))).toBe(true)
  })
  it('is null when the browser cannot list devices', async () => {
    expect(await detectCamera(undefined)).toBe(null)
  })
})
