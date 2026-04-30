export type PetMood =
  | 'BunnyIdle'
  | 'BunnySleep'
  | 'BunnySitting'
  | 'BunnyHurt'
  | 'BunnyDead'
  | 'BunnyCarrotSkill'

export interface PetState {
  health: number
  mood: PetMood
  updatedAt: number
}

export interface Task {
  id: string
  title: string
  completed: boolean
  completedAt?: number
}

export interface SessionState {
  tabId: number
  url: string
  startedAt: number
  focusLimitAt: number
  inPenaltyLoop: boolean
  penaltyTickCount: number
  lastPenaltyAt?: number
}

export interface AppStorage {
  petState: PetState
  tasks: Task[]
  activeSession?: SessionState
  lastDistractingSiteExitAt?: number
  bonusSafeMinutes: number
}
