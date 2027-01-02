# Focus list

A todo app for work and personal tasks. A radar shows what is due soonest, focus mode hides everything but one client or type of work, and an Events tab holds dates to remember. It works on a phone or a laptop, and without signal.

This repository holds only the app. The list itself is saved in a separate **private** repository, so nothing personal is stored here.

## Set up

1. **Turn on hosting.** In this repository: Settings, Pages, Source "Deploy from a branch", branch `main`, folder `/ (root)`, Save.
2. **Open the app** at `https://<your GitHub name>.github.io/focus-list/`. On an iPhone, add it to the Home Screen first and carry on from the icon.
3. **Create a key** with the link the app shows: a fine-grained token for the private data repository only, with Contents set to Read and write.
4. **Paste the key** into the app. Do this once on each device.

## How saving works

- Everything is in one file, `data.json`, in the data repository. Each change becomes a commit, so there is a full history.
- A copy stays on the device. Changes made without signal are sent later.
- When two devices change different things, both are kept. When they change the same task, the later change wins.
- A task said to Siri arrives as a small file in `inbox/`. The app turns it into a task, or an event if it starts with the word “event”, saves the list, then removes the file. The steps for the shortcut are in the app under “Sync and key”.
- The app refuses to save to a public repository.

## Files

| File | What it does |
|---|---|
| `index.html`, `app.css`, `app.js` | The app |
| `store.js` | Saving, syncing and merging |
| `sw.js` | Opens the app without signal |
| `tests/sync.js` | Tests syncing against a mock GitHub: `node tests/sync.js` (needs Playwright) |

There is no build step. The font is Schibsted Grotesk, under the licence in `fonts/LICENSE.txt`.
