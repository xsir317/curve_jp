$ErrorActionPreference = 'Stop'

$baseline = (git rev-parse 33361db906d6).Trim()
if ($LASTEXITCODE -ne 0 -or $baseline -notmatch '^[a-f0-9]{40}$') { throw 'Rollback baseline is unavailable' }
$patch = 'tools/curve-grouped-study-rollback.patch'
$patchHash = (Get-FileHash -LiteralPath $patch -Algorithm SHA256).Hash.ToLowerInvariant()
$short = $patchHash.Substring(0, 12)
$image = "curve-web:$short"
$context = ".release/grouped-rollback-source-$short-$([Guid]::NewGuid().ToString('N').Substring(0, 8))"
$archive = ".release/curve-web-$short.tar"
if (Test-Path -LiteralPath $archive) { throw "Rollback archive already exists at $archive" }
New-Item -ItemType Directory -Path $context | Out-Null
git archive --format=tar --output="$context.tar" $baseline
if ($LASTEXITCODE -ne 0) { throw 'Rollback source archive failed' }
tar.exe -xf "$context.tar" -C $context
if ($LASTEXITCODE -ne 0) { throw 'Rollback source extraction failed' }
git apply --directory=$context --whitespace=nowarn $patch
if ($LASTEXITCODE -ne 0) { throw 'Rollback compatibility patch does not apply to the baseline' }

docker build --platform linux/amd64 --label "org.opencontainers.image.revision=$baseline" --label "io.curve.rollback.patch=$patchHash" --tag $image $context
if ($LASTEXITCODE -ne 0) { throw 'Rollback image build failed' }
docker image save --output $archive $image
if ($LASTEXITCODE -ne 0) { throw 'Rollback image archive failed' }
$manifest = tar.exe -xOf $archive index.json | ConvertFrom-Json
if ($LASTEXITCODE -ne 0 -or $manifest.manifests.Count -ne 1) { throw 'Unexpected rollback OCI archive index' }
$details = @{
  revision = $baseline
  patchSha256 = $patchHash
  short = $short
  image = $manifest.manifests[0].digest
  candidateSha = (Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash.ToLowerInvariant()
  candidateBytes = (Get-Item -LiteralPath $archive).Length
}
$details | ConvertTo-Json | Tee-Object -FilePath .release/grouped-study-rollback.json
