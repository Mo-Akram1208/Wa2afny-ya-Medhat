import { DEFAULT_DAILY_TASKS } from '@/shared/constants'
import { MESSAGE_TYPE } from '@/shared/messages'
import { STORAGE_KEYS } from '@/shared/storageKeys'
import type { Task } from '@/shared/types'
import { useEffect, useState } from 'react'
import './App.css'

export default function App() {
  const [tasks, setTasks] = useState<Task[]>([])
  const [newTaskTitle, setNewTaskTitle] = useState('')
  const [statusMessage, setStatusMessage] = useState('Complete tasks to reset Bunny timer')

  async function refreshFromStorage(): Promise<void> {
    const result = await chrome.storage.local.get([STORAGE_KEYS.tasks])

    const storedTasks = result[STORAGE_KEYS.tasks] as Task[] | undefined

    if (!storedTasks || storedTasks.length === 0) {
      const initialTasks: Task[] = DEFAULT_DAILY_TASKS.map((task) => ({ ...task }))
      await chrome.storage.local.set({ [STORAGE_KEYS.tasks]: initialTasks })
      setTasks(initialTasks)
    } else {
      setTasks(storedTasks)
    }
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

  async function deleteTask(taskId: string): Promise<void> {
    const result = await chrome.storage.local.get(STORAGE_KEYS.tasks)
    const storedTasks = (result[STORAGE_KEYS.tasks] as Task[] | undefined) ?? []
    const nextTasks = storedTasks.filter((task) => task.id !== taskId)
    await chrome.storage.local.set({ [STORAGE_KEYS.tasks]: nextTasks })
    setStatusMessage('Task deleted')
    await refreshFromStorage()
  }

  useEffect(() => {
    void refreshFromStorage()
  }, [])

  return (
    <main className="popup">
      <h1>Doom Pet</h1>
      <p className="subtitle">Complete a task to reset Bunny&apos;s timer.</p>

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
              <div className="task-actions">
                <button type="button" disabled={task.completed} onClick={() => completeTask(task.id)}>
                  {task.completed ? 'Done' : 'Complete'}
                </button>
                <button type="button" className="delete-btn" onClick={() => void deleteTask(task.id)}>
                  Delete
                </button>
              </div>
            </li>
          ))}
        </ul>
      </section>

      <p className="status">{statusMessage}</p>
    </main>
  )
}
