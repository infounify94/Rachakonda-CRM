$ErrorActionPreference = "Stop"
Set-Location -LiteralPath (Resolve-Path "$PSScriptRoot/../..")
$bundle = Join-Path $PWD 'rs-crm-release.tar.gz'
tar.exe -czf $bundle src public prisma/schema.prisma prisma/migrations scripts tests ops/crm package.json package-lock.json next.config.ts next-env.d.ts postcss.config.mjs tsconfig.json vitest.config.ts
if ($LASTEXITCODE -ne 0) { throw "Packaging failed" }
$names = tar.exe -tzf $bundle
if ($LASTEXITCODE -ne 0 -or ($names -match '(^|/)(\.env[^/]*|build|deploy|storage|node_modules|\.next|\.git|[^/]+\.(pem|key))(/|$)')) { throw "Check archive before use" }
Get-FileHash -LiteralPath $bundle -Algorithm SHA256
