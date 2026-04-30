import { PET_MOOD_TIMELINE_MINUTES, TIME_UNIT_MS } from '@/shared/constants'
import { MESSAGE_TYPE, type ExtensionMessage } from '@/shared/messages'
import { STORAGE_KEYS } from '@/shared/storageKeys'
import type { PetMood, SessionState } from '@/shared/types'
import { useEffect, useMemo, useState } from 'react'

const MOOD_ASSET_BY_NAME: Record<PetMood, string> = {
  BunnyIdle: chrome.runtime.getURL('public/assets/pet/BunnyIdle.gif'),
  BunnySleep: chrome.runtime.getURL('public/assets/pet/BunnySleep.gif'),
  BunnySitting: chrome.runtime.getURL('public/assets/pet/BunnySitting.gif'),
  BunnyHurt: chrome.runtime.getURL('public/assets/pet/BunnyHurt.gif'),
  BunnyDead: chrome.runtime.getURL('public/assets/pet/BunnyDead.gif'),
  BunnyCarrotSkill: chrome.runtime.getURL('public/assets/pet/BunnyCarrotSkill.gif'),
}

function getMoodFromElapsedMinutes(elapsedMinutes: number): PetMood {
  if (elapsedMinutes >= PET_MOOD_TIMELINE_MINUTES.preLimitIdleAt) return 'BunnyIdle'
  if (elapsedMinutes >= PET_MOOD_TIMELINE_MINUTES.sittingAt) return 'BunnySitting'
  if (elapsedMinutes >= PET_MOOD_TIMELINE_MINUTES.sleepAt) return 'BunnySleep'
  return 'BunnyIdle'
}

function App() {
  const [elapsedUnits, setElapsedUnits] = useState(0)
  const [sessionStartedAt, setSessionStartedAt] = useState(() => Date.now())
  const [forcedMood, setForcedMood] = useState<PetMood | null>(null)
  const [speechBubbleText, setSpeechBubbleText] = useState('')
  const [isShaking, setIsShaking] = useState(false)
  const [isBlocking, setIsBlocking] = useState(false)
  const timelineMood = useMemo(() => getMoodFromElapsedMinutes(elapsedUnits), [elapsedUnits])
  const mood = forcedMood ?? timelineMood

  useEffect(() => {
    const timer = window.setInterval(() => {
      const elapsed = Math.floor((Date.now() - sessionStartedAt) / TIME_UNIT_MS)
      setElapsedUnits(elapsed)
    }, 1000)

    return () => window.clearInterval(timer)
  }, [sessionStartedAt])

  useEffect(() => {
    void chrome.storage.local.get(STORAGE_KEYS.activeSession).then((result) => {
      const active = result[STORAGE_KEYS.activeSession] as SessionState | undefined
      if (active?.startedAt != null) {
        setSessionStartedAt(active.startedAt)
        setElapsedUnits(Math.floor((Date.now() - active.startedAt) / TIME_UNIT_MS))
      }
    })

    const onStorageChanged = (
      changes: Record<string, chrome.storage.StorageChange>,
      areaName: string,
    ) => {
      if (areaName !== 'local') return
      const change = changes[STORAGE_KEYS.activeSession]
      if (!change) return
      const next = change.newValue as SessionState | undefined
      if (next?.startedAt != null) {
        setSessionStartedAt(next.startedAt)
        setElapsedUnits(Math.floor((Date.now() - next.startedAt) / TIME_UNIT_MS))
      }
    }

    chrome.storage.onChanged.addListener(onStorageChanged)
    return () => chrome.storage.onChanged.removeListener(onStorageChanged)
  }, [])

  useEffect(() => {
    void chrome.runtime.sendMessage({ type: MESSAGE_TYPE.CONTENT_READY })
    // Give background one more chance shortly after mount.
    window.setTimeout(() => {
      void chrome.runtime.sendMessage({ type: MESSAGE_TYPE.CONTENT_READY })
    }, 250)

    const handleMessage = (message: ExtensionMessage) => {
      if (message.type === MESSAGE_TYPE.PET_PASSIVE) {
        setForcedMood(null)
        setIsBlocking(false)
        setSpeechBubbleText('')
        return
      }

      if (message.type === MESSAGE_TYPE.REALITY_CHECK) {
        setForcedMood('BunnySitting')
        setSpeechBubbleText('You are close to hurting me...')
        return
      }

      if (message.type === MESSAGE_TYPE.PET_HURT) {
        setForcedMood('BunnyHurt')
        setIsBlocking(false)
        setIsShaking(true)
        setSpeechBubbleText("you're hurting me 😔, take a break")
        window.setTimeout(() => setIsShaking(false), 450)
        return
      }

      if (message.type === MESSAGE_TYPE.PET_DEAD) {
        setForcedMood('BunnyDead')
        setIsBlocking(true)
        setSpeechBubbleText('You ignored me until I died. Leave now and take a break.')
        return
      }

      if (message.type === MESSAGE_TYPE.PET_HEAL) {
        setForcedMood('BunnyCarrotSkill')
        setIsBlocking(false)
        setSpeechBubbleText('yum! carrot power, thank you 💖')
        window.setTimeout(() => {
          // Return control to timeline mood after brief carrot animation.
          setForcedMood(null)
          setSpeechBubbleText('')
        }, 1200)
        return
      }

      if (message.type === MESSAGE_TYPE.SESSION_RESET) {
        setSessionStartedAt(message.payload.startedAt)
        setElapsedUnits(0)
        setForcedMood(null)
        setIsBlocking(false)
        setSpeechBubbleText('')
      }
    }

    chrome.runtime.onMessage.addListener(handleMessage)
    return () => chrome.runtime.onMessage.removeListener(handleMessage)
  }, [])

  async function closeCurrentTab(): Promise<void> {
    await chrome.runtime.sendMessage({ type: MESSAGE_TYPE.CLOSE_CURRENT_TAB })
  }

  return (
    <div className={`pet-shell ${isBlocking ? 'blocking' : ''}`} role="status" aria-live="polite">
      {isBlocking && <div className="blocker-backdrop" />}
      {speechBubbleText && <p className="speech-bubble">{speechBubbleText}</p>}
      <div className={`pet-card ${isShaking ? 'pet-shake' : ''}`}>
        <img src={MOOD_ASSET_BY_NAME[mood]} alt={mood} className="pet-gif" />
        <p className="pet-label">{"Bunny 🐇"}</p>
        {isBlocking && (
          <button type="button" className="blocker-button" onClick={() => void closeCurrentTab()}>
            Leave this site
          </button>
        )}
      </div>
    </div>
  )
}

export default App
