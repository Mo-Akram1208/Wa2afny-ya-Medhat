import { ALARM_PREFIX, DEFAULT_DAILY_TASKS, DEFAULT_RULES, DISTRACTING_HOSTS, PET_LIMITS, TIME_UNIT_MS } from '@/shared/constants'
import { MESSAGE_TYPE, type ExtensionMessage } from '@/shared/messages'
import { STORAGE_KEYS } from '@/shared/storageKeys'
import type { PetState, SessionState, Task } from '@/shared/types'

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

function getHost(url: string): string | null {
  try {
    return new URL(url).hostname
  } catch {
    return null
  }
}

async function sendMessageSafe(tabId: number, message: unknown): Promise<void> {
  try {
    await chrome.tabs.sendMessage(tabId, message)
  } catch (error) {
    const messageText = error instanceof Error ? error.message : String(error)
    if (messageText.includes('Receiving end does not exist')) return
    console.warn('[doom-pet] failed to send tab message', { tabId, error: messageText })
  }
}

async function ensurePetState(): Promise<PetState> {
  const result = await chrome.storage.local.get(STORAGE_KEYS.petState)
  const storedPetState = result[STORAGE_KEYS.petState] as PetState | undefined
  if (
    storedPetState?.health !== undefined
    && Number.isFinite(storedPetState.health)
    && storedPetState.health >= PET_LIMITS.minHealth
    && storedPetState.health <= PET_LIMITS.maxHealth
  ) {
    return storedPetState
  }

  const initialPetState: PetState = {
    health: PET_LIMITS.startingHealth,
    mood: 'BunnyIdle',
    updatedAt: Date.now(),
  }
  await chrome.storage.local.set({ [STORAGE_KEYS.petState]: initialPetState })
  return initialPetState
}

async function ensureTaskState(): Promise<Task[]> {
  const result = await chrome.storage.local.get(STORAGE_KEYS.tasks)
  const storedTasks = result[STORAGE_KEYS.tasks] as Task[] | undefined
  if (storedTasks && storedTasks.length > 0) return storedTasks

  const initialTasks: Task[] = DEFAULT_DAILY_TASKS.map((task) => ({ ...task }))
  await chrome.storage.local.set({ [STORAGE_KEYS.tasks]: initialTasks })
  return initialTasks
}

async function bootstrapStorageState(): Promise<void> {
  await ensurePetState()
  await ensureTaskState()
  const result = await chrome.storage.local.get([
    STORAGE_KEYS.bonusSafeMinutes,
    STORAGE_KEYS.siteLastLeftByHost,
  ])
  if (result[STORAGE_KEYS.bonusSafeMinutes] === undefined) {
    await chrome.storage.local.set({ [STORAGE_KEYS.bonusSafeMinutes]: 0 })
  }
  if (result[STORAGE_KEYS.siteLastLeftByHost] === undefined) {
    await chrome.storage.local.set({ [STORAGE_KEYS.siteLastLeftByHost]: {} })
  }
}

function penaltyIntervalMs(): number {
  return DEFAULT_RULES.penaltyIntervalMinutes * TIME_UNIT_MS
}

function breakResetMs(): number {
  return DEFAULT_RULES.breakResetMinutes * TIME_UNIT_MS
}

async function scheduleNextPenaltyTick(tabId: number): Promise<void> {
  await chrome.alarms.create(alarmName(ALARM_PREFIX.penalty, tabId), {
    when: Date.now() + penaltyIntervalMs(),
  })
}

async function scheduleBreakReset(tabId: number): Promise<void> {
  await chrome.alarms.create(alarmName(ALARM_PREFIX.breakReset, tabId), {
    when: Date.now() + breakResetMs(),
  })
}

async function getActiveSession(): Promise<SessionState | undefined> {
  const result = await chrome.storage.local.get(STORAGE_KEYS.activeSession)
  return result[STORAGE_KEYS.activeSession] as SessionState | undefined
}

async function startBreakForActiveSession(): Promise<void> {
  const activeSession = await getActiveSession()
  if (!activeSession) return
  const host = getHost(activeSession.url)

  await chrome.alarms.clear(alarmName(ALARM_PREFIX.focusLimit, activeSession.tabId))
  await chrome.alarms.clear(alarmName(ALARM_PREFIX.penalty, activeSession.tabId))
  await scheduleBreakReset(activeSession.tabId)
  const updates: Record<string, unknown> = {
    [STORAGE_KEYS.lastDistractingSiteExitAt]: Date.now(),
  }

  if (host) {
    const result = await chrome.storage.local.get(STORAGE_KEYS.siteLastLeftByHost)
    const siteLastLeftByHost = (result[STORAGE_KEYS.siteLastLeftByHost] as Record<string, number> | undefined) ?? {}
    siteLastLeftByHost[host] = Date.now()
    updates[STORAGE_KEYS.siteLastLeftByHost] = siteLastLeftByHost
  }

  await chrome.storage.local.set(updates)
}

