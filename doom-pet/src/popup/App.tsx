import { DEFAULT_DAILY_TASKS, PET_LIMITS } from '@/shared/constants'
import { MESSAGE_TYPE } from '@/shared/messages'
import { STORAGE_KEYS } from '@/shared/storageKeys'
import type { PetState, SessionState, Task } from '@/shared/types'
import { useEffect, useState } from 'react'
import './App.css'

export default function App() {
  const [tasks, setTasks] = useState<Task[]>([])
  const [petHealth, setPetHealth] = useState<number>(PET_LIMITS.startingHealth)
  const [newTaskTitle, setNewTaskTitle] = useState('')
  const [statusMessage, setStatusMessage] = useState('Complete tasks to heal Bunny')

  async function refreshFromStorage(): Promise<void> {
    const result = await chrome.storage.local.get([
      STORAGE_KEYS.tasks,
      STORAGE_KEYS.petState,
      STORAGE_KEYS.activeSession,
    ])

    const storedTasks = result[STORAGE_KEYS.tasks] as Task[] | undefined
    const storedPet = result[STORAGE_KEYS.petState] as PetState | undefined
    const activeSession = result[STORAGE_KEYS.activeSession] as SessionState | undefined

    if (!storedTasks || storedTasks.length === 0) {
      const initialTasks: Task[] = DEFAULT_DAILY_TASKS.map((task) => ({ ...task }))
      await chrome.storage.local.set({ [STORAGE_KEYS.tasks]: initialTasks })
      setTasks(initialTasks)
    } else {
      setTasks(storedTasks)
    }

    const normalizedHealth = storedPet
      && Number.isFinite(storedPet.health)
      && storedPet.health >= PET_LIMITS.minHealth
      && storedPet.health <= PET_LIMITS.maxHealth
      ? storedPet.health
      : PET_LIMITS.startingHealth
    const effectiveHealth = !activeSession ? PET_LIMITS.startingHealth : normalizedHealth
    if (!activeSession && normalizedHealth !== PET_LIMITS.startingHealth) {
      await chrome.storage.local.set({
        [STORAGE_KEYS.petState]: {
          health: PET_LIMITS.startingHealth,
          mood: 'BunnyIdle',
          updatedAt: Date.now(),
        } satisfies PetState,
      })
    }
    setPetHealth(effectiveHealth)
  }

  async function completeTask(taskId: string): Promise<void> {
    const response = await chrome.runtime.sendMessage({
      type: MESSAGE_TYPE.COMPLETE_TASK,
      payload: { taskId },
    })
    setStatusMessage(response?.message ?? 'Task action finished')
    await refreshFromStorage()
  }

  async function addTask(): Promise<void> {
    const title = newTaskTitle.trim()
    if (!title) return

    const result = await chrome.storage.local.get(STORAGE_KEYS.tasks)
    const storedTasks = (result[STORAGE_KEYS.tasks] as Task[] | undefined) ?? []
    const nextTasks: Task[] = [
      ...storedTasks,
      {
        id: `task-${Date.now()}`,
        title,
        completed: false,
      },
    ]
    await chrome.storage.local.set({ [STORAGE_KEYS.tasks]: nextTasks })
    setNewTaskTitle('')
    setStatusMessage('Task added')
    await refreshFromStorage()
  }

  useEffect(() => {
    void refreshFromStorage()
  }, [])

  return (
    <main className="popup">
      <h1>Doom Pet</h1>
      <p className="subtitle">Your bunny heals when chores are done.</p>

      <section className="card">
        <p>Health: <strong>{petHealth}</strong> / {PET_LIMITS.maxHealth}</p>
      </section>

      <section className="card">
        <h2>Today&apos;s Tasks</h2>
        <div className="add-task-row">
          <input
            type="text"
            value={newTaskTitle}
            onChange={(event) => setNewTaskTitle(event.target.value)}
            placeholder="Add your own task"
          />
          <button type="button" onClick={() => void addTask()}>Add</button>
        </div>
        <ul className="task-list">
          {tasks.map((task) => (
            <li key={task.id} className="task-item">
              <span className={task.completed ? 'done' : ''}>{task.title}</span>
              <button type="button" disabled={task.completed} onClick={() => completeTask(task.id)}>
                {task.completed ? 'Done' : 'Complete'}
              </button>
            </li>
          ))}
        </ul>
      </section>

      <p className="status">{statusMessage}</p>
    </main>
  )
}
