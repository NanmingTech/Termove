package dev.termove.android.ui

import android.annotation.SuppressLint
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.OpenableColumns
import android.util.Base64
import android.webkit.*
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.viewinterop.AndroidView
import dev.termove.android.AppLanguage
import dev.termove.android.files.FileAccess
import dev.termove.android.files.FileViewing
import dev.termove.android.remote.*
import dev.termove.android.terminal.TerminalWorkspace
import dev.termove.android.terminal.TermoveRuntime
import kotlinx.coroutines.*
import org.json.JSONObject
import java.io.File
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicBoolean

internal class FilesTransport(
    private val context: Context,
    private val runtime: TermoveRuntime,
    private val ssh: RemoteConnection? = null,
    private val relay: RelayClient? = null,
    private val session: String = "",
    private val followActive: Boolean = true,
) {
    val hostLabel: String =
        when {
            relay != null -> relay.origin.removePrefix("https://")
            ssh != null -> ssh.label
            else -> ""
        }
    val platformHint: String = ssh?.platform ?: "posix"
    private val key =
        relay?.let { "relay:" + it.origin }
            ?: ssh?.let { "ssh:" + it.id + ":" + it.endpoint }
            ?: "local"
    val stateKey: String
        get() = "$key|$session|$followActive"

    private fun windowsFallbackScript(): String = """
        param([string]§__rawJson)
        §__utf8NoBom = New-Object System.Text.UTF8Encoding(§false)
        [Console]::InputEncoding = §__utf8NoBom
        [Console]::OutputEncoding = §__utf8NoBom
        §ProgressPreference = 'SilentlyContinue'
        §ErrorActionPreference = 'Stop'
        §argsList = @('session','--protocol','1','files')
        §sid = '${ssh?.sessionId.orEmpty()}'
        if (§sid) { §argsList += §sid } elseif (${if (followActive) "§true" else "§false"}) { §argsList += '--follow-active' }
        function Test-WinFilesHelper([string]§exe) {
            try {
                §psi = New-Object System.Diagnostics.ProcessStartInfo(§exe, 'session files --help')
                §psi.UseShellExecute = §false
                §psi.RedirectStandardOutput = §true
                §psi.RedirectStandardError = §true
                §psi.CreateNoWindow = §true
                §pr = [System.Diagnostics.Process]::Start(§psi)
                §h = §pr.StandardOutput.ReadToEnd()
                §pr.WaitForExit()
                return ((§pr.ExitCode -eq 0) -and (§h -match 'session\s+files'))
            } catch {
                return §false
            }
        }
        function Invoke-WinHelper([string]§exe, [string[]]§a, [string]§payload) {
            §psi = New-Object System.Diagnostics.ProcessStartInfo
            §psi.FileName = §exe
            §psi.Arguments = ((§a | ForEach-Object { if (§_ -match '[\s"]') { '"' + (§_ -replace '"','\"') + '"' } else { §_ } }) -join ' ')
            §psi.UseShellExecute = §false
            §psi.RedirectStandardInput = §true
            §psi.RedirectStandardOutput = §true
            §psi.CreateNoWindow = §true
            §pr = [System.Diagnostics.Process]::Start(§psi)
            §pr.StandardInput.Write(§payload)
            §pr.StandardInput.Close()
            §pr.StandardOutput.BaseStream.CopyTo([Console]::OpenStandardOutput())
            §pr.WaitForExit()
            exit §pr.ExitCode
        }
        §uHome = if (§env:HOME) { §env:HOME } elseif (§env:USERPROFILE) { §env:USERPROFILE } else { §HOME }
        §paths = @(
            (Join-Path §uHome '.termove/bin/wsh.exe'),
            (Join-Path §HOME '.termove/bin/wsh.exe'),
            (Join-Path §env:LOCALAPPDATA 'termove/Data/bin/wsh.exe'),
            (Join-Path §env:LOCALAPPDATA 'termove-dev/Data/bin/wsh.exe'),
            (Join-Path §env:LOCALAPPDATA 'termove/bin/wsh.exe')
        )
        foreach (§p in §paths) {
            if (§p -and (Test-Path -LiteralPath §p -PathType Leaf) -and (Test-WinFilesHelper §p)) {
                Invoke-WinHelper §p §argsList §__rawJson
            }
        }
        §helper = Get-Command -CommandType Application -Name termove-session.exe,wsh.exe -ErrorAction SilentlyContinue | Select-Object -First 1
        if (§helper -and (Test-WinFilesHelper §helper.Source)) {
            Invoke-WinHelper §helper.Source §argsList §__rawJson
        }
        §rawIn = if (§__rawJson) { §__rawJson } else { [Console]::In.ReadToEnd() }
        §q = §rawIn | ConvertFrom-Json
        function Out-Err([string]§code) {
            @{ error = §code } | ConvertTo-Json -Compress -Depth 6
            exit 0
        }
        function Assert-SingleName([string]§name) {
            if (-not §name -or §name -eq '.' -or §name -eq '..' -or §name.Length -gt 255) { Out-Err 'invalid' }
            if (§name -match '[/\\:<>\"|?*\x00-\x1f]' -or §name.TrimEnd('. ') -ne §name) { Out-Err 'invalid' }
            §stem = (§name -split '\.')[0].ToUpperInvariant()
            if (§stem -in @('CON','PRN','AUX','NUL','COM1','COM2','COM3','COM4','COM5','COM6','COM7','COM8','COM9','LPT1','LPT2','LPT3','LPT4','LPT5','LPT6','LPT7','LPT8','LPT9')) { Out-Err 'invalid' }
            return §name
        }
        function Assert-UploadId([string]§uid) {
            if (-not §uid -or §uid -notmatch '^[0-9a-fA-F-]{16,64}§') { Out-Err 'invalid' }
            return §uid.ToLowerInvariant()
        }
        function Resolve-WinPath([string]§p) {
            §h = [Environment]::GetFolderPath('UserProfile')
            if (-not §h) { §h = §HOME }
            if (-not §p -or §p -eq '~') { return §h }
            if (§p.StartsWith('~/') -or §p.StartsWith('~\')) {
                return [System.IO.Path]::GetFullPath((Join-Path §h §p.Substring(2)))
            }
            if (§p -match '^/[A-Za-z]:') { §p = §p.Substring(1) }
            if (§p -match '^[A-Za-z]:§') { return (§p.ToUpper() + '\') }
            if ([System.IO.Path]::IsPathRooted(§p)) { return [System.IO.Path]::GetFullPath(§p) }
            return [System.IO.Path]::GetFullPath((Join-Path §h §p))
        }
        function Get-DrivesList() {
            @([System.IO.DriveInfo]::GetDrives() | Where-Object { §_.IsReady } | ForEach-Object { §_.Name.TrimEnd('\') })
        }
        function Build-Entry([System.IO.FileSystemInfo]§item) {
            §isDir = (§item -is [System.IO.DirectoryInfo])
            §ext = if (§isDir) { '' } else { §item.Extension.ToLowerInvariant() }
            §kind = if (§isDir) { 'dir' } elseif (§ext -in @('.md','.markdown')) { 'markdown' } elseif (§ext -in @('.png','.jpg','.jpeg','.gif','.webp','.bmp')) { 'image' } elseif (§ext -in @('.pdf','.zip','.tar','.gz','.exe','.dll','.bin')) { 'binary' } else { 'text' }
            §mime = switch (§ext) {
                '.md' { 'text/markdown' }
                '.png' { 'image/png' }
                '.jpg' { 'image/jpeg' }
                '.jpeg' { 'image/jpeg' }
                '.gif' { 'image/gif' }
                '.webp' { 'image/webp' }
                '.pdf' { 'application/pdf' }
                default { if (§isDir) { 'directory' } else { 'text/plain' } }
            }
            §parent = [System.IO.Path]::GetDirectoryName(§item.FullName)
            @{
                name = if (§item.Name) { §item.Name } else { §item.FullName.TrimEnd('\') }
                path = §item.FullName
                dir = if (§parent) { §parent } else { '' }
                isDir = §isDir
                hidden = (§item.Name.StartsWith('.') -or ((§item.Attributes -band [System.IO.FileAttributes]::Hidden) -ne 0))
                readOnly = ((§item.Attributes -band [System.IO.FileAttributes]::ReadOnly) -ne 0)
                size = if (§isDir) { 0 } else { [int64]([System.IO.FileInfo]§item).Length }
                modTime = [int64]([DateTimeOffset]§item.LastWriteTimeUtc).ToUnixTimeMilliseconds()
                kind = §kind
                mimeType = §mime
            }
        }
        §homeDir = [Environment]::GetFolderPath('UserProfile')
        switch ([string]§q.op) {
            'list' {
                §target = Resolve-WinPath ([string]§q.path)
                if (-not (Test-Path -LiteralPath §target -PathType Container)) { Out-Err 'notfound' }
                §dirInfo = Get-Item -LiteralPath §target -Force
                §showHidden = [bool]§q.showHidden
                §hiddenCount = 0
                §list = New-Object System.Collections.ArrayList
                foreach (§child in (Get-ChildItem -LiteralPath §target -Force -ErrorAction SilentlyContinue)) {
                    if (§child.Name.StartsWith('.termove-upload-') -or §child.Name.StartsWith('.termove-edit-')) { continue }
                    §isHid = §child.Name.StartsWith('.') -or ((§child.Attributes -band [System.IO.FileAttributes]::Hidden) -ne 0)
                    if (§isHid) { §hiddenCount++; if (-not §showHidden) { continue } }
                    [void]§list.Add((Build-Entry §child))
                }
                §parent = [System.IO.Path]::GetDirectoryName(§dirInfo.FullName)
                @{
                    data = @{
                        platform = 'windows'
                        home = §homeDir
                        drives = (Get-DrivesList)
                        path = §dirInfo.FullName
                        parent = if (§parent) { §parent } else { '' }
                        name = if (§dirInfo.Name) { §dirInfo.Name } else { §dirInfo.FullName }
                        entries = @(&{ §list })
                        total = §list.Count
                        hiddenCount = §hiddenCount
                    }
                } | ConvertTo-Json -Compress -Depth 8
            }
            'info' {
                §target = Resolve-WinPath ([string]§q.path)
                if (-not (Test-Path -LiteralPath §target)) {
                    @{ data = @{ platform = 'windows'; home = §homeDir; drives = (Get-DrivesList); entry = @{ name = [System.IO.Path]::GetFileName(§target); path = §target; notFound = §true; kind = 'text'; mimeType = 'text/plain' } } } | ConvertTo-Json -Compress -Depth 8
                } else {
                    §it = Get-Item -LiteralPath §target -Force
                    @{ data = @{ platform = 'windows'; home = §homeDir; drives = (Get-DrivesList); entry = (Build-Entry §it) } } | ConvertTo-Json -Compress -Depth 8
                }
            }
            'read' {
                §target = Resolve-WinPath ([string]§q.path)
                if (-not (Test-Path -LiteralPath §target -PathType Leaf)) { Out-Err 'notfound' }
                §fi = Get-Item -LiteralPath §target -Force
                §entry = Build-Entry §fi
                if (-not [bool]§q.preview -and [int]§q.length -gt 0) {
                    §fs = [System.IO.File]::OpenRead(§target)
                    try {
                        [void]§fs.Seek([int64]§q.offset, [System.IO.SeekOrigin]::Begin)
                        §buf = New-Object byte[] ([Math]::Min([int]§q.length, 1048576))
                        §n = §fs.Read(§buf, 0, §buf.Length)
                        §slice = if (§n -eq §buf.Length) { §buf } else { §buf[0..([Math]::Max(0, §n - 1))] }
                        §b64 = if (§n -gt 0) { [Convert]::ToBase64String(§slice) } else { '' }
                        @{ data = @{ entry = §entry; kind = §entry.kind; mimeType = §entry.mimeType; data64 = §b64; offset = [int64]§q.offset; length = §n; eof = (([int64]§q.offset + §n) -ge §fi.Length) } } | ConvertTo-Json -Compress -Depth 8
                    } finally { §fs.Dispose() }
                } elseif (§entry.kind -eq 'image') {
                    if (§fi.Length -gt 12582912) {
                        @{ data = @{ entry = §entry; kind = 'image'; mimeType = §entry.mimeType; tooLarge = §true; limitBytes = 12582912 } } | ConvertTo-Json -Compress -Depth 8
                    } else {
                        §bytes = [System.IO.File]::ReadAllBytes(§target)
                        @{ data = @{ entry = §entry; kind = 'image'; mimeType = §entry.mimeType; data64 = [Convert]::ToBase64String(§bytes) } } | ConvertTo-Json -Compress -Depth 8
                    }
                } elseif (§entry.kind -eq 'binary') {
                    @{ data = @{ entry = §entry; kind = 'binary'; mimeType = §entry.mimeType; previewUnsupported = §true } } | ConvertTo-Json -Compress -Depth 8
                } elseif (§fi.Length -gt 524288) {
                    @{ data = @{ entry = §entry; kind = §entry.kind; mimeType = §entry.mimeType; tooLarge = §true; limitBytes = 524288 } } | ConvertTo-Json -Compress -Depth 8
                } else {
                    §bytes = [System.IO.File]::ReadAllBytes(§target)
                    if (§bytes -contains 0) {
                        @{ data = @{ entry = §entry; kind = 'binary'; mimeType = 'application/octet-stream'; previewUnsupported = §true } } | ConvertTo-Json -Compress -Depth 8
                    } else {
                        §sha = ([System.BitConverter]::ToString([System.Security.Cryptography.SHA256]::Create().ComputeHash(§bytes))).Replace('-','').ToLowerInvariant()
                        §txt = [System.Text.Encoding]::UTF8.GetString(§bytes)
                        @{ data = @{ entry = §entry; kind = §entry.kind; mimeType = §entry.mimeType; text = §txt; sha256 = §sha; editable = (-not §entry.readOnly) } } | ConvertTo-Json -Compress -Depth 8
                    }
                }
            }
            'save' {
                §target = Resolve-WinPath ([string]§q.path)
                §curSha = 'absent'
                if (Test-Path -LiteralPath §target -PathType Leaf) {
                    §curBytes = [System.IO.File]::ReadAllBytes(§target)
                    §curSha = ([System.BitConverter]::ToString([System.Security.Cryptography.SHA256]::Create().ComputeHash(§curBytes))).Replace('-','').ToLowerInvariant()
                }
                §outBytes = (New-Object System.Text.UTF8Encoding(§false)).GetBytes([string]§q.text)
                §newSha = ([System.BitConverter]::ToString([System.Security.Cryptography.SHA256]::Create().ComputeHash(§outBytes))).Replace('-','').ToLowerInvariant()
                §policy = [string]§q.conflictPolicy
                if (§policy -eq 'copy') {
                    §dir = [System.IO.Path]::GetDirectoryName(§target)
                    if ([string]§q.newName) {
                        §copyName = Assert-SingleName ([string]§q.newName)
                        §copyPath = Join-Path §dir §copyName
                        if (Test-Path -LiteralPath §copyPath) { Out-Err 'exists' }
                    } else {
                        §ext = [System.IO.Path]::GetExtension(§target)
                        §stem = [System.IO.Path]::GetFileNameWithoutExtension(§target) -replace '(\.termove-recovery-[0-9a-zA-Z-]+)+§',''
                        §copyPath = Join-Path §dir ("§stem.termove-recovery-" + ([guid]::NewGuid().ToString('N').Substring(0,8)) + §ext)
                    }
                    [System.IO.File]::WriteAllBytes(§copyPath, §outBytes)
                    @{ data = @{ entry = (Build-Entry (Get-Item -LiteralPath §copyPath -Force)); sha256 = §newSha; savedCopy = §true } } | ConvertTo-Json -Compress -Depth 8
                } elseif (§policy -ne 'overwrite' -and [string]§q.expectedSha256 -and §curSha -ne [string]§q.expectedSha256) {
                    @{ data = @{ conflict = §true; currentSha256 = §curSha } } | ConvertTo-Json -Compress -Depth 8
                } else {
                    [System.IO.File]::WriteAllBytes(§target, §outBytes)
                    @{ data = @{ entry = (Build-Entry (Get-Item -LiteralPath §target -Force)); sha256 = §newSha } } | ConvertTo-Json -Compress -Depth 8
                }
            }
            'upload_begin' {
                §dir = Resolve-WinPath ([string]§q.dir)
                §name = Assert-SingleName ([string]§q.name)
                §policy = [string]§q.conflictPolicy
                if (§policy -eq 'rename' -and [string]§q.newName) { §name = Assert-SingleName ([string]§q.newName) }
                §dest = Join-Path §dir §name
                if (Test-Path -LiteralPath §dest) {
                    if (§policy -eq 'skip') { @{ data = @{ skipped = §true; name = §name } } | ConvertTo-Json -Compress -Depth 6; exit 0 }
                    if (§policy -ne 'overwrite') {
                        §existing = Get-Item -LiteralPath §dest -Force
                        §ext = [System.IO.Path]::GetExtension(§name); §stem = [System.IO.Path]::GetFileNameWithoutExtension(§name)
                        §sug = "§stem (1)§ext"; §i = 1
                        while (Test-Path -LiteralPath (Join-Path §dir §sug)) { §i++; §sug = "§stem (§i)§ext" }
                        @{ data = @{ exists = §true; name = §name; existingSize = [int64]§existing.Length; suggestedName = §sug } } | ConvertTo-Json -Compress -Depth 6
                        exit 0
                    }
                }
                §uid = [guid]::NewGuid().ToString().ToLowerInvariant()
                §part = Join-Path §dir (".termove-upload-§uid.part")
                §initBytes = if ([string]§q.data64) { [Convert]::FromBase64String([string]§q.data64) } else { [byte[]]@() }
                [System.IO.File]::WriteAllBytes(§part, §initBytes)
                @{ data = @{ uploadId = §uid; name = §name; written = [int64]§initBytes.Length } } | ConvertTo-Json -Compress -Depth 6
            }
            'upload_chunk' {
                §dir = Resolve-WinPath ([string]§q.dir)
                §uid = Assert-UploadId ([string]§q.uploadId)
                §part = Join-Path §dir (".termove-upload-" + §uid + ".part")
                if (-not (Test-Path -LiteralPath §part -PathType Leaf)) { Out-Err 'notfound' }
                §chunk = [Convert]::FromBase64String([string]§q.data64)
                §fs = [System.IO.File]::Open(§part, [System.IO.FileMode]::Append, [System.IO.FileAccess]::Write)
                try { §fs.Write(§chunk, 0, §chunk.Length) } finally { §fs.Dispose() }
                §fi = Get-Item -LiteralPath §part -Force
                @{ data = @{ uploadId = [string]§q.uploadId; written = [int64]§fi.Length } } | ConvertTo-Json -Compress -Depth 6
            }
            'upload_commit' {
                §dir = Resolve-WinPath ([string]§q.dir)
                §uid = Assert-UploadId ([string]§q.uploadId)
                §safeName = Assert-SingleName ([string]§q.name)
                §part = Join-Path §dir (".termove-upload-" + §uid + ".part")
                §dest = Join-Path §dir §safeName
                if (Test-Path -LiteralPath §dest) {
                    if ([string]§q.conflictPolicy -ne 'overwrite') { Out-Err 'exists' }
                    Remove-Item -LiteralPath §dest -Force
                }
                Move-Item -LiteralPath §part -Destination §dest -Force
                §fi = Get-Item -LiteralPath §dest -Force
                @{ data = @{ name = §safeName; written = [int64]§fi.Length; entry = (Build-Entry §fi) } } | ConvertTo-Json -Compress -Depth 8
            }
            'upload_cancel' {
                §dir = Resolve-WinPath ([string]§q.dir)
                §uid = Assert-UploadId ([string]§q.uploadId)
                §part = Join-Path §dir (".termove-upload-" + §uid + ".part")
                if (Test-Path -LiteralPath §part) { Remove-Item -LiteralPath §part -Force }
                @{ data = @{ uploadId = [string]§q.uploadId; cancelled = §true } } | ConvertTo-Json -Compress -Depth 6
            }
            'mkdir' {
                §target = if ([string]§q.dir -and [string]§q.name) { Join-Path (Resolve-WinPath ([string]§q.dir)) (Assert-SingleName ([string]§q.name)) } else { Resolve-WinPath ([string]§q.path) }
                §created = New-Item -ItemType Directory -Path §target -ErrorAction Stop
                @{ data = (Build-Entry §created) } | ConvertTo-Json -Compress -Depth 8
            }
            'newfile' {
                §target = Join-Path (Resolve-WinPath ([string]§q.dir)) (Assert-SingleName ([string]§q.name))
                if (Test-Path -LiteralPath §target) { Out-Err 'exists' }
                [System.IO.File]::WriteAllBytes(§target, [byte[]]@())
                @{ data = (Build-Entry (Get-Item -LiteralPath §target -Force)) } | ConvertTo-Json -Compress -Depth 8
            }
            'rename' {
                §src = Resolve-WinPath ([string]§q.path)
                §dest = Join-Path ([System.IO.Path]::GetDirectoryName(§src)) (Assert-SingleName ([string]§q.newName))
                if (Test-Path -LiteralPath §dest) { Out-Err 'exists' }
                Move-Item -LiteralPath §src -Destination §dest
                @{ data = (Build-Entry (Get-Item -LiteralPath §dest -Force)) } | ConvertTo-Json -Compress -Depth 8
            }
            'delete' {
                §target = Resolve-WinPath ([string]§q.path)
                Remove-Item -LiteralPath §target -Force -Recurse:([bool]§q.recursive)
                @{ data = @{ deleted = §target } } | ConvertTo-Json -Compress -Depth 6
            }
            default { Out-Err 'invalid' }
        }
    """.trimIndent().replace('§', '$')

    private suspend fun process(q: JSONObject): JSONObject = coroutineScope {
        val isWindowsSsh = ssh != null && ssh.platform == "windows"
        val cmd = if (ssh != null) {
            ssh.validate()
            val config = RemoteConnections(context, runtime.home).prepare(ssh)
            if (isWindowsSsh) {
                val bootstrap =
                    "\$u=New-Object System.Text.UTF8Encoding(\$false);" +
                        "[Console]::InputEncoding=\$u;[Console]::OutputEncoding=\$u;" +
                        "\$ProgressPreference='SilentlyContinue';" +
                        "\$s=[Console]::In.ReadLine().Trim([char]0xFEFF);" +
                        "\$j=[Console]::In.ReadToEnd().Trim([char]0xFEFF);" +
                        "&([scriptblock]::Create(\$u.GetString([Convert]::FromBase64String(\$s)))) \$j"
                val encoded = java.util.Base64.getEncoder().encodeToString(bootstrap.toByteArray(Charsets.UTF_16LE))
                runtime.command(
                    runtime.executable("bash"),
                    "-c",
                    "exec ssh \"\$@\"",
                    "ssh",
                    "-T",
                    "-o",
                    "BatchMode=yes",
                    "-F",
                    config.path,
                    "termove-target",
                    "powershell.exe -NoProfile -NonInteractive -OutputFormat Text -EncodedCommand $encoded"
                )
            } else {
                val fileArgs = buildString {
                    append("session --protocol 1 files")
                    if (ssh.sessionId.isNotEmpty()) append(" ").append(ssh.sessionId)
                    else if (followActive) append(" --follow-active")
                }
                val remoteFindAndRun = """
                    for candidate in \
                        "§HOME/.termove/bin/termove-session" \
                        "§HOME/.termove/bin/wsh" \
                        "§HOME/Library/Application Support/termove/bin/wsh" \
                        "§HOME/Library/Application Support/termove-dev/bin/wsh" \
                        "§{XDG_DATA_HOME:-§HOME/.local/share}/termove/bin/wsh" \
                        "§{XDG_DATA_HOME:-§HOME/.local/share}/termove-dev/bin/wsh" \
                        "§(command -v termove-session 2>/dev/null || true)" \
                        "§(command -v wsh 2>/dev/null || true)"; do
                        if [ -n "§candidate" ] && [ -x "§candidate" ] && "§candidate" session files --help >/dev/null 2>&1; then
                            exec "§candidate" $fileArgs
                        fi
                    done
                    case "§(uname -s)-§(uname -m)" in
                        Linux-x86_64|Linux-amd64) exit 81 ;;
                        Linux-aarch64|Linux-arm64) exit 82 ;;
                        Darwin-x86_64) exit 83 ;;
                        Darwin-arm64) exit 84 ;;
                    esac
                    exit 127
                """.trimIndent().replace('§', '$')
                val remoteInstall = """
                    set -e
                    umask 077
                    dir="§HOME/.termove/bin"
                    mkdir -p "§dir"
                    tmp=§(mktemp "§dir/.session-XXXXXXXX")
                    trap 'rm -f "§tmp"' EXIT
                    cat > "§tmp"
                    chmod 700 "§tmp"
                    mv -f "§tmp" "§dir/termove-session"
                """.trimIndent().replace('§', '$')
                val wrapper = """
                    set -e
                    req=§(mktemp "§{TMPDIR:-/tmp}/termove-files-req-XXXXXX")
                    trap 'rm -f "§req"' EXIT
                    cat > "§req"
                    ssh_cmd() { ssh -T -o BatchMode=yes -F ${RemoteConnection.shellQuote(config.path)} termove-target "§@"; }
                    if ssh_cmd ${RemoteConnection.shellQuote("/bin/sh -c " + RemoteConnection.shellQuote(remoteFindAndRun))} < "§req"; then
                        exit 0
                    else
                        rc=§?
                    fi
                    case "§rc" in
                        81) helper=linux-amd64 ;;
                        82) helper=linux-arm64 ;;
                        83) helper=darwin-amd64 ;;
                        84) helper=darwin-arm64 ;;
                        *) exit "§rc" ;;
                    esac
                    ssh_cmd ${RemoteConnection.shellQuote("/bin/sh -c " + RemoteConnection.shellQuote(remoteInstall))} < "§TERMOVE_RUNTIME_DATA/session-helpers/§helper"
                    exec ssh_cmd ${RemoteConnection.shellQuote("/bin/sh -c " + RemoteConnection.shellQuote(remoteFindAndRun))} < "§req"
                """.trimIndent().replace('§', '$')
                runtime.command(runtime.executable("bash"), "-c", wrapper)
            }
        } else {
            runtime.command(File(context.applicationInfo.nativeLibraryDir, "libtermove_gitwork.so").path, "--files")
        }

        val process = cmd.redirectError(ProcessBuilder.Redirect.to(File("/dev/null"))).start()
        val watchdog = launch(start = CoroutineStart.UNDISPATCHED) {
            try {
                delay(125_000)
            } finally {
                if (process.isAlive) process.destroyForcibly()
            }
        }
        try {
            process.outputStream.bufferedWriter(Charsets.UTF_8).use { writer ->
                if (isWindowsSsh) {
                    val scriptB64 = java.util.Base64.getEncoder().encodeToString(
                        windowsFallbackScript().toByteArray(Charsets.UTF_8)
                    )
                    writer.write(scriptB64)
                    writer.write("\n")
                }
                writer.write(q.toString())
            }
            val result = process.inputStream.bufferedReader(Charsets.UTF_8).use { reader ->
                val text = StringBuilder()
                val chunk = CharArray(8192)
                while (true) {
                    val count = reader.read(chunk)
                    if (count < 0) break
                    check(text.length + count <= 20 * 1024 * 1024)
                    text.append(chunk, 0, count)
                }
                text.toString()
            }
            check(process.waitFor() == 0)
            JSONObject(result)
        } finally {
            watchdog.cancel()
            process.destroy()
        }
    }

    suspend fun request(q: JSONObject): JSONObject = withContext(Dispatchers.IO) {
        relay?.files(session, q) ?: process(q)
    }
}

