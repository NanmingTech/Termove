package dev.termove.android.terminal

import java.io.File

/** The queue is consumed by Readline, not pasted into whichever program happens to own stdin. */
internal object ShellIntegration {
    const val DEFAULT_CONFIG = "# Termove interactive shell settings\nPS1='\\w \\$ '\n"
    const val RUN_KEYS = "\u001b[9876~\u001b[9877~"
    fun quote(text: String) = "'" + text.replace("'", "'\\''") + "'"

    fun prepareConfig(file: File) {
        if (!file.exists()) {
            file.writeText(DEFAULT_CONFIG)
        }
    }

    fun agentRc(directory: File): String = """
        codex() (
            local mode=ask
            local python_context='developer_instructions="Termove Android bundles Python 3.14 (python/python3, csv, json, sqlite3, zipfile, HTTPS) and pip for pure Python wheels such as requests/openpyxl. Use python3 for scripts and data processing. Install optional tools with pkg install nodejs ffmpeg ssh zip unzip numpy; Node includes npm and numpy integrates with Python. Use pkg search/list/uninstall/update; pkg reset --yes removes optional packages only. Request user approval for every command. No native builds, pandas, Pillow, sudo or apt. Python shares the shell cwd and Android storage permissions."'
            case "§{1-}" in
                --termove-chat) mode=chat; shift; if (( §# > 0 )); then builtin printf '对话模式请在界面输入任务。需要传递参数时请使用 codex --termove-terminal。\\n' >&2; return 2; fi ;;
                --termove-terminal) mode=terminal; shift ;;
                ?*) command codex -c "§python_context" "§@"; return ;;
            esac
            if [[ §mode == terminal ]]; then command codex -c "§python_context" "§@"; return; fi
            local request=${quote(directory.path)}/agent-§BASHPID-§RANDOM
            trap 'command rm -f "§request" "§request.reply"' EXIT
            trap 'exit 130' INT TERM
            builtin printf '%s\n%s\n' "§mode" "§PWD" > "§request"
            local answer count=0
            while [[ ! -s "§request.reply" ]]; do
                ((count+=1))
                if ((count > 3000)); then builtin printf '界面选择已超时，请重试。\n'; return 1; fi
                command sleep 0.1
            done
            IFS= builtin read -r answer < "§request.reply"
            case "§answer" in
                terminal) command codex -c "§python_context" "§@" ;;
                chat) builtin printf 'Codex 对话已打开 · 可在 Termove 中返回对话。\n' ;;
                *) return 1 ;;
            esac
        )
        export -f codex
    """.trimIndent().replace('§', '$') + "\n"

    fun rc(config: File, directory: File, nonce: String): String = """
        builtin source ${quote(config.path)}
        termove-open() {
            if [[ §# != 1 ]]; then builtin printf '用法: termove-open "文件路径"\n' >&2; return 2; fi
            local target=§1
            [[ §target == /* ]] || target="§PWD/§target"
            builtin printf '%s' "§target" > ${quote(directory.path)}/open-§BASHPID-§RANDOM
        }
        export -f termove-open
        __termove_epoch=0
        __termove_capture_status() {
            __termove_status=§?
            return "§__termove_status"
        }
        __termove_prompt() {
            local previous=§__termove_status
            ((__termove_epoch+=1))
            if [[ -o emacs || -o vi ]]; then
                builtin printf '\033]777;termove;$nonce;prompt;%s;%s\007' "§__termove_epoch" "§previous"
            else
                builtin printf '\033]777;termove;$nonce;unavailable\007'
            fi
            return "§previous"
        }
        # Keep existing prompt hooks, including array-valued PROMPT_COMMAND.
        PROMPT_COMMAND=(__termove_capture_status "§{PROMPT_COMMAND[@]}" __termove_prompt)
        PS0='\e]777;termove;$nonce;running\a'"§{PS0-}"
        PS2='\[\e]777;termove;$nonce;continuation\a\]'"§{PS2-> }"
        __termove_command() {
            local expected_epoch expected_cwd command
            if { IFS= builtin read -r expected_epoch && IFS= builtin read -r expected_cwd && IFS= builtin read -r command; } < ${quote(File(directory, "pending").path)} 2>/dev/null &&
                [[ "§expected_epoch" == "§__termove_epoch" && "§expected_cwd" == "§(builtin pwd -P)" ]]; then
                READLINE_LINE=§command
                READLINE_POINT=§{#READLINE_LINE}
            else
                READLINE_LINE=''
                READLINE_POINT=0
                builtin printf '\033]777;termove;$nonce;rejected\007'
            fi
        }
        __termove_insert() {
            local epoch cwd draft
            if { IFS= builtin read -r epoch && IFS= builtin read -r cwd && IFS= builtin read -r -d '' draft; } < ${quote(File(directory, "insert").path)} 2>/dev/null &&
                [[ "§epoch" == "§__termove_epoch" && "§cwd" == "§(builtin pwd -P)" ]]; then
                READLINE_LINE="§{READLINE_LINE:0:READLINE_POINT}§draft§{READLINE_LINE:READLINE_POINT}"
                ((READLINE_POINT+=§{#draft}))
            fi
        }
        for __termove_map in emacs-standard vi-insert vi-command; do
            builtin bind -m "§__termove_map" -x '"\e[9878~":__termove_insert'
            builtin bind -m "§__termove_map" -x '"\e[9876~":__termove_command'
            builtin bind -m "§__termove_map" '"\e[9877~":accept-line'
        done
        unset __termove_map
    """.trimIndent().replace('§', '$') + "\n"
}

data class TerminalContext(val sessionId: String, val sessionLabel: String, val cwd: String, val epoch: Long, val transcript: String, val exitCode: Int? = null)
