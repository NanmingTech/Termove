# Termove — Copilot Instructions

## Project Rules

- Read the monorepo rules in `AGENTS.md` and desktop rules in `apps/desktop/AGENTS.md`
- See the desktop architecture overview in `apps/desktop/.kilocode/rules/overview.md`
- Read and follow all desktop guidelines in `apps/desktop/.kilocode/rules/rules.md`

---

## Skill Guides

The desktop app (`apps/desktop`) uses a set of "skill" guides — focused how-to documents for common implementation tasks. When your task matches one of the descriptions below, **read the linked SKILL.md file before proceeding** and follow its instructions precisely.

| Skill        | File                                                  | Description                                                                                                                                                                                                                                   |
| ------------ | ----------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| add-config   | `apps/desktop/.kilocode/skills/add-config/SKILL.md`   | Guide for adding new configuration settings to Termove. Use when adding a new setting to the configuration system, implementing a new config key, or adding user-customizable settings.                                                       |
| add-rpc      | `apps/desktop/.kilocode/skills/add-rpc/SKILL.md`      | Guide for adding new RPC calls to Termove. Use when implementing new RPC commands, adding server-client communication methods, or extending the RPC interface with new functionality.                                                         |
| add-wshcmd   | `apps/desktop/.kilocode/skills/add-wshcmd/SKILL.md`   | Guide for adding new wsh commands to Termove. Use when implementing new CLI commands, adding command-line functionality, or extending the wsh command interface.                                                                              |
| context-menu | `apps/desktop/.kilocode/skills/context-menu/SKILL.md` | Guide for creating and displaying context menus in Termove. Use when implementing right-click menus, adding context menu items, creating submenus, or handling menu interactions with checkboxes and separators.                              |
| create-view  | `apps/desktop/.kilocode/skills/create-view/SKILL.md`  | Guide for implementing a new view type in Termove. Use when creating a new view component, implementing the ViewModel interface, registering a new view type in BlockRegistry, or adding a new content type to display within blocks.         |
| electron-api | `apps/desktop/.kilocode/skills/electron-api/SKILL.md` | Guide for adding new Electron APIs to Termove. Use when implementing new frontend-to-electron communications via preload/IPC.                                                                                                                 |
| waveenv      | `apps/desktop/.kilocode/skills/waveenv/SKILL.md`      | Guide for creating TermoveEnv narrowings in Termove. Use when writing a named subset type of TermoveEnv for a component tree, documenting environmental dependencies, or enabling mock environments for preview/test server usage.            |
| wps-events   | `apps/desktop/.kilocode/skills/wps-events/SKILL.md`   | Guide for working with Termove's WPS (Termove PubSub) event system. Use when implementing new event types, publishing events, subscribing to events, or adding asynchronous communication between components.                                 |

> **How skills work:** Each skill is a self-contained guide covering the exact files to edit, patterns to follow, and steps to take for a specific type of task in this codebase. If your task matches a skill's description, open that SKILL.md and treat it as your primary reference for the implementation.

---

## Preview Server

To run the standalone desktop component preview from `apps/desktop` (no Electron, no backend required):

```
cd apps/desktop && task preview
```

This runs `cd frontend/preview && npx vite` inside `apps/desktop` and serves at **http://localhost:7007** (port configured in `apps/desktop/frontend/preview/vite.config.ts`).

To build a static preview from `apps/desktop`: `task build:preview`

**Do NOT use any of the following to start the preview — they all launch the full Electron app or serve the wrong content:**

- `npm run dev` — runs `electron-vite dev`, launches Electron
- `npm run start` — also launches Electron
- `npx vite` from `apps/desktop` — uses the Electron-Vite config, not the preview app
- Serving the `apps/desktop/dist/` directory — the preview app is never built there; it has its own build output
