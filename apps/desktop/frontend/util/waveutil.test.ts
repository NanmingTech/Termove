// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

import { expect, test } from "vitest";
import { formatRemoteUri } from "./waveutil";

test.each([undefined, null, "", " ", "local"])("local file URI accepts connection %s", (connection) => {
    expect(formatRemoteUri("/Users/zhonghua", connection)).toBe("wsh://local//Users/zhonghua");
    expect(formatRemoteUri("C:/Users/Alienware", connection)).toBe("wsh://local/C:/Users/Alienware");
});

test("file URI preserves explicit remote connections", () => {
    expect(formatRemoteUri("/home/user", "user@server")).toBe("wsh://user@server//home/user");
    expect(formatRemoteUri("~", "wsl://Ubuntu")).toBe("wsh://wsl://Ubuntu/~");
});
