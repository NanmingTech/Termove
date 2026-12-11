# We source this file with -NoExit -File
$env:PATH = {{.WSHBINDIR_PWSH}} + "{{.PATHSEP}}" + $env:PATH

# Source dynamic script from wsh token
$termove_swaptoken_output = wsh token $env:TERMOVE_SWAPTOKEN pwsh 2>$null | Out-String
if ($termove_swaptoken_output -and $termove_swaptoken_output -ne "") {
    Invoke-Expression $termove_swaptoken_output
}
Remove-Variable -Name termove_swaptoken_output
Remove-Item Env:TERMOVE_SWAPTOKEN

# Load Termove completions
wsh completion powershell | Out-String | Invoke-Expression

if ($PSVersionTable.PSVersion.Major -ge 7 -and $PSStyle.FileInfo.Directory -eq "`e[44;1m") {
    $PSStyle.FileInfo.Directory = "`e[34;1m"
}

$global:_TERMOVE_SI_FIRSTPROMPT = $true
$global:_termove_active_line = $null
$global:_termove_osc = [char]27 + "]"
$global:_termove_bel = [char]7

function global:_termove_si_blocked {
    return ($env:TMUX -or $env:STY -or $env:TERM -like "tmux*" -or $env:TERM -like "screen*")
}

function global:_termove_si_event($kind, $data) {
    $payload = ConvertTo-Json -Compress -InputObject $data
    [Console]::Write("${global:_termove_osc}16162;$kind;$payload${global:_termove_bel}")
}

# Preserve the user's PSReadLine bindings and multiline editing. The host invokes
# this function once for a submitted line, independently of the Enter binding.
$reader = Get-Command PSConsoleHostReadLine -CommandType Function -ErrorAction SilentlyContinue
if ($reader -and !$global:_termove_original_readline) {
    $global:_termove_original_readline = $reader.ScriptBlock
    function global:PSConsoleHostReadLine {
        $line = & $global:_termove_original_readline
        if ($line -and !(_termove_si_blocked)) {
            $global:_termove_active_line = $line
            $global:_termove_native_command = $false
            $errorsFound = $null
            $tokens = $null
            $ast = [System.Management.Automation.Language.Parser]::ParseInput($line, [ref]$tokens, [ref]$errorsFound)
            $statements = $ast.EndBlock.Statements
            if ($statements.Count -eq 1 -and $statements[0] -is [System.Management.Automation.Language.PipelineAst] -and $statements[0].PipelineElements.Count -eq 1) {
                $element = $statements[0].PipelineElements[0]
                if ($element -is [System.Management.Automation.Language.CommandAst]) {
                    $name = $element.GetCommandName()
                    if ($name -and $name -match '^[\w./\\:-]+$') {
                        $resolved = Get-Command $name -ErrorAction SilentlyContinue | Select-Object -First 1
                        $global:_termove_native_command = $resolved -and $resolved.CommandType -eq 'Application'
                    }
                }
            }
            $bytes = [Text.Encoding]::UTF8.GetBytes($line)
            _termove_si_event C @{cmd64=[Convert]::ToBase64String($bytes)}
        }
        return $line
    }
}

function global:_termove_si_prompt($ok, $nativeCode) {
    if (_termove_si_blocked) { return }
    if ($global:_TERMOVE_SI_FIRSTPROMPT) {
        _termove_si_event M @{shell="pwsh"; shellversion=$PSVersionTable.PSVersion.ToString(); integration=[bool]$global:_termove_original_readline}
        $global:_TERMOVE_SI_FIRSTPROMPT = $false
    }
    if ($null -ne $global:_termove_active_line) {
        $h = Get-History -Count 1
        $result = if ($ok) { "succeeded" } else { "failed" }
        if ($h.CommandLine -eq $global:_termove_active_line -and $h.ExecutionStatus -eq "Stopped") { $result = "interrupted" }
        $data = @{result=$result}
        if ($global:_termove_native_command -and $null -ne $nativeCode) { $data.exitcode = $nativeCode }
        _termove_si_event D $data
        $global:_termove_active_line = $null
    }
    $encoded = [Uri]::EscapeDataString($PWD.Path)
    [Console]::Write("${global:_termove_osc}7;file://localhost/$encoded${global:_termove_bel}")
    _termove_si_event A @{}
}

if (!$global:_termove_original_prompt) { $global:_termove_original_prompt = $function:prompt }
function global:prompt {
    $ok = $?
    _termove_si_prompt $ok $global:LASTEXITCODE
    if ($global:_termove_original_prompt) { & $global:_termove_original_prompt }
    else { "PS $($PWD.Path)> " }
}
