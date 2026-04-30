import { ALARM_PREFIX, DEFAULT_DAILY_TASKS, DEFAULT_RULES, DISTRACTING_HOSTS, PENALTY_DEATH_TICKS, TIME_UNIT_MS } from '@/shared/constants'
import { MESSAGE_TYPE, type ExtensionMessage } from '@/shared/messages'
import { STORAGE_KEYS } from '@/shared/storageKeys'
import type { SessionState, Task } from '@/shared/types'

const tabTrackingLocks = new Map<number, Promise<void>>()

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
  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      await chrome.tabs.sendMessage(tabId, message)
      return
    } catch (error) {
      const messageText = error instanceof Error ? error.message : String(error)
      if (messageText.includes('Receiving end does not exist')) {
        await new Promise((resolve) => setTimeout(resolve, 150))
        continue
      }
      console.warn('[doom-pet] failed to send tab message', { tabId, error: messageText })
      return
    }
  }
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
  await ensureTaskState()
  const result = await chrome.storage.local.get(STORAGE_KEYS.siteLastLeftByHost)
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

async function scheduleSessionWatchdog(): Promise<void> {
  await chrome.alarms.create(ALARM_PREFIX.watchdog, {
    when: Date.now() + TIME_UNIT_MS,
  })
}

async function applyFocusLimitReached(tabId: number): Promise<void> {
  const activeSession = await getActiveSession()
  if (!activeSession || activeSession.tabId !== tabId) return
  await chrome.storage.local.set({
    [STORAGE_KEYS.activeSession]: {
      ...activeSession,
      inPenaltyLoop: true,
    } satisfies SessionState,
  })
  await sendMessageSafe(tabId, {
    type: MESSAGE_TYPE.REALITY_CHECK,
    payload: { reason: 'focus_limit_reached' },
  })
  await scheduleNextPenaltyTick(tabId)
}

