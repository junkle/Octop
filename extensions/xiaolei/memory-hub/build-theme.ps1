param([string]$Octop=(Join-Path $PSScriptRoot '..\..\..'),[string]$Version='HEAD')
$ErrorActionPreference='Stop'
$PSNativeCommandUseErrorActionPreference=$true
$Octop = (Resolve-Path -LiteralPath $Octop).Path
if (-not (Test-Path -LiteralPath "$Octop\dashboard\node_modules\vite\bin\vite.js")) {
  throw "Install the Octop dashboard dependencies in $Octop\dashboard before building the theme."
}
$work=Join-Path $env:TEMP ('xl-theme-'+[guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $work | Out-Null
Write-Output $work
git -C $Octop diff --exit-code $Version -- dashboard/package-lock.json
git -C $Octop archive --format=tar --output="$work\src.tar" $Version dashboard src/octop/infra/gateway/channels/catalog.json
tar -xf "$work\src.tar" -C $work
$dash="$work\dashboard"
New-Item -ItemType Junction -Path "$dash\node_modules" -Target "$Octop\dashboard\node_modules" | Out-Null
$target="$dash\src\pages\KnowledgeBases"
Copy-Item "$PSScriptRoot\MemoryHub*" -Destination $target
$index=(Get-Content "$target\index.tsx" -Raw).Replace("`r`n","`n")
function Update-HubText([string]$original,[string]$replacement){
 if (($script:index.Split($original,[StringSplitOptions]::None)).Count -ne 2) {throw "Unexpected source at $original"}
 $script:index=$script:index.Replace($original,$replacement)
}
Update-HubText 'const [pageTab, setPageTab] = useState<"mine" | "memory">("mine");' ''
Update-HubText 'const canConfigureKb = userCan(user, "knowledge_settings");' @'
const canConfigureKb = userCan(user, "knowledge_settings");
  const graphAllowed = user?.role === "admin";
  const [localTab, setLocalTab] = useState<"mine" | "memory">("mine");
  const pageTab = graphAllowed && searchParams.get("tab") === "business" ? "business" : localTab;
  const switchTab = (key: string) => {
    const next = new URLSearchParams(searchParams);
    if (key === "business" && graphAllowed) next.set("tab","business");
    else { next.delete("tab"); setLocalTab(key === "memory" ? "memory" : "mine"); }
    setSearchParams(next, {replace:true});
  };
'@
Update-HubText 'onChange={(key) => setPageTab(key as "mine" | "memory")}' 'onChange={switchTab}'
Update-HubText 'children: <KnowledgeMemoryTab />,' 'children: <KnowledgeMemoryTab />'
Update-HubText "children: <KnowledgeMemoryTab />`n            }," @'
children: <KnowledgeMemoryTab />,
            },
            ...(graphAllowed ? [{
              key:"business", label:<TabLabel>企业知识图谱</TabLabel>,
              children: pageTab === "business" ? <MemoryHubLive/> : null,
            }] : []),
'@
$index="import MemoryHubLive from './MemoryHubLive';`n"+$index
Set-Content -LiteralPath "$target\index.tsx" -Value $index -Encoding utf8NoBOM
Push-Location $dash
try {
 node .\node_modules\typescript\bin\tsc -b --force
 node .\node_modules\vite\bin\vite.js build --outDir "$work\theme\dist" --logLevel warn
 Copy-Item "$PSScriptRoot\theme.json" "$work\theme\theme.json"
 tar -czf "$work\xl-memory-theme.tar.gz" -C "$work\theme" theme.json dist
 Get-FileHash "$work\xl-memory-theme.tar.gz"
} finally {Pop-Location}
