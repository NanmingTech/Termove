// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

import { runKeyringWorker } from "./keyringmigration";

if (process.send && process.env.TERMOVE_KEYRING_OPERATION) {
    runKeyringWorker();
} else {
    await import("./emain");
}
