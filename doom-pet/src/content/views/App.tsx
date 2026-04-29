import { PET_MOOD_TIMELINE_MINUTES, TIME_UNIT_MS } from '@/shared/constants'
import { MESSAGE_TYPE, type ExtensionMessage } from '@/shared/messages'
import type { PetMood } from '@/shared/types'
import { useEffect, useMemo, useState } from 'react'

const MOOD_ASSET_BY_NAME: Record<PetMood, string> = {
  BunnyIdle: chrome.runtime.getURL('assets/pet/BunnyIdle.gif'),
  BunnySleep: chrome.runtime.getURL('assets/pet/BunnySleep.gif'),
  BunnySitting: chrome.runtime.getURL('assets/pet/BunnySitting.gif'),
  BunnyHurt: chrome.runtime.getURL('assets/pet/BunnyHurt.gif'),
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
        setSpeechBubbleText('')
        return
      }

      if (message.type === MESSAGE_TYPE.REALITY_CHECK) {
        setSpeechBubbleText("That's enough for now.")
        return
      }

      if (message.type === MESSAGE_TYPE.PET_HURT) {
        setForcedMood('BunnyHurt')
        setIsShaking(true)
        setSpeechBubbleText("you're hurting me 😔")
        window.setTimeout(() => setIsShaking(false), 450)
      }
    }

    chrome.runtime.onMessage.addListener(handleMessage)
    return () => chrome.runtime.onMessage.removeListener(handleMessage)
  }, [])

  return (
    <div className="pet-shell" role="status" aria-live="polite">
      {speechBubbleText && <p className="speech-bubble">{speechBubbleText}</p>}
      <div className={`pet-card ${isShaking ? 'pet-shake' : ''}`}>
        <img src={MOOD_ASSET_BY_NAME[mood]} alt={mood} className="pet-gif" />
        <p className="pet-label">{"Bunny 🐇"}</p>
        {/*<p className="pet-label">{mood}</p>*/}
      </div>
    </div>
  )
}

export default App
