// @vitest-environment node
import {expect,it} from "vitest";
import {decryptHosts,encryptHosts} from "./hostarchive";

it("reads the mobile-compatible encrypted archive and rejects wrong passwords", async () => {
    const sample='{"format":"termove-hosts-v1","salt":"AQEBAQEBAQEBAQEBAQEBAQ==","iv":"AgICAgICAgICAgIC","data":"f3Vp76BTDe6UNy2wDctRaucTLG34I+JLpZAgK8tWXNipBVkh0EZNhTv3XD8nnvBTmJz5Miygl/OyCljydPut4vUuJ5OsBK5Gicu5IESBZyRzDDpcKRLyojKlY9r0tfGi+VMchxYs63l3357zzpTQp5Q="}';
    const pass="Termove QA 密码 abc";
    const entries=await decryptHosts(sample,pass);
    expect(entries[0].group).toBe("QA");
    const encrypted=await encryptHosts(entries,pass);
    expect(encrypted).not.toContain("host.example");
    expect(await decryptHosts(encrypted,pass)).toEqual(entries);
    await expect(decryptHosts(encrypted,"wrong passphrase")).rejects.toThrow();
});
