param()
$ErrorActionPreference = 'Stop'
$nodeRuntime = (Get-Command node).Source
$mainRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$dispatchRoot = [IO.Path]::GetFullPath((Join-Path $mainRoot '../Mockup - Copy (2)'))
$services = @(
    @{ Root = $mainRoot; Folder = 'backend'; Port = 3001; Kind = 'backend' },
    @{ Root = $mainRoot; Folder = 'frontend'; Port = 5173; Kind = 'frontend' },
    @{ Root = $dispatchRoot; Folder = 'backend'; Port = 3011; Kind = 'backend' },
    @{ Root = $dispatchRoot; Folder = 'frontend'; Port = 5183; Kind = 'frontend' }
)
foreach ($service in $services) {
    $workspace = Join-Path $service.Root $service.Folder
    if (!(Test-Path -LiteralPath $workspace)) { throw "Missing workspace: $workspace" }
    $listener = Get-NetTCPConnection -LocalPort $service.Port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($listener) { Write-Output "Port $($service.Port) already running (PID $($listener.OwningProcess)); reusing it."; continue }
    $logs = Join-Path $service.Root 'tmp/runtime'
    [IO.Directory]::CreateDirectory($logs) | Out-Null
    if ($service.Kind -eq 'backend') {
        $arguments = @('--watch', '--watch-preserve-output', '-r', 'ts-node/register/transpile-only', 'src/main.ts')
    } else {
        $vite = Join-Path $workspace 'node_modules/vite/bin/vite.js'
        $arguments = @(('"' + $vite + '"'), '--host', '127.0.0.1', '--port', $service.Port, '--strictPort')
    }
    $process = Start-Process -FilePath $nodeRuntime -ArgumentList $arguments -WorkingDirectory $workspace -WindowStyle Hidden -RedirectStandardOutput (Join-Path $logs "local-$($service.Port).stdout.log") -RedirectStandardError (Join-Path $logs "local-$($service.Port).stderr.log") -PassThru
    Write-Output "Started $($service.Kind) on $($service.Port), PID $($process.Id). Logs: $logs"
}
