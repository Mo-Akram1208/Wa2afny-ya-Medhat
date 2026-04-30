export const DEFAULT_RULES = {
  focusLimitMinutes: 30,
  penaltyIntervalMinutes: 2,
  breakResetMinutes: 10,
  damagePerTick: 8,
  healPerTask: 15,
  bonusSafeMinutesPerTask: 5,
} as const

export const DEFAULT_DAILY_TASKS = [
  { id: 'task-dishes', title: 'Wash the dishes', completed: false },
  { id: 'task-League', title: 'Grind That Rank Up', completed: false },
  { id: 'task-Sleep', title: 'Go Sleep', completed: false },
] as const

// Treat "minutes" as "seconds" while testing.
export const DEBUG_USE_SECONDS = true
export const TIME_UNIT_MS = DEBUG_USE_SECONDS ? 1000 : 60_000

export const PET_MOOD_TIMELINE_MINUTES = {
  sleepAt: 10,
  sittingAt: 28,
  preLimitIdleAt: 29,
} as const

export const PET_LIMITS = {
  minHealth: 0,
  maxHealth: 100,
  startingHealth: 100,
} as const

export const DISTRACTING_HOST_PATTERNS = [
  '*://*.youtube.com/*',
  '*://*.tiktok.com/*',
  '*://*.twitter.com/*',
  '*://*.x.com/*',
] as const

export const DISTRACTING_HOSTS = ['youtube.com', 'tiktok.com', 'twitter.com', 'x.com'] as const

export const ALARM_PREFIX = {
  focusLimit: 'focus-limit',
  penalty: 'penalty',
  breakReset: 'break-reset',
} as const