async function ensureSessionAlarms(tabId: number, session: SessionState): Promise<void> {
  const alarms = await chrome.alarms.getAll()
  const focusAlarmName = alarmName(ALARM_PREFIX.focusLimit, tabId)
  const penaltyAlarmName = alarmName(ALARM_PREFIX.penalty, tabId)
  const focusAlarm = alarms.find((a) => a.name === focusAlarmName)
  const hasPenalty = alarms.some((a) => a.name === penaltyAlarmName)
  const now = Date.now()

  if (!session.inPenaltyLoop) {
    if (now >= session.focusLimitAt) {
      await chrome.alarms.clear(focusAlarmName)
      await applyFocusLimitReached(tabId)
      return
    }

    const focusDriftMs = focusAlarm ? Math.abs(focusAlarm.scheduledTime - session.focusLimitAt) : Number.POSITIVE_INFINITY
    const isFocusAlarmValid = focusAlarm !== undefined && focusDriftMs < 1000

    if (!isFocusAlarmValid) {
      await chrome.alarms.clear(focusAlarmName)
      await chrome.alarms.create(focusAlarmName, { when: session.focusLimitAt })
    }
    return
  }

  if (!hasPenalty) {
    await scheduleNextPenaltyTick(tabId)
  }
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

async function recoverTrackingFromOpenTabs(): Promise<void> {
  const tabs = await chrome.tabs.query({ active: true })
  const distractingTab = tabs.find((tab) => tab.id !== undefined && isDistractingUrl(tab.url))
  if (distractingTab?.id && distractingTab.url) {
    await trackDistractingTab(distractingTab.id, distractingTab.url)
  }
  await scheduleSessionWatchdog()
}

async function handleTaskCompletion(taskId: string): Promise<{ ok: boolean; message: string }> {
  const result = await chrome.storage.local.get([
    STORAGE_KEYS.tasks,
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

  const now = Date.now()

  const updates: Record<string, unknown> = {
    [STORAGE_KEYS.tasks]: nextTasks,
  }

  const activeSession = await getActiveSession()
  if (activeSession) {
    const refreshedFocusLimitAt = now + DEFAULT_RULES.focusLimitMinutes * TIME_UNIT_MS
    updates[STORAGE_KEYS.activeSession] = {
      ...activeSession,
      startedAt: now,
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
      type: MESSAGE_TYPE.SESSION_RESET,
      payload: { startedAt: now, reason: 'task_completed' },
    })
    await sendMessageSafe(activeTabId, {
      type: MESSAGE_TYPE.PET_HEAL,
      payload: { taskId },
    })
  }

  return { ok: true, message: 'Task completed: timer reset to full' }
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
  ) {
    await chrome.alarms.clear(alarmName(ALARM_PREFIX.breakReset, tabId))
    const sessionToUse: SessionState = existingSession.url === url
      ? existingSession
      : { ...existingSession, url }
    if (existingSession.url !== url) {
      await chrome.storage.local.set({ [STORAGE_KEYS.activeSession]: sessionToUse })
    }
    await ensureSessionAlarms(tabId, sessionToUse)
    return
  }

  if (!isFreshSession) {
    await chrome.alarms.clear(alarmName(ALARM_PREFIX.breakReset, tabId))
    await sendMessageSafe(tabId, {
      type: MESSAGE_TYPE.PET_DEAD,
      payload: { tickCount: PENALTY_DEATH_TICKS },
    })
    return
  }

  const focusLimitAt = now + DEFAULT_RULES.focusLimitMinutes * TIME_UNIT_MS

  await chrome.alarms.clear(alarmName(ALARM_PREFIX.breakReset, tabId))
  const nextSession: SessionState = {
    tabId,
    url,
    startedAt: now,
    focusLimitAt,
    inPenaltyLoop: false,
    penaltyTickCount: 0,
    lastPenaltyAt: undefined,
  }
  const updates: Record<string, unknown> = {
    [STORAGE_KEYS.activeSession]: nextSession,
  }
  await chrome.storage.local.set(updates)

  await chrome.alarms.clear(alarmName(ALARM_PREFIX.penalty, tabId))
  await ensureSessionAlarms(tabId, nextSession)
  await sendMessageSafe(tabId, { type: MESSAGE_TYPE.PET_PASSIVE })
  await sendMessageSafe(tabId, {
    type: MESSAGE_TYPE.SESSION_RESET,
    payload: { startedAt: now, reason: 'new_session' },
  })
}

async function trackDistractingTabSerial(tabId: number, url: string): Promise<void> {
  const previous = tabTrackingLocks.get(tabId) ?? Promise.resolve()
  const current = previous
    .catch(() => undefined)
    .then(() => trackDistractingTab(tabId, url))
    .finally(() => {
      if (tabTrackingLocks.get(tabId) === current) {
        tabTrackingLocks.delete(tabId)
      }
    })
  tabTrackingLocks.set(tabId, current)
  await current
}

async function maybeTrackFromTabId(tabId: number): Promise<void> {
  if (tabId < 0) return
  const tab = await chrome.tabs.get(tabId)
  if (!isDistractingUrl(tab.url)) {
    await startBreakForActiveSession()
    return
  }
  await trackDistractingTabSerial(tabId, tab.url as string)
}

chrome.tabs.onActivated.addListener(async ({ tabId }) => {
  await maybeTrackFromTabId(tabId)
})

chrome.runtime.onInstalled.addListener(() => {
  void bootstrapStorageState().then(() => recoverTrackingFromOpenTabs())
})

chrome.runtime.onStartup.addListener(() => {
  void bootstrapStorageState().then(() => recoverTrackingFromOpenTabs())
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
  if (alarm.name === ALARM_PREFIX.watchdog) {
    const activeSession = await getActiveSession()
    if (activeSession) {
      await ensureSessionAlarms(activeSession.tabId, activeSession)
    }
    await scheduleSessionWatchdog()
    return
  }

  const tabId = parseTabIdFromAlarm(alarm.name)
  if (tabId === null) return

  if (alarm.name.startsWith(ALARM_PREFIX.focusLimit)) {
    const activeSession = await getActiveSession()
    if (!activeSession || activeSession.tabId !== tabId) {
      await chrome.alarms.clear(alarm.name)
      return
    }
    await applyFocusLimitReached(tabId)
    return
  }

  if (alarm.name.startsWith(ALARM_PREFIX.penalty)) {
    const state = await chrome.storage.local.get([
      STORAGE_KEYS.activeSession,
    ])
    const activeSession = state[STORAGE_KEYS.activeSession] as SessionState | undefined
    if (!activeSession || activeSession.tabId !== tabId) {
      await chrome.alarms.clear(alarm.name)
      return
    }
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
      ...(nextSession ? { [STORAGE_KEYS.activeSession]: nextSession } : {}),
    })

    if (nextPenaltyTickCount >= PENALTY_DEATH_TICKS) {
      await sendMessageSafe(tabId, {
        type: MESSAGE_TYPE.PET_DEAD,
        payload: { tickCount: nextPenaltyTickCount },
      })
      await chrome.alarms.clear(alarmName(ALARM_PREFIX.penalty, tabId))
      return
    }

    await sendMessageSafe(tabId, {
      type: MESSAGE_TYPE.PET_HURT,
      payload: { tickCount: nextPenaltyTickCount },
    })
    await scheduleNextPenaltyTick(tabId)
  }

  if (alarm.name.startsWith(ALARM_PREFIX.breakReset)) {
    await clearActiveSession(tabId)
    await sendMessageSafe(tabId, {
      type: MESSAGE_TYPE.SESSION_RESET,
      payload: { startedAt: Date.now(), reason: 'break_complete' },
    })
  }
})

chrome.runtime.onMessage.addListener((message: ExtensionMessage, _sender, sendResponse) => {
  if (message.type === MESSAGE_TYPE.CONTENT_READY) {
    const senderTabId = _sender.tab?.id
    if (senderTabId) {
      void maybeTrackFromTabId(senderTabId)
    }
    sendResponse({ ok: true })
    return
  }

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
