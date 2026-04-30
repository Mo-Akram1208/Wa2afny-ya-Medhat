import { PET_MOOD_TIMELINE_MINUTES, TIME_UNIT_MS } from '@/shared/constants'
import { MESSAGE_TYPE, type ExtensionMessage } from '@/shared/messages'
import type { PetMood } from '@/shared/types'
import { useEffect, useMemo, useState } from 'react'

const MOOD_ASSET_BY_NAME: Record<PetMood, string> = {
  BunnyIdle: chrome.runtime.getURL('assets/pet/BunnyIdle.gif'),
  BunnySleep: chrome.runtime.getURL('assets/pet/BunnySleep.gif'),
  BunnySitting: chrome.runtime.getURL('assets/pet/BunnySitting.gif'),
  BunnyHurt: chrome.runtime.getURL('assets/pet/BunnyHurt.gif'),
  BunnyDead: chrome.runtime.getURL('assets/pet/BunnyDead.gif'),
  BunnyCarrotSkill: chrome.runtime.getURL('assets/pet/BunnyCarrotSkill.gif'),
}

function getMoodFromElapsedMinutes(elapsedMinutes: number): PetMood {
  if (elapsedMinutes >= 30) return 'BunnyHurt'
  if (elapsedMinutes >= PET_MOOD_TIMELINE_MINUTES.preLimitIdleAt) return 'BunnyIdle'
  if (elapsedMinutes >= PET_MOOD_TIMELINE_MINUTES.sittingAt) return 'BunnySitting'
  if (elapsedMinutes >= PET_MOOD_TIMELINE_MINUTES.sleepAt) return 'BunnySleep'
  return 'BunnyIdle'
}

function App() {
  const [elapsedUnits, setElapsedUnits] = useState(0)
  const [forcedMood, setForcedMood] = useState<PetMood | null>(null)
  const [speechBubbleText, setSpeechBubbleText] = useState('')
  const [isShaking, setIsShaking] = useState(false)
  const [isBlocking, setIsBlocking] = useState(false)
  const timelineMood = useMemo(() => getMoodFromElapsedMinutes(elapsedUnits), [elapsedUnits])
  const mood = forcedMood ?? timelineMood

  useEffect(() => {
    const startedAt = Date.now()
    const timer = window.setInterval(() => {
      const elapsed = Math.floor((Date.now() - startedAt) / TIME_UNIT_MS)
      setElapsedUnits(elapsed)
    }, 1000)

    return () => window.clearInterval(timer)
  }, [])

  useEffect(() => {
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
        const isDead = message.payload.health <= 0
        setForcedMood(isDead ? 'BunnyDead' : 'BunnyHurt')
        setIsBlocking(isDead)
        setIsShaking(true)
        setSpeechBubbleText(
          isDead ? 'You ignored me until I died. Leave now and take a break.' : "you're hurting me 😔, take a break",
        )
        window.setTimeout(() => setIsShaking(false), 450)
        return
      }
      if (message.type === MESSAGE_TYPE.PET_HEAL) {
        setForcedMood('BunnyCarrotSkill')
        setIsBlocking(false)
        setSpeechBubbleText('yum! carrot power, thank you 💖')
        window.setTimeout(() => setForcedMood('BunnyIdle'), 1200)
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
