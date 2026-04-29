import { ALARM_PREFIX, DEFAULT_RULES, DISTRACTING_HOSTS, PET_LIMITS, TIME_UNIT_MS } from '@/shared/constants'
import { MESSAGE_TYPE } from '@/shared/messages'

function alarmName(prefix: string, tabId: number): string {
  return `${prefix}:${tabId}`
}

function parseTabIdFromAlarm(name: string): number | null {
  const parts = name.split(':')
  if (parts.length !== 2) return null
  const parsed = Number(parts[1])
  return Number.isNaN(parsed) ? null : parsed
}

function isDistractingUrl(url?: string): boolean {
  if (!url) return false

  try {
    const host = new URL(url).hostname
    return DISTRACTING_HOSTS.some((targetHost) => host === targetHost || host.endsWith(`.${targetHost}`))
  } catch {
    return false
  }
}

async function sendMessageSafe(tabId: number, message: unknown): Promise<void> {
  try {
    await chrome.tabs.sendMessage(tabId, message)
  } catch {
    // Content script may not be ready yet. Safe to ignore.
  }
}

async function ensurePetState(): Promise<{ health: number }> {
  const result = await chrome.storage.local.get('petState')
  if (result.petState?.health !== undefined) return result.petState as { health: number }

  const initialPetState = {
    health: PET_LIMITS.startingHealth,
    mood: 'BunnyIdle',
    updatedAt: Date.now(),
  }
  await chrome.storage.local.set({ petState: initialPetState })
  return initialPetState
}

async function trackDistractingTab(tabId: number, url: string): Promise<void> {
  const now = Date.now()
  const focusLimitAt = now + DEFAULT_RULES.focusLimitMinutes * TIME_UNIT_MS

  await chrome.storage.local.set({
    activeSession: {
      tabId,
      url,
      startedAt: now,
      focusLimitAt,
      inPenaltyLoop: false,
      penaltyTickCount: 0,
    },
  })

  await chrome.alarms.clear(alarmName(ALARM_PREFIX.penalty, tabId))
  await chrome.alarms.create(alarmName(ALARM_PREFIX.focusLimit, tabId), { when: focusLimitAt })
  await sendMessageSafe(tabId, { type: MESSAGE_TYPE.PET_PASSIVE })
}

async function maybeTrackFromTabId(tabId: number): Promise<void> {
  if (tabId < 0) return
  const tab = await chrome.tabs.get(tabId)
  if (!isDistractingUrl(tab.url)) return
  await trackDistractingTab(tabId, tab.url as string)
}

chrome.tabs.onActivated.addListener(async ({ tabId }) => {
  await maybeTrackFromTabId(tabId)
})

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  if (!changeInfo.url && changeInfo.status !== 'complete') return
  if (!isDistractingUrl(tab.url)) return
  await trackDistractingTab(tabId, tab.url as string)
})

chrome.alarms.onAlarm.addListener(async (alarm) => {
  const tabId = parseTabIdFromAlarm(alarm.name)
  if (tabId === null) return

  if (alarm.name.startsWith(ALARM_PREFIX.focusLimit)) {
    await sendMessageSafe(tabId, {
      type: MESSAGE_TYPE.REALITY_CHECK,
      payload: { reason: 'focus_limit_reached' },
    })
    await chrome.alarms.create(alarmName(ALARM_PREFIX.penalty, tabId), {
      periodInMinutes: DEFAULT_RULES.penaltyIntervalMinutes / 60,
    })
    return
  }

  if (alarm.name.startsWith(ALARM_PREFIX.penalty)) {
    const petState = await ensurePetState()
    const nextHealth = Math.max(PET_LIMITS.minHealth, petState.health - DEFAULT_RULES.damagePerTick)
    await chrome.storage.local.set({
      petState: {
        ...petState,
        health: nextHealth,
        mood: 'BunnyHurt',
        updatedAt: Date.now(),
      },
    })

    await sendMessageSafe(tabId, {
      type: MESSAGE_TYPE.PET_HURT,
      payload: { damage: DEFAULT_RULES.damagePerTick, health: nextHealth },
    })
  }
})
