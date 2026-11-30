<#
.SYNOPSIS
  Runs N generations of the self-play -> train -> export -> evaluate loop:
  the actual strength-building iteration described in README.md step 6.

  Each generation:
    1. selfplay-nn against the current champion model to generate data
    2. train.py on that generation's data (fresh small net each time)
    3. export_onnx.py to an ONNX candidate
    4. arena: candidate vs champion, alternating colors
    5. promote the candidate to champion only if it wins clearly more often

.PARAMETER Generations
  Number of iterations to run.
.PARAMETER Games
  Self-play games per generation.
.PARAMETER Iterations
  MCTS/PUCT simulations per move during self-play and arena.
.PARAMETER ArenaGames
  Games played in the champion-vs-candidate evaluation match.
.PARAMETER PromoteThreshold
  Candidate must win at least this fraction of decided (non-draw) arena
  games to replace the champion.
#>
param(
    [int]$Generations = 3,
    [int]$Games = 40,
    [int]$Iterations = 300,
    [int]$ArenaGames = 20,
    [double]$PromoteThreshold = 0.55
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

$env:PATH = "$env:USERPROFILE\.cargo\bin;$env:PATH"
$env:PYTHONUTF8 = "1"

$modelsDir = Join-Path $root "models"
$dataDir = Join-Path $root "data"
New-Item -ItemType Directory -Force -Path $modelsDir, $dataDir | Out-Null

# torch.onnx's dynamo exporter writes weights to a sibling "<name>.onnx.data"
# file referenced *by that exact filename* inside the .onnx proto, so each
# generation gets its own directory with a fixed "model.onnx" name — renaming
# just the .onnx file breaks the external-data reference.
function Copy-OnnxModel([string]$srcOnnx, [string]$destDir) {
    New-Item -ItemType Directory -Force -Path $destDir | Out-Null
    $destOnnx = Join-Path $destDir "model.onnx"
    Copy-Item $srcOnnx $destOnnx -Force
    $srcData = "$srcOnnx.data"
    if (Test-Path $srcData) {
        Copy-Item $srcData "$destOnnx.data" -Force
    }
    return $destOnnx
}

$champion = Join-Path $root "engine\model.onnx"
if (-not (Test-Path $champion)) {
    throw "No starting champion model at $champion. Run the python/ training pipeline once first (see README)."
}
$championPath = Copy-OnnxModel $champion (Join-Path $modelsDir "gen0")
Write-Host "Starting champion: $championPath"

for ($gen = 1; $gen -le $Generations; $gen++) {
    Write-Host "`n=== Generation $gen/$Generations ==="

    $dataPath = Join-Path $dataDir "gen$gen.jsonl"
    Write-Host "-- self-play ($Games games, $Iterations sims/move) --"
    & "$root\target\release\qqq.exe" selfplay-nn $championPath $Games $Iterations $dataPath
    if ($LASTEXITCODE -ne 0) { throw "selfplay-nn failed" }

    $checkpointPath = Join-Path $root "python\checkpoint_gen$gen.pt"
    Write-Host "-- training --"
    Push-Location (Join-Path $root "python")
    python train.py --data $dataPath --out $checkpointPath --epochs 5
    if ($LASTEXITCODE -ne 0) { Pop-Location; throw "train.py failed" }

    $candidateDir = Join-Path $modelsDir "gen$gen"
    New-Item -ItemType Directory -Force -Path $candidateDir | Out-Null
    $candidatePath = Join-Path $candidateDir "model.onnx"
    Write-Host "-- exporting --"
    python export_onnx.py --checkpoint $checkpointPath --out $candidatePath
    if ($LASTEXITCODE -ne 0) { Pop-Location; throw "export_onnx.py failed" }
    Pop-Location

    Write-Host "-- arena: candidate (A) vs champion (B), $ArenaGames games --"
    $arenaOutput = & "$root\target\release\qqq.exe" arena $candidatePath $championPath $ArenaGames $Iterations
    $arenaOutput | ForEach-Object { Write-Host $_ }
    if ($LASTEXITCODE -ne 0) { throw "arena failed" }

    $resultLine = $arenaOutput | Select-String "ARENA_RESULT wins_a=(\d+) wins_b=(\d+) draws=(\d+)"
    if (-not $resultLine) { throw "could not parse arena result" }
    $winsA = [int]$resultLine.Matches[0].Groups[1].Value
    $winsB = [int]$resultLine.Matches[0].Groups[2].Value
    $decided = $winsA + $winsB

    if ($decided -gt 0 -and ($winsA / $decided) -ge $PromoteThreshold) {
        Write-Host "Candidate promoted: $winsA/$decided decided games ($([math]::Round(100.0*$winsA/$decided,1))%)."
        $championPath = $candidatePath
    } else {
        Write-Host "Candidate rejected: $winsA/$decided decided games (threshold $PromoteThreshold). Keeping champion."
    }
}

Write-Host "`nFinal champion: $championPath"
Copy-OnnxModel $championPath (Join-Path $root "engine") | Out-Null
Write-Host "Copied to engine\model.onnx"
