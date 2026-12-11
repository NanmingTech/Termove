// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

import { taskStatus, taskUpdates } from "../frontend/app/view/sessions/sessionwatch";

type Entry = { state: SessionWatchStatus; previous: SessionInfo };
export class SessionWatchlist {
    private entries = new Map<string, Entry>();
    private revision = new Map<string, symbol>();
    constructor(
        private read: (connection: string) => Promise<SessionInfo[]>,
        private notify: (name: string, body: string, task: SessionWatchStatus) => void
    ) {}
    list() {
        return [...this.entries.values()].map(({ state }) => ({ ...state }));
    }
    async change(action: SessionWatchAction) {
        if (action.op === "list") return this.list();
        if (
            !["subscribe", "unsubscribe"].includes(action.op) ||
            typeof action.connection !== "string" ||
            action.connection.length > 512 ||
            /[\x00-\x1f\x7f]/.test(action.connection) ||
            !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(action.id)
        )
            throw new Error("Choose a valid task.");
        const key = action.connection + "\0" + action.id;
        if (action.op === "unsubscribe") {
            this.revision.delete(key);
            this.entries.delete(key);
            return this.list();
        }
        if (this.entries.has(key)) return this.list();
        if (this.entries.size + this.revision.size >= 64) throw new Error("Watch up to 64 tasks.");
        const revision = Symbol();
        this.revision.set(key, revision);
        try {
            const task = (await this.read(action.connection)).find((s) => s.id === action.id);
            if (!task) throw new Error("The selected task is no longer listed on this host.");
            if (this.revision.get(key) === revision) {
                const state: SessionWatchStatus = {
                    id: task.id,
                    connection: action.connection,
                    name: task.name,
                    status: taskStatus(task),
                    availability: "observed",
                    gap: false,
                    lastSeen: Date.now(),
                };
                this.entries.set(key, { previous: task, state });
            }
            return this.list();
        } finally {
            if (this.revision.get(key) === revision) this.revision.delete(key);
        }
    }
    async poll() {
        const groups = new Map<string, Entry[]>();
        for (const entry of this.entries.values()) {
            const connection = entry.state.connection;
            if (!groups.has(connection)) groups.set(connection, []);
            groups.get(connection).push(entry);
        }
        await Promise.all(
            [...groups].map(async ([connection, entries]) => {
                let tasks: SessionInfo[];
                try {
                    tasks = await this.read(connection);
                } catch {
                    tasks = undefined;
                }
                for (const entry of entries) {
                    const state = entry.state;
                    if (this.entries.get(connection + "\0" + state.id) !== entry) continue;
                    const current = tasks?.find((s) => s.id === state.id);
                    if (!current) {
                        state.availability = tasks ? "missing" : "offline";
                        state.gap = true;
                        continue;
                    }
                    if (Date.now() - state.lastSeen > 30000) state.gap = true;
                    const resumed = state.availability !== "observed" || Date.now() - state.lastSeen > 30000;
                    const changes = taskUpdates(entry.previous, current);
                    entry.previous = current;
                    state.lastSeen = Date.now();
                    state.availability = "observed";
                    state.status = taskStatus(current);
                    state.name = current.name;
                    if (changes.length) {
                        state.lastEvent = (resumed ? "Observed after a gap. " : "") + changes.join(" ");
                        this.notify(current.name, state.lastEvent, {...state});
                    }
                }
            })
        );
    }
}