private data class DuplicateDecision(val policy: String, val newName: String)

@SuppressLint("SetJavaScriptEnabled")
@Composable
internal fun FilesWorkspace(
    workspace: TerminalWorkspace,
    path: String = "",
    ssh: RemoteConnection? = null,
    relay: RelayClient? = null,
    session: String = "",
    followActive: Boolean = true,
    onInsertPath: ((String) -> Boolean)? = null,
    onLocationChange: ((hostLabel: String, shortPath: String) -> Unit)? = null,
) {
    val context = LocalContext.current
    val zh = AppLanguage.wrap(context).resources.configuration.locales[0].language == "zh"
    val transport = remember(workspace, ssh, relay, session, followActive) {
        FilesTransport(context, workspace.runtime, ssh, relay, session, followActive)
    }
    val scope = rememberCoroutineScope()
    val stateKey = remember(transport, path) { "${transport.stateKey}|$path" }
    var savedCwd by rememberSaveable(stateKey) { mutableStateOf(workspace.fileCwds[stateKey].orEmpty()) }
    var draftJson by rememberSaveable(stateKey) { mutableStateOf(workspace.fileDrafts[stateKey].orEmpty()) }
    var webViewRef by remember { mutableStateOf<WebView?>(null) }
    var pendingUploadDir by remember { mutableStateOf("") }
    val cancelFlag = remember { AtomicBoolean(false) }
    val pendingDuplicates = remember { ConcurrentHashMap<String, CompletableDeferred<DuplicateDecision>>() }

    fun sendNativeEvent(payload: JSONObject) {
        val view = webViewRef ?: return
        view.post {
            view.evaluateJavascript(
                "globalThis.onFilesNativeEvent&&globalThis.onFilesNativeEvent(JSON.parse(" +
                    JSONObject.quote(payload.toString()) +
                    "))",
                null
            )
        }
    }

    fun resolveDisplayName(uri: Uri): String {
        runCatching {
            context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { c ->
                if (c.moveToFirst()) {
                    val idx = c.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                    if (idx >= 0) {
                        val name = c.getString(idx)
                        if (!name.isNullOrBlank()) return FileAccess.safeName(name)
                    }
                }
            }
        }
        val fallback = uri.lastPathSegment?.substringAfterLast('/')?.takeIf { it.isNotBlank() } ?: "upload-${System.currentTimeMillis()}"
        return FileAccess.safeName(fallback)
    }

    fun resolveSize(uri: Uri): Long {
        runCatching {
            context.contentResolver.query(uri, arrayOf(OpenableColumns.SIZE), null, null, null)?.use { c ->
                if (c.moveToFirst()) {
                    val idx = c.getColumnIndex(OpenableColumns.SIZE)
                    if (idx >= 0 && !c.isNull(idx)) return c.getLong(idx).coerceAtLeast(0L)
                }
            }
        }
        return 0L
    }

    fun uploadUris(targetDir: String, uris: List<Uri>) {
        if (uris.isEmpty()) return
        scope.launch(Dispatchers.IO) {
            for (uri in uris) {
                cancelFlag.set(false)
                val originalName = resolveDisplayName(uri)
                val totalBytes = resolveSize(uri)
                val transferId = "up-" + UUID.randomUUID().toString()
                var activeUploadId = ""
                try {
                    sendNativeEvent(
                        JSONObject()
                            .put("type", "transferProgress")
                            .put("id", transferId)
                            .put("kind", "upload")
                            .put("name", originalName)
                            .put("done", 0)
                            .put("total", totalBytes)
                    )
                    var beginRes = transport.request(
                        JSONObject()
                            .put("op", "upload_begin")
                            .put("dir", targetDir)
                            .put("name", originalName)
                            .put("size", totalBytes)
                            .put("confirmed", true)
                    )
                    if (beginRes.has("error")) {
                        sendNativeEvent(
                            JSONObject()
                                .put("type", "transferError")
                                .put("id", transferId)
                                .put("kind", "upload")
                                .put("name", originalName)
                                .put("error", beginRes.optString("error", "unavailable"))
                        )
                        continue
                    }
                    var beginData = beginRes.optJSONObject("data") ?: JSONObject()
                    if (beginData.optBoolean("exists", false)) {
                        val reqId = UUID.randomUUID().toString()
                        val deferred = CompletableDeferred<DuplicateDecision>()
                        pendingDuplicates[reqId] = deferred
                        sendNativeEvent(
                            JSONObject()
                                .put("type", "uploadDuplicate")
                                .put("requestId", reqId)
                                .put("name", originalName)
                                .put("existingSize", beginData.optLong("existingSize", 0L))
                                .put("suggestedName", beginData.optString("suggestedName", originalName))
                        )
                        val decision = try {
                            deferred.await()
                        } finally {
                            pendingDuplicates.remove(reqId)
                        }
                        if (decision.policy == "skip") {
                            sendNativeEvent(JSONObject().put("type", "transferCancelled"))
                            continue
                        }
                        beginRes = transport.request(
                            JSONObject()
                                .put("op", "upload_begin")
                                .put("dir", targetDir)
                                .put("name", originalName)
                                .put("size", totalBytes)
                                .put("conflictPolicy", decision.policy)
                                .put("newName", decision.newName)
                                .put("confirmed", true)
                        )
                        if (beginRes.has("error")) {
                            sendNativeEvent(
                                JSONObject()
                                    .put("type", "transferError")
                                    .put("id", transferId)
                                    .put("kind", "upload")
                                    .put("name", originalName)
                                    .put("error", beginRes.optString("error", "unavailable"))
                            )
                            continue
                        }
                        beginData = beginRes.optJSONObject("data") ?: JSONObject()
                    }
                    if (beginData.optBoolean("skipped", false)) {
                        sendNativeEvent(JSONObject().put("type", "transferCancelled"))
                        continue
                    }

                    val finalName = beginData.optString("name", originalName)
                    activeUploadId = beginData.optString("uploadId")
                    var offset = 0L
                    val buf = ByteArray(256 * 1024)
                    val stream = context.contentResolver.openInputStream(uri)
                        ?: throw IllegalStateException("cannot open selected file")
                    var aborted = false
                    stream.use { input ->
                        while (true) {
                            if (cancelFlag.get()) {
                                aborted = true
                                break
                            }
                            val n = input.read(buf)
                            if (n < 0) break
                            if (n == 0) continue
                            val chunk64 = Base64.encodeToString(buf, 0, n, Base64.NO_WRAP)
                            val chunkRes = transport.request(
                                JSONObject()
                                    .put("op", "upload_chunk")
                                    .put("dir", targetDir)
                                    .put("uploadId", activeUploadId)
                                    .put("offset", offset)
                                    .put("data64", chunk64)
                                    .put("confirmed", true)
                            )
                            if (chunkRes.has("error")) {
                                throw IllegalStateException(chunkRes.optString("error"))
                            }
                            offset += n
                            sendNativeEvent(
                                JSONObject()
                                    .put("type", "transferProgress")
                                    .put("id", transferId)
                                    .put("kind", "upload")
                                    .put("name", finalName)
                                    .put("done", offset)
                                    .put("total", maxOf(totalBytes, offset))
                            )
                        }
                    }

                    if (aborted || cancelFlag.get()) {
                        if (activeUploadId.isNotEmpty()) {
                            runCatching {
                                transport.request(
                                    JSONObject()
                                        .put("op", "upload_cancel")
                                        .put("dir", targetDir)
                                        .put("uploadId", activeUploadId)
                                        .put("confirmed", true)
                                )
                            }
                        }
                        sendNativeEvent(JSONObject().put("type", "transferCancelled"))
                        continue
                    }

                    val commitRes = transport.request(
                        JSONObject()
                            .put("op", "upload_commit")
                            .put("dir", targetDir)
                            .put("uploadId", activeUploadId)
                            .put("name", finalName)
                            .put("size", offset)
                            .put("conflictPolicy", "overwrite")
                            .put("confirmed", true)
                    )
                    if (commitRes.has("error")) {
                        runCatching {
                            transport.request(
                                JSONObject()
                                    .put("op", "upload_cancel")
                                    .put("dir", targetDir)
                                    .put("uploadId", activeUploadId)
                                    .put("confirmed", true)
                            )
                        }
                        sendNativeEvent(
                            JSONObject()
                                .put("type", "transferError")
                                .put("id", transferId)
                                .put("kind", "upload")
                                .put("name", finalName)
                                .put("error", commitRes.optString("error", "unavailable"))
                        )
                        continue
                    }
                    val committedEntry = commitRes.optJSONObject("data")?.optJSONObject("entry")
                    sendNativeEvent(
                        JSONObject()
                            .put("type", "uploadComplete")
                            .put("name", finalName)
                            .put("path", committedEntry?.optString("path") ?: "$targetDir/$finalName")
                    )
                } catch (e: Exception) {
                    if (activeUploadId.isNotEmpty()) {
                        runCatching {
                            transport.request(
                                JSONObject()
                                    .put("op", "upload_cancel")
                                    .put("dir", targetDir)
                                    .put("uploadId", activeUploadId)
                                    .put("confirmed", true)
                            )
                        }
                    }
                    sendNativeEvent(
                        JSONObject()
                            .put("type", "transferError")
                            .put("id", transferId)
                            .put("kind", "upload")
                            .put("name", originalName)
                            .put("error", "unavailable")
                    )
                }
            }
        }
    }

    val photoPicker = rememberLauncherForActivityResult(ActivityResultContracts.PickMultipleVisualMedia()) { uris ->
        uploadUris(pendingUploadDir, uris)
    }
    val documentPicker = rememberLauncherForActivityResult(ActivityResultContracts.OpenMultipleDocuments()) { uris ->
        uploadUris(pendingUploadDir, uris)
    }

    suspend fun performDownload(q: JSONObject): JSONObject = withContext(Dispatchers.IO) {
        cancelFlag.set(false)
        val remotePath = q.getString("path")
        val fileName = FileAccess.safeName(q.optString("name", "download"))
        val totalSize = q.optLong("size", 0L).coerceAtLeast(0L)
        val mode = q.optString("mode", "save")
        val transferId = "dl-" + UUID.randomUUID().toString()
        val tempDir = File(context.cacheDir, "remote-downloads/" + UUID.randomUUID().toString()).apply { mkdirs() }
        val tempFile = File(tempDir, fileName)
        try {
            var offset = 0L
            tempFile.outputStream().use { out ->
                while (true) {
                    if (cancelFlag.get()) {
                        tempDir.deleteRecursively()
                        return@withContext JSONObject().put("cancelled", true)
                    }
                    val readRes = transport.request(
                        JSONObject()
                            .put("op", "read")
                            .put("path", remotePath)
                            .put("offset", offset)
                            .put("length", 256 * 1024)
                            .put("preview", false)
                    )
                    if (readRes.has("error")) {
                        tempDir.deleteRecursively()
                        return@withContext JSONObject().put("error", readRes.optString("error", "unavailable"))
                    }
                    val data = readRes.optJSONObject("data") ?: JSONObject()
                    val b64 = data.optString("data64", "")
                    val bytes = if (b64.isNotEmpty()) Base64.decode(b64, Base64.DEFAULT) else ByteArray(0)
                    if (bytes.isNotEmpty()) {
                        out.write(bytes)
                        offset += bytes.size
                        sendNativeEvent(
                            JSONObject()
                                .put("type", "transferProgress")
                                .put("id", transferId)
                                .put("kind", "download")
                                .put("name", fileName)
                                .put("done", offset)
                                .put("total", maxOf(totalSize, offset))
                        )
                    }
                    if (data.optBoolean("eof", true) || bytes.isEmpty()) break
                }
            }
            val access = FileAccess(context)
            val entry = access.local(tempFile)
            val viewing = FileViewing(context)
            if (mode == "share") {
                val shareUri = viewing.shareUri(entry)
                tempDir.deleteRecursively()
                val intent = viewing.intent(entry, shareUri, share = true).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                withContext(Dispatchers.Main) {
                    context.startActivity(Intent.createChooser(intent, fileName).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                }
                JSONObject().put("shared", true)
            } else {
                val summary = viewing.save(entry)
                tempDir.deleteRecursively()
                JSONObject().put("savedPath", summary)
            }
        } catch (e: Exception) {
            tempDir.deleteRecursively()
            JSONObject().put("error", "unavailable")
        }
    }

    val files = setOf(
        "files-index.html",
        "files-workspace.css",
        "files-mobile.css",
        "files-workspace.js",
        "files-mobile.js",
    )
    val origin = "https://files.termove.invalid/"

    key(transport, path, zh) {
        AndroidView(
            modifier = Modifier.fillMaxSize(),
            factory = { ctx ->
                WebView(ctx).apply {
                    layoutParams = android.view.ViewGroup.LayoutParams(
                        android.view.ViewGroup.LayoutParams.MATCH_PARENT,
                        android.view.ViewGroup.LayoutParams.MATCH_PARENT
                    )
                    val view = this
                    webViewRef = view
                    setBackgroundColor(android.graphics.Color.rgb(16, 18, 22))
                    settings.javaScriptEnabled = true
                    settings.allowFileAccess = false
                    settings.allowContentAccess = false
                    settings.blockNetworkLoads = true
                    webViewClient = object : WebViewClient() {
                        override fun shouldOverrideUrlLoading(view: WebView, req: WebResourceRequest) = true
                        override fun shouldInterceptRequest(view: WebView, req: WebResourceRequest): WebResourceResponse {
                            val file = req.url.lastPathSegment
                            if (file !in files || req.url.toString() != origin + file) {
                                return WebResourceResponse("text/plain", "UTF-8", null)
                            }
                            val mime = when (file!!.substringAfterLast('.')) {
                                "js" -> "application/javascript"
                                "css" -> "text/css"
                                else -> "text/html"
                            }
                            return WebResourceResponse(mime, "UTF-8", ctx.assets.open(file))
                        }
                    }
                    addJavascriptInterface(
                        object {
                            @JavascriptInterface
                            fun request(id: Int, input: String) {
                                runCatching {
                                    val fastQ = JSONObject(input)
                                    when (fastQ.optString("op")) {
                                        "draft" -> {
                                            val next = fastQ.optJSONObject("value")?.toString().orEmpty()
                                            if (next.isEmpty()) workspace.fileDrafts.remove(stateKey)
                                            else workspace.fileDrafts[stateKey] = next
                                        }
                                        "cwdChanged" -> {
                                            val nextPath = fastQ.optString("path")
                                            if (nextPath.isNotBlank()) workspace.fileCwds[stateKey] = nextPath
                                        }
                                    }
                                }
                                scope.launch {
                                    val result = runCatching {
                                        val q = JSONObject(input)
                                        when (q.optString("op")) {
                                            "settings" -> {
                                                val displayHost = transport.hostLabel.ifEmpty {
                                                    if (zh) "本机" else "This device"
                                                }
                                                val activeDraft =
                                                    workspace.fileDrafts[stateKey]?.takeIf { it.isNotBlank() }
                                                        ?: draftJson
                                                if (activeDraft.isNotBlank() && draftJson != activeDraft) {
                                                    draftJson = activeDraft
                                                }
                                                val savedDraft = if (activeDraft.isNotBlank()) {
                                                    runCatching { JSONObject(activeDraft) }.getOrNull()
                                                } else null
                                                val activeCwd =
                                                    workspace.fileCwds[stateKey]?.takeIf { it.isNotBlank() }
                                                        ?: savedCwd
                                                if (activeCwd.isNotBlank() && savedCwd != activeCwd) {
                                                    savedCwd = activeCwd
                                                }
                                                val initialCwd = activeCwd.ifBlank {
                                                    path.ifBlank {
                                                        if (transport.hostLabel.isEmpty()) workspace.runtime.home.path
                                                        else ""
                                                    }
                                                }
                                                val canInsertTerminal =
                                                    onInsertPath != null ||
                                                        (relay != null && workspace.relay.socket != null) ||
                                                        (ssh != null && workspace.selected?.running == true)
                                                JSONObject()
                                                    .put("host", displayHost)
                                                    .put("cwd", initialCwd)
                                                    .put("confirmWrites", relay != null)
                                                    .put("hasTerminal", canInsertTerminal)
                                                    .put("platform", transport.platformHint)
                                                    .put("zh", zh)
                                                    .apply {
                                                        if (savedDraft != null) put("draft", savedDraft)
                                                    }
                                            }
                                            "draft" -> {
                                                val v = q.optJSONObject("value")
                                                val next = v?.toString().orEmpty()
                                                draftJson = next
                                                if (next.isEmpty()) workspace.fileDrafts.remove(stateKey)
                                                else workspace.fileDrafts[stateKey] = next
                                                JSONObject()
                                            }
                                            "cwdChanged" -> {
                                                val nextPath = q.optString("path")
                                                if (nextPath.isNotBlank()) {
                                                    savedCwd = nextPath
                                                    workspace.fileCwds[stateKey] = nextPath
                                                }
                                                val short = q.optString("shortPath", "~")
                                                val label = transport.hostLabel.ifEmpty {
                                                    if (zh) "本机" else "This device"
                                                }
                                                onLocationChange?.invoke(label, short)
                                                JSONObject()
                                            }
                                            "copyPath" -> {
                                                val p = q.optString("path")
                                                if (p.isNotEmpty()) {
                                                    ctx.getSystemService(ClipboardManager::class.java)
                                                        ?.setPrimaryClip(ClipData.newPlainText("path", p))
                                                }
                                                JSONObject()
                                            }
                                            "copyText" -> {
                                                val t = q.optString("text")
                                                ctx.getSystemService(ClipboardManager::class.java)
                                                    ?.setPrimaryClip(ClipData.newPlainText("text", t))
                                                JSONObject()
                                            }
                                            "insertPath" -> {
                                                val quoted = q.optString("quotedPath").ifBlank { q.optString("path") }
                                                val payload = if (quoted.endsWith(" ")) quoted else "$quoted "
                                                val ok = when {
                                                    onInsertPath != null -> onInsertPath.invoke(payload)
                                                    relay != null && workspace.relay.socket != null -> {
                                                        workspace.relay.send(payload)
                                                        true
                                                    }
                                                    workspace.selected?.running == true -> {
                                                        workspace.selected?.terminal?.write(payload)
                                                        true
                                                    }
                                                    else -> false
                                                }
                                                if (ok) JSONObject() else JSONObject().put("error", "unavailable")
                                            }
                                            "pickUpload" -> {
                                                pendingUploadDir = q.optString("dir", "~")
                                                if (q.optString("source") == "photos") {
                                                    photoPicker.launch(
                                                        PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageAndVideo)
                                                    )
                                                } else {
                                                    documentPicker.launch(arrayOf("*/*"))
                                                }
                                                JSONObject()
                                            }
                                            "resolveUploadDuplicate" -> {
                                                val reqId = q.optString("requestId")
                                                pendingDuplicates[reqId]?.complete(
                                                    DuplicateDecision(
                                                        q.optString("policy", "skip"),
                                                        q.optString("newName", "")
                                                    )
                                                )
                                                JSONObject()
                                            }
                                            "cancelTransfer" -> {
                                                cancelFlag.set(true)
                                                JSONObject()
                                            }
                                            "download" -> performDownload(q)
                                            else -> transport.request(q)
                                        }
                                    }.getOrElse { failure ->
                                        if (failure is CancellationException) throw failure
                                        val code = when (failure) {
                                            is javax.net.ssl.SSLException -> "tls"
                                            is java.security.GeneralSecurityException -> "auth"
                                            is java.net.SocketException,
                                            is java.net.SocketTimeoutException,
                                            is java.net.UnknownHostException -> "network"
                                            else -> "unavailable"
                                        }
                                        JSONObject().put("error", code)
                                    }
                                    view.evaluateJavascript(
                                        "receiveFiles($id,JSON.parse(" + JSONObject.quote(result.toString()) + "))",
                                        null
                                    )
                                }
                            }
                        },
                        "TermoveFiles"
                    )
                    loadUrl(origin + "files-index.html")
                }
            },
            onRelease = {
                webViewRef = null
                it.removeJavascriptInterface("TermoveFiles")
                it.destroy()
            }
        )
    }
}
