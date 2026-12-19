# Termove workspace

- `apps/android` is the Android terminal. Build and test it with its Gradle wrapper.
- `apps/desktop` is the original desktop app. Follow its own `AGENTS.md` and `.kilocode` guides when changing desktop code.
- Release assets are built locally. Archived CI definitions live in `.github/disabled-workflows`.
- Keep the two applications independently buildable. Shared protocols belong in `protocols` only when both clients consume them.
- Preserve upstream attribution in vendored Android terminal code. Record changes in its provenance document.
- Never commit local SDK paths, credentials, signing keys, generated builds, or device output containing secrets.
- Do not publish a release or push changes unless requested. Build macOS and Android on the Mac mini, Windows on the Alienware, and Linux in a local x86_64 Linux environment. Use the [local release guide](apps/desktop/RELEASES.md). Keep GitHub Actions disabled. Ask the user before re-enabling tests, adding automated jobs, or changing any setting that could incur charges.

## 开发流程

按改动大小分两档，拿不准就问用户。完整说明见 `docs/dev/README.md`。

- **小改动（默认）**：界面、文案、小 bug。
- **大改动**：新功能、发布、数据和密钥、商店送审。

两档都遵守：

1. **怎么实现由你决定**，但要符合本文件和 README 里已定的约束。改桌面端先读 `apps/desktop/AGENTS.md`。
2. **只测改到的那一端**：在 Mac mini 的仓库根目录运行 `python3 scripts/local-checks.py android`、`desktop` 或 `website`，改到几端就写几个。改到共用部分（如 `protocols/`）时，用到它的端都要测。iOS 按 `apps/ios/README.md` 测。没通过不算做完。不写参数的整套检查只在发布前跑一次。
3. **没通过就在原线程接着改**，不另写需求。
4. **记录只写结论**：改了什么、怎么试用、检查是否通过、遗留问题。不贴过程和逐项耗时。
5. **不建分支、不切分支**：在当前分支、当前目录里工作。没有用户明确同意，不新建分支、不切换分支，也不新建 worktree。不要建 `codex/…`、`claude/…` 这类分支。

小改动：

- 用户一句话就是需求，几项可以攒在一起做，不写需求文档。
- 做完给用户看截图或试用方法。**用户点头后**才提交到 `main` 并推送，只提交这次的改动；点头前不提交。不打 tag，不发布。
- 做着发现它其实是大改动，停下告诉用户。

大改动：

- 先读 `docs/dev/` 里这次的需求。需求部分不改，有问题写进「实现说明」。
- 做完写「实现说明」，状态改「已实现」，同步更新 `docs/dev/README.md` 的索引。
- 不 `git commit`、不 `git push`、不打 tag，等独立验收通过后由 Claude 提交。
