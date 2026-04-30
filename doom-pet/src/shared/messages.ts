export const MESSAGE_TYPE = {
  PET_PASSIVE: 'PET_PASSIVE',
  REALITY_CHECK: 'REALITY_CHECK',
  PET_HURT: 'PET_HURT',
  PET_HEAL: 'PET_HEAL',
  SESSION_RESET: 'SESSION_RESET',
  COMPLETE_TASK: 'COMPLETE_TASK',
  CLOSE_CURRENT_TAB: 'CLOSE_CURRENT_TAB',
} as const

export type MessageType = (typeof MESSAGE_TYPE)[keyof typeof MESSAGE_TYPE]

export type ExtensionMessage =
  | { type: typeof MESSAGE_TYPE.PET_PASSIVE }
  | { type: typeof MESSAGE_TYPE.REALITY_CHECK; payload: { reason: 'focus_limit_reached' } }
  | { type: typeof MESSAGE_TYPE.PET_HURT; payload: { damage: number; health: number } }
  | { type: typeof MESSAGE_TYPE.PET_HEAL; payload: { heal: number; health: number } }
  | { type: typeof MESSAGE_TYPE.SESSION_RESET; payload: { reason: 'break_complete' | 'manual' } }
  | { type: typeof MESSAGE_TYPE.COMPLETE_TASK; payload: { taskId: string } }
  | { type: typeof MESSAGE_TYPE.CLOSE_CURRENT_TAB }