async function clearActiveSession(tabId: number): Promise<void> {
  await chrome.alarms.clear(alarmName(ALARM_PREFIX.focusLimit, tabId))
  await chrome.alarms.clear(alarmName(ALARM_PREFIX.penalty, tabId))
  await chrome.alarms.clear(alarmName(ALARM_PREFIX.breakReset, tabId))
  await chrome.storage.local.remove([STORAGE_KEYS.activeSession, STORAGE_KEYS.lastDistractingSiteExitAt])
}

async function getActiveDistractingTabId(): Promise<number | null> {
  const tabs = await chrome.tabs.query({ active: true, currentWindow: true })
  const activeTab = tabs[0]
  if (!activeTab?.id || !isDistractingUrl(activeTab.url)) return null
  return activeTab.id
}

async function handleTaskCompletion(taskId: string): Promise<{ ok: boolean; message: string }> {
  const result = await chrome.storage.local.get([
    STORAGE_KEYS.tasks,
    STORAGE_KEYS.petState,
    STORAGE_KEYS.bonusSafeMinutes,
  ])

  const tasks = (result[STORAGE_KEYS.tasks] as Task[] | undefined) ?? []
  const taskIndex = tasks.findIndex((task) => task.id === taskId)
  if (taskIndex < 0) return { ok: false, message: 'Task not found' }
  if (tasks[taskIndex].completed) return { ok: false, message: 'Task already completed' }

  const nextTasks = [...tasks]
  nextTasks[taskIndex] = {
    ...nextTasks[taskIndex],
    completed: true,
    completedAt: Date.now(),
  }

  const petState = (result[STORAGE_KEYS.petState] as PetState | undefined) ?? (await ensurePetState())
  const nextHealth = Math.min(PET_LIMITS.maxHealth, petState.health + DEFAULT_RULES.healPerTask)

  const updates: Record<string, unknown> = {
    [STORAGE_KEYS.tasks]: nextTasks,
    [STORAGE_KEYS.petState]: {
      ...petState,
      health: nextHealth,
      mood: 'BunnyIdle',
      updatedAt: Date.now(),
    } satisfies PetState,
    [STORAGE_KEYS.bonusSafeMinutes]: 0,
  }

  const activeSession = await getActiveSession()
  if (activeSession) {
    const refreshedFocusLimitAt = Date.now() + DEFAULT_RULES.focusLimitMinutes * TIME_UNIT_MS
    updates[STORAGE_KEYS.activeSession] = {
      ...activeSession,
      focusLimitAt: refreshedFocusLimitAt,
      inPenaltyLoop: false,
      penaltyTickCount: 0,
      lastPenaltyAt: undefined,
    } satisfies SessionState
    await chrome.alarms.clear(alarmName(ALARM_PREFIX.penalty, activeSession.tabId))
    await chrome.alarms.create(alarmName(ALARM_PREFIX.focusLimit, activeSession.tabId), {
      when: refreshedFocusLimitAt,
    })
  }

  await chrome.storage.local.set(updates)

  const activeTabId = await getActiveDistractingTabId()
  if (activeTabId !== null) {
    await sendMessageSafe(activeTabId, {
      type: MESSAGE_TYPE.PET_HEAL,
      payload: { heal: DEFAULT_RULES.healPerTask, health: nextHealth },
    })
  }

  return { ok: true, message: 'Task completed, pet healed, timer reset to full' }
}

async function trackDistractingTab(tabId: number, url: string): Promise<void> {
  const now = Date.now()
  const host = getHost(url)
  if (!host) return

  await bootstrapStorageState()
  const storage = await chrome.storage.local.get([
    STORAGE_KEYS.siteLastLeftByHost,
    STORAGE_KEYS.activeSession,
  ])
  const siteLastLeftByHost = (storage[STORAGE_KEYS.siteLastLeftByHost] as Record<string, number> | undefined) ?? {}
  const existingSession = storage[STORAGE_KEYS.activeSession] as SessionState | undefined
  const lastLeft = siteLastLeftByHost[host]
  const isFreshSession = !lastLeft || now - lastLeft >= breakResetMs()

  if (
    existingSession
    && existingSession.tabId === tabId
    && getHost(existingSession.url) === host
    && !isFreshSession
  ) {
    await chrome.alarms.clear(alarmName(ALARM_PREFIX.breakReset, tabId))
    return
  }

  const focusLimitAt = isFreshSession || !existingSession
    ? now + DEFAULT_RULES.focusLimitMinutes * TIME_UNIT_MS
    : existingSession.focusLimitAt

  await chrome.alarms.clear(alarmName(ALARM_PREFIX.breakReset, tabId))
  const updates: Record<string, unknown> = {
    [STORAGE_KEYS.activeSession]: {
      tabId,
      url,
      startedAt: now,
      focusLimitAt,
      inPenaltyLoop: false,
      penaltyTickCount: 0,
      lastPenaltyAt: undefined,
    },
  }
  if (isFreshSession) {
    updates[STORAGE_KEYS.petState] = {
      health: PET_LIMITS.startingHealth,
      mood: 'BunnyIdle',
      updatedAt: Date.now(),
    } satisfies PetState
  }
  await chrome.storage.local.set(updates)

  await chrome.alarms.clear(alarmName(ALARM_PREFIX.penalty, tabId))
  await chrome.alarms.create(alarmName(ALARM_PREFIX.focusLimit, tabId), { when: focusLimitAt })
  await sendMessageSafe(tabId, { type: MESSAGE_TYPE.PET_PASSIVE })
}

