# Wa2afny ya Medhat

Wa2afny ya Medhat is a Chrome extension that places a small bunny on distracting websites and turns your scrolling time into a gentle warning system.

Instead of blocking you immediately, the bunny reacts over time. At first it looks calm, then sleepy, then more concerned. If you keep staying on the site too long, it starts warning you, gets hurt, and eventually shows a full-screen blocker asking you to leave and take a break.

## What To Expect

When you open a distracting site like YouTube, TikTok, Twitter, or X:

- the bunny appears on the page
- it changes mood over time
- it gives warning bubbles as you get closer to the limit
- if you ignore it for too long, it escalates to a blocking state

The extension is meant to feel more emotional and noticeable than a normal timer, without being complicated to use.

## How It Works

The bunny follows a simple progression:

1. It starts calm.
2. After some time, it changes animation.
3. When you stay too long, it warns you that you are close to hurting it.
4. If you continue, it gets hurt several times.
5. After enough hurt ticks, it dies and a centered popup tells you to leave the site and take a break.

If you leave and come back too soon, the extension can keep blocking you until enough cooldown time has passed.

## Tasks And Resetting

The popup includes a task list where you can:

- add tasks
- complete tasks
- delete tasks

Completing a task resets the bunny timer and briefly shows a carrot reward animation before the normal mood timeline starts again from the beginning.

## Who This Is For

This project is for people who want a more playful, visual way to reduce doomscrolling. It is especially useful for users who ignore plain timers or text-only blockers and respond better to feedback that feels alive.

## Development

Install dependencies:

```bash
npm install
```

Start development:

```bash
npm run dev
```

Build the extension:

```bash
npm run build
```

After building, load the extension in Chrome:

1. Open `chrome://extensions/`
2. Turn on **Developer mode**
3. Click **Load unpacked**
4. Select the `dist` folder

## Project Structure

- `src/background/` - session logic, alarms, and message handling
- `src/content/` - bunny overlay shown on distracting sites
- `src/popup/` - popup task manager
- `src/shared/` - shared constants, message types, and data models
- `manifest.config.ts` - Chrome extension manifest setup
