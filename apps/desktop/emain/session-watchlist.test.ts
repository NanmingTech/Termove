// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

import { expect, it, vi } from "vitest";
import { SessionWatchlist } from "./session-watchlist";

const task: SessionInfo = {
    id: "e1d69870-0016-455e-8cab-af6e27c12ef2",
    name: "Build",
    version: 1,
    created: 0,
    claimed: true,
    running: true,
    cols: 80,
    rows: 24,
};
it("keeps a single app watch through different clients and reports an actual change after a gap", async () => {
    let current = [task],
        online = true;
    const notify = vi.fn();
    const watches = new SessionWatchlist(async () => {
        if (!online) throw Error("offline");
        return current;
    }, notify);
    await watches.change({ op: "subscribe", connection: "test", id: task.id });
    await watches.change({ op: "subscribe", connection: "test", id: task.id });
    expect((await watches.change({ op: "list" })).length).toBe(1);
    await watches.poll();
    online = false;
    await watches.poll();
    expect(watches.list()[0].availability).toBe("offline");
    expect(notify).not.toHaveBeenCalled();
    current = [{ ...task, running: false, exitcode: 3 }];
    online = true;
    await watches.poll();
    await watches.poll();
    expect(notify).toHaveBeenCalledWith("Build", "Observed after a gap. Failed · exit 3", expect.objectContaining({connection:"test",id:task.id}));
    current = [];
    await watches.poll();
    expect(watches.list()[0].availability).toBe("missing");
    expect(notify).toHaveBeenCalledTimes(1);
    await watches.change({ op: "unsubscribe", connection: "test", id: task.id });
    expect(watches.list()).toEqual([]);
});
it("cancelling suppresses an in-flight read and its notification", async () => {
    let finish: (s: SessionInfo[]) => void;
    let hold = false;
    const notify = vi.fn();
    const watches = new SessionWatchlist(
        async () =>
            hold
                ? new Promise<SessionInfo[]>((r) => {
                      finish = r;
                  })
                : [task],
        notify
    );
    await watches.change({ op: "subscribe", connection: "test", id: task.id });
    hold = true;
    const tick = watches.poll();
    await watches.change({ op: "unsubscribe", connection: "test", id: task.id });
    finish([{ ...task, running: false, exitcode: 0 }]);
    await tick;
    expect(notify).not.toHaveBeenCalled();
    expect(watches.list()).toEqual([]);
});