async function maybeTrackFromTabId(tabId: number): Promise<void> {
  if (tabId < 0) return
  const tab = await chrome.tabs.get(tabId)
  if (!isDistractingUrl(tab.url)) {
    await startBreakForActiveSession()
    return
  }
  await trackDistractingTab(tabId, tab.url as string)
}

chrome.tabs.onActivated.addListener(async ({ tabId }) => {
  await maybeTrackFromTabId(tabId)
})

chrome.runtime.onInstalled.addListener(() => {
  void bootstrapStorageState()
})

chrome.runtime.onStartup.addListener(() => {
  void bootstrapStorageState()
})

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  if (!changeInfo.url && changeInfo.status !== 'complete') return
  if (!isDistractingUrl(tab.url)) {
    await startBreakForActiveSession()
    return
  }
  await trackDistractingTab(tabId, tab.url as string)
})

chrome.alarms.onAlarm.addListener(async (alarm) => {
  const tabId = parseTabIdFromAlarm(alarm.name)
  if (tabId === null) return

  if (alarm.name.startsWith(ALARM_PREFIX.focusLimit)) {
    const activeSession = await getActiveSession()
    if (activeSession?.tabId === tabId) {
      await chrome.storage.local.set({
        [STORAGE_KEYS.activeSession]: {
          ...activeSession,
          inPenaltyLoop: true,
        } satisfies SessionState,
      })
    }

    await sendMessageSafe(tabId, {
      type: MESSAGE_TYPE.REALITY_CHECK,
      payload: { reason: 'focus_limit_reached' },
    })
    await scheduleNextPenaltyTick(tabId)
    return
  }

  if (alarm.name.startsWith(ALARM_PREFIX.penalty)) {
    const state = await chrome.storage.local.get([
      STORAGE_KEYS.activeSession,
      STORAGE_KEYS.petState,
      STORAGE_KEYS.bonusSafeMinutes,
    ])
    const activeSession = state[STORAGE_KEYS.activeSession] as SessionState | undefined
    const petState = (state[STORAGE_KEYS.petState] as PetState | undefined) ?? (await ensurePetState())
    const bonusSafeMinutes = Number(state[STORAGE_KEYS.bonusSafeMinutes] ?? 0)

    if (bonusSafeMinutes > 0) {
      await chrome.storage.local.set({ [STORAGE_KEYS.bonusSafeMinutes]: 0 })
    }

    const nextHealth = Math.max(PET_LIMITS.minHealth, petState.health - DEFAULT_RULES.damagePerTick)
    const nextPenaltyTickCount = (activeSession?.penaltyTickCount ?? 0) + 1
    const nextSession: SessionState | undefined = activeSession
      ? {
          ...activeSession,
          inPenaltyLoop: true,
          penaltyTickCount: nextPenaltyTickCount,
          lastPenaltyAt: Date.now(),
        }
      : undefined

    await chrome.storage.local.set({
      [STORAGE_KEYS.petState]: {
        ...petState,
        health: nextHealth,
        mood: 'BunnyHurt',
        updatedAt: Date.now(),
      },
      ...(nextSession ? { [STORAGE_KEYS.activeSession]: nextSession } : {}),
    })

    await sendMessageSafe(tabId, {
      type: MESSAGE_TYPE.PET_HURT,
      payload: { damage: DEFAULT_RULES.damagePerTick, health: nextHealth },
    })
    await scheduleNextPenaltyTick(tabId)
  }

  if (alarm.name.startsWith(ALARM_PREFIX.breakReset)) {
    await clearActiveSession(tabId)
    await chrome.storage.local.set({
      [STORAGE_KEYS.petState]: {
        health: PET_LIMITS.startingHealth,
        mood: 'BunnyIdle',
        updatedAt: Date.now(),
      } satisfies PetState,
      [STORAGE_KEYS.bonusSafeMinutes]: 0,
    })
  }
})

chrome.runtime.onMessage.addListener((message: ExtensionMessage, _sender, sendResponse) => {
  if (message.type === MESSAGE_TYPE.CLOSE_CURRENT_TAB) {
    const senderTabId = _sender.tab?.id
    if (!senderTabId) {
      sendResponse({ ok: false, message: 'No sender tab id available' })
      return
    }
    void chrome.tabs.remove(senderTabId).then(
      () => sendResponse({ ok: true }),
      () => sendResponse({ ok: false, message: 'Failed to close tab' }),
    )
    return true
  }

  if (message.type !== MESSAGE_TYPE.COMPLETE_TASK) return

  void handleTaskCompletion(message.payload.taskId)
    .then((result) => sendResponse(result))
    .catch((error) => {
      const errorMessage = error instanceof Error ? error.message : 'Unknown completion error'
      sendResponse({ ok: false, message: errorMessage })
    })

  return true
})
