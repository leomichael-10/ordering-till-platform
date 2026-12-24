'use client'

import { useEffect, useState } from 'react'

type InstallPromptEvent = Event & { prompt: () => Promise<void> }

/** Puts this business's app on the home screen: one tap where the browser allows it, steps where not. */
export function InstallApp() {
  const [promptEvent, setPromptEvent] = useState<InstallPromptEvent | null>(null)
  const [mode, setMode] = useState<'hidden' | 'ios' | 'other'>('hidden')

  useEffect(() => {
    if (window.matchMedia('(display-mode: standalone)').matches) return
    const isIos = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
    setMode(isIos ? 'ios' : 'other')
    const onPrompt = (event: Event) => {
      event.preventDefault()
      setPromptEvent(event as InstallPromptEvent)
    }
    const onInstalled = () => setMode('hidden')
    window.addEventListener('beforeinstallprompt', onPrompt)
    window.addEventListener('appinstalled', onInstalled)
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt)
      window.removeEventListener('appinstalled', onInstalled)
    }
  }, [])

  if (mode === 'hidden') return null
  return (
    <div className="mt-6 border-t border-line pt-4 text-center text-sm text-ink-soft">
      {promptEvent ? (
        <button
          type="button"
          onClick={async () => {
            await promptEvent.prompt()
            setPromptEvent(null)
          }}
          className="w-full rounded-full border border-line px-4 font-semibold text-ink"
        >
          تثبيت التطبيق · Install app
        </button>
      ) : mode === 'ios' ? (
        <p>للتثبيت: مشاركة ← إضافة إلى الشاشة الرئيسية<br />To install in Safari: Share, then Add to Home Screen</p>
      ) : (
        <p>للتثبيت: قائمة المتصفح ← تثبيت التطبيق<br />To install: browser menu, then Install app or Add to Home screen</p>
      )}
    </div>
  )
}
