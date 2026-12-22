import { useState, useEffect } from 'react'
import { useAuth } from '../context/AuthContext'

const DISMISS_KEY = 'apnaclub_pwa_install_dismissed_at'
const DISMISS_COOLDOWN_MS = 3 * 24 * 60 * 60 * 1000 // 3 days

function isStandaloneMode() {
  if (typeof window === 'undefined') return false
  return (
    window.matchMedia?.('(display-mode: standalone)')?.matches ||
    window.navigator?.standalone === true
  )
}

function isIosSafari() {
  if (typeof window === 'undefined') return false
  const ua = window.navigator.userAgent || ''
  const isIos = /iphone|ipad|ipod/i.test(ua)
  const isSafari = /safari/i.test(ua) && !/crios|fxios|edgios/i.test(ua)
  return isIos && isSafari
}

export default function InstallAppBanner() {
  const { user } = useAuth()
  const [deferredPrompt, setDeferredPrompt] = useState(null)
  const [showIosGuide, setShowIosGuide] = useState(false)
  const [showIosDetails, setShowIosDetails] = useState(false)
  const [dismissed, setDismissed] = useState(() => {
    try {
      const saved = Number(localStorage.getItem(DISMISS_KEY) || 0)
      return saved > 0 && Date.now() - saved < DISMISS_COOLDOWN_MS
    } catch {
      return false
    }
  })

  useEffect(() => {
    if (isStandaloneMode()) return

    const onBeforeInstall = (e) => {
      e.preventDefault()
      setDeferredPrompt(e)
    }
    const onAppInstalled = () => {
      setDeferredPrompt(null)
      setShowIosGuide(false)
    }

    window.addEventListener('beforeinstallprompt', onBeforeInstall)
    window.addEventListener('appinstalled', onAppInstalled)

    if (isIosSafari()) {
      setShowIosGuide(true)
    }

    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall)
      window.removeEventListener('appinstalled', onAppInstalled)
    }
  }, [])

  if (dismissed || isStandaloneMode() || (!deferredPrompt && !showIosGuide)) {
    return null
  }

  const handleDismiss = () => {
    setDismissed(true)
    setShowIosDetails(false)
    try {
      localStorage.setItem(DISMISS_KEY, String(Date.now()))
    } catch {}
  }

  const handleInstallClick = async () => {
    if (deferredPrompt) {
      deferredPrompt.prompt()
      try {
        const choice = await deferredPrompt.userChoice
        if (choice?.outcome === 'accepted') {
          setDeferredPrompt(null)
        }
      } catch {}
      return
    }
    if (showIosGuide) {
      setShowIosDetails((prev) => !prev)
    }
  }

  return (
    <div
      className={`fixed right-3 left-3 sm:left-auto sm:w-96 z-30 transition-all ${
        user ? 'bottom-20 md:bottom-4' : 'bottom-4'
      }`}
    >
      <div className="bg-slate-900/95 backdrop-blur-md text-white rounded-2xl border border-emerald-500/40 shadow-2xl p-3 flex items-center gap-3">
        <img
          src="/icons/icon-192.png"
          alt="Apna Club"
          className="w-11 h-11 rounded-xl bg-white object-cover shrink-0 border border-amber-300/60 shadow-sm"
        />
        <div className="min-w-0 flex-1">
          <p className="text-xs font-extrabold text-white truncate">
            Apna Club मोबाइल ऐप इंस्टॉल करें
          </p>
          <p className="text-[11px] text-emerald-200 leading-tight mt-0.5">
            होम स्क्रीन से 1-टैप में सीधा खोलें (बिल्कुल फ्री)
          </p>
        </div>
        <button
          type="button"
          onClick={handleInstallClick}
          className="bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-black px-3 py-2 rounded-xl shrink-0 shadow-md transition-colors"
        >
          📲 Install
        </button>
        <button
          type="button"
          onClick={handleDismiss}
          aria-label="Close install banner"
          className="text-slate-400 hover:text-white text-sm px-1.5 py-1 rounded-lg shrink-0"
        >
          ✕
        </button>
      </div>

      {showIosDetails && (
        <div className="mt-2 bg-white text-slate-800 rounded-2xl border border-emerald-200 shadow-xl p-3 text-xs space-y-1">
          <p className="font-bold text-emerald-800">iPhone / Safari में इंस्टॉल करने का तरीका:</p>
          <p>1. नीचे Safari के <strong>Share (⬆️)</strong> बटन पर टैप करें</p>
          <p>2. स्क्रॉल करके <strong>"Add to Home Screen"</strong> चुनें और <strong>Add</strong> दबाएँ</p>
        </div>
      )}
    </div>
  )
}
