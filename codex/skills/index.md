# Codex Skill Sources And Routing

When a task matches an available skill, use the most-specific matching skill. Keep the active stack as small as the task permits instead of loading every listed skill.

## Host Custom Instruction

```text
$oojjrs-guidelines
```

## Minimal Stack

`$oojjrs-guidelines` is the entry point. It reads the [canonical work rules](https://oojjrs.github.io/codex/common-work-guidelines.md) and evaluates them on each request. The live rules own applicability, permissions, exceptions and limits. This index identifies procedure owners.

| Area | Rules | Procedure |
| --- | --- | --- |
| Requests and replies | 3, 4, 9, 12, 23 | `$oojjrs-guidelines` |
| Files and GitHub shell access | 1, 7, 8, 17 | `$oojjrs-file-work` |
| Authorized Git and publication | 5, 11 | `$oojjrs-project-finish-work` |
| Workers, progress and usage | 18, 20, 21 | `$oojjrs-work-operations` |

Apply the other rules directly. Use only the applicable steps of each procedure. The core skill checks permission before any action. A request for review or an ordinary local edit does not activate Git completion.

Select one primary domain at a time and add helpers only at their entry points. Share scope evidence and validation results across phases.

## Routing Matrix

| Role | Skill | Load when | Exclusions and precedence |
|---|---|---|---|
| Core | `$oojjrs-guidelines` | Host instructions name it, or the shared rules are needed | Reuse the loaded body and reassess applicability on every request, including chat replies |
| Helper | `$oojjrs-file-work` | Protecting existing work, handling text or temporary files, or preparing a GitHub shell request | Use the overlap helper only if isolation is ambiguous. Git completion requires separate authority |
| Helper | `$oojjrs-work-operations` | Recording actual usage, coordinating agents or monitoring a long-running process | Reuse the helper across uses. Recording alone never justifies delegation |
| Lifecycle | `$oojjrs-project-finish-work` | Explicitly authorized local stage/commit, push, deploy, release, publication, or destructive Git completion | Do not load for ordinary edits left uncommitted for user review; run only triggered checks once and omit inactive gates |
| Helper | `$oojjrs-dirty-worktree-scope-split` | Target changes overlap existing hunks or safe stage/commit isolation is ambiguous | Mere dirty status is insufficient; dirty provenance diagnosis uses Windows forensics |
| Helper | `$oojjrs-visual-qa` | Rendered visual evidence is the request or a materially necessary validation gate | Do not auto-add after every visual-file edit |
| Helper | `$oojjrs-multi-repo-integration-workflow` | One requested outcome requires coordinated planning or changes across two or more repositories whose contracts, versions, or dependency order interact | Owns cross-repository ordering and handoffs only; use the most-specific content domain sequentially per repository and do not use it for unrelated parallel deliverables or lookup-only searches |
| Domain | `$oojjrs-project-design-document-router` | Focused `Design.html` review, cleanup, or update | Large creation/recovery uses Design builder instead |
| Domain | `$oojjrs-design-html-builder` | Image-heavy creation, recovery, substantial layout conversion, or `Design.html` rebuild, including `H:\Game\Mines` document structure | Supersedes Design router; Mines asset work may precede it as a separate phase |
| Domain | `$oojjrs-readme-doc-generation` | README/public entry docs are the primary deliverable | Another primary domain edits its incidental README directly; this exclusion never forbids the README edit itself |
| Domain | `$oojjrs-guideline-maintenance` | Public guidance itself is the primary deliverable and no skill artifact changes | Skill/routing artifacts use skill maintenance; Unity C# convention sets use convention maintenance |
| Domain | `$oojjrs-unity-csharp-convention-maintenance` | Unity C# convention rules or translations themselves change | Not for applying the convention during code edits |
| Domain | `$oojjrs-skill-maintenance` | Public skill source, metadata, routing, install, or validation changes | Owns related common-rule routing alignment; do not add guideline maintenance |
| Domain | `$oojjrs-codex-work-incident-forensics` | Reconstructing what Codex was authorized to do and what actually happened across prior tasks | Read-only; corrective edits route later to the applicable maintenance or project workflow |
| Domain | `$oojjrs-run-dhlottery-buyer` | Preparing, dry-running, explicitly executing, publishing, or scheduling the local DHLottery helper | UI-only purchase flow; never collect credentials or bypass the fresh final confirmation |
| Domain | `$oojjrs-steamworks` | Steamworks integration, SDK, API, SteamPipe, partner, or operations work | Uses Valve official docs; no generic web research substitute |
| Domain | `$oojjrs-steam-achievements` | Registering or updating approved achievement definitions, supported-language text, icons, and requested Partner publication | Owns Partner achievement registration; artwork creation, SDK unlock logic, and announcements use their own phases |
| Domain | `$oojjrs-steam-announcements` | Steam update announcements, patch notes, full-language translation, or announcement publication | Owns prior-announcement reference, fixed localized text, player-facing scope and publication; deployment is a separate Steamworks phase |
| Domain | `$oojjrs-unity-package-code-change-workflow` | Runtime or Editor C# behavior and public API changes in UnityO-prefixed packages | Fallback only; entity, Steamworks, migration, docs-primary, asset-only, and release-only work use their specific domains |
| Domain | `$oojjrs-unity-package-docset-maintenance` | Creating, restructuring, updating, or auditing UnityO package `Documentation~`, API docs, or a complete docset | Incidental code-change docs stay with package code change; root README-only uses README generation |
| Domain | `$oojjrs-unity-package-src-migration` | Moving an Assets-based Unity package into `Packages/src` | Directly performs needed version and README edits; do not add release, standalone README, or generic asset skills during migration |
| Domain | `$oojjrs-unity-package-release` | A governed UnityO package is being committed, or its version/release is explicitly requested | Not for game versions or package-root migration; generic finish owns Git completion while push/release still require explicit authorization |
| Domain | `$oojjrs-unity-asset-safety` | General Unity asset mutation with no more-specific workflow | Official Unity CLI only; fallback behind package, project-art, sprite, audio, animation, localization, and prefab domains |
| Domain | `$oojjrs-unity-input-actions-workflow` | Creating, changing, renaming, removing, or diagnosing Unity Input System action assets, maps, actions, bindings, control schemes, or generated wrappers | Official Unity CLI only; owns `.inputactions` changes and wrapper regeneration, while application behavior and hotkey presentation stay separately scoped |
| Domain | `$oojjrs-unity-localization-string-table-workflow` | Adding, renaming, migrating, or auditing Unity Localization string-table keys and locale entries | Owns StringTable integrity and its Unity asset safety; not for ordinary translation, UI layout, or unrelated assets |
| Domain | `$oojjrs-unity-csharp-entity-workflow` | Unity Entity/Data/Record/Manager additions and integrations | Classify Record-only, Data-and-Record, or Data-only first; ask about ReferenceIndex whenever Data is requested |
| Domain | `$oojjrs-unity-animation-asset-workflow` | AnimationClip, AnimatorController, override-controller, curve, state, transition, parameter, or binding mutation | Official Unity CLI only; prefab wiring uses the prefab workflow |
| Domain | `$oojjrs-unity-prefab-edit-workflow` | Creating or mutating prefab hierarchy, components, fields, overrides, references, or asset location | Official Unity CLI mutation; never direct YAML |
| Domain | `$oojjrs-unity-prefab-guid-usage-lookup` | Read-only Unity serialized reference/GUID tracing | No completion workflow for read-only lookup |
| Domain | `$oojjrs-image-first-art-workflow` | General new or revised raster art and visual assets | Not for 2D animation or a more-specific project art pipeline |
| Domain | `$oojjrs-crude-doodle-meme` | User asks to create a 짤, reaction image, or crude gag doodle in the user's established style | Owns the meme's visual and comedy language; use image-first art as its generation helper |
| Domain | `$oojjrs-mines-art-asset-pipeline` | `H:\Game\Mines` art, UI asset, effect, theme, inventory, or Unity asset work | Supersedes generic image and Unity asset domains; only narrow existing Design asset-entry sync, not document structure or audio |
| Domain | `$oojjrs-game-audio-asset-workflow` | Explicit existing-SFX sourcing and audition, explicitly requested audio processing, project installation, previews, or Design synchronization | Route SFX creation and iteration directly to ElevenLabs; source existing audio only when explicitly requested; never process SFX without a current explicit edit request |
| Domain | `$oojjrs-elevenlabs-sound-effects` | SFX creation or iteration, concrete-source mapping, Korean user explanation, English provider prompting, and delegation to ElevenLabs' official `$sound-effects` skill | An unnumbered create or retry request authorizes one call; preserve generated output untouched and do not preload for broader game-audio work |
| Domain | `$oojjrs-ai-music-generator` | Default explicit paid BGM or instrumental generation/download phase | Do not preload for a larger integrated game-audio task; a user-named active provider takes precedence |
| Domain | `$oojjrs-bgmstore-listening-pages` | Local BgmStore daily or separate-batch listen page creation, appending tracks, index links and saved assessment integration | Reuses the shared player and server; paid generation, audio processing and hosted publication are separate phases |
| Domain | `$oojjrs-bgmstore-workshop-publishing` | Publish existing BgmStore tracks to the private music workshop Site, including catalog, media import, activation, player preferences, and verification | Music generation and game asset integration are separate phases; use Sites hosting during the Site deployment phase |
| Domain | `$oojjrs-windows-repo-forensics` | Windows path, folder provenance, OneDrive, case, or false-dirty diagnosis | Read-only by default; actual mixed-hunk isolation uses dirty helper |

## Conditional Public References

Use rule 4 of the [canonical work rules](https://oojjrs.github.io/codex/common-work-guidelines.md) for the complete list of shared references and their exact entry points. The validation rules control validation across domains. Reading a reference does not grant permission to execute a task.

Additional domain references:

- Unity C# code: `https://oojjrs.github.io/codex/unity-csharp-coding-convention.md`
- `Design.html`: `https://oojjrs.github.io/codex/guideline-design-generation.review.md`
- GitHub-facing README: `https://oojjrs.github.io/codex/guideline-readme-generation.review.md`

## Automatic Install

PowerShell:

```powershell
$repository = "oojjrs/oojjrs.github.io"
$ref = Invoke-RestMethod -Uri "https://api.github.com/repos/$repository/git/ref/heads/master"
$commit = [string]$ref.object.sha
$url = "https://raw.githubusercontent.com/$repository/$commit/codex/skills/install.ps1"
$path = Join-Path $env:TEMP "codex-skill-install.ps1"
Invoke-WebRequest -UseBasicParsing -Uri $url -OutFile $path
powershell -ExecutionPolicy Bypass -File $path -SourceCommit $commit
```

Every full install or explicit refresh checks the complete active official `oojjrs-*` skill set discovered under `codex/skills` from one pinned GitHub commit. It downloads and writes only missing or changed files, leaves matching files untouched, verifies Git blob hashes, and removes installed skills disabled or deleted upstream. Preserved disabled sources under `codex/skills-disabled` are not installed or automatically discovered. New, disabled, reactivated, or removed skills are discovered from their source location rather than maintained in a fixed installer list. Default destination is `$CODEX_HOME/skills`, or `~/.codex/skills` when `$CODEX_HOME` is unset.

### First use in a chat

After the canonical read, check the core skill and usage helper together. Before using each additional managed skill, pass its name to the same command. Run these commands under common rule 17. An example from the installed `oojjrs-guidelines` directory follows.

```powershell
.\scripts\Sync-OojjrsSkills.ps1 -FirstUse oojjrs-guidelines,oojjrs-work-operations
```

For the first-use bootstrap on an older installation, resolve the current official commit and download `install.ps1` as above. Use a task-owned path under the project's `$Trash` directory. Replace the final installation command with `& $path -FirstUse oojjrs-guidelines,oojjrs-work-operations`. The updater resolves the active branch for each new check. Never run the full installation command as an automatic fallback.

The updater checks the complete active manifest at one commit. Only missing or changed files for the skills in use are downloaded and written. Automatic checks do not clean up files or install external tools. A retired skill is unavailable even if a local copy remains. A full explicit refresh handles cleanup. A successful check records only skill names under `skills/.oojjrs-first-use/` using a hash of the chat ID. A failed check is retried on the next use.

`oojjrs-guidelines` installs these scripts:

- `Sync-OojjrsSkills.ps1` is the verified copy of `codex/skills/install.ps1` distributed by the installer. It requires `-FirstUse` when invoked under this name.
- `Read-OojjrsGuidelines.ps1` directly fetches only the canonical common-rules URL, rejects a different final URL, and reports the fetched body's `active-sha256`. It has no local or cache fallback.
- `Test-OojjrsTextFormat.ps1` checks exact touched files once against their tracked encoding/EOL state and never auto-normalizes a mixed-EOL original. Use check-only mode by default; `-Fix` already verifies its own write.

The repository file `codex/common-work-guidelines.md` is the publication source. It does not override the active canonical URL before commit, push, and site publication.

## Skill URLs

- `oojjrs-guidelines`: [Web](https://oojjrs.github.io/codex/skills/oojjrs-guidelines/SKILL/) · [Source](https://raw.githubusercontent.com/oojjrs/oojjrs.github.io/refs/heads/master/codex/skills/oojjrs-guidelines/SKILL.md)
- `oojjrs-file-work`: [Web](https://oojjrs.github.io/codex/skills/oojjrs-file-work/SKILL/) · [Source](https://raw.githubusercontent.com/oojjrs/oojjrs.github.io/refs/heads/master/codex/skills/oojjrs-file-work/SKILL.md)
- `oojjrs-work-operations`: [Web](https://oojjrs.github.io/codex/skills/oojjrs-work-operations/SKILL/) · [Source](https://raw.githubusercontent.com/oojjrs/oojjrs.github.io/refs/heads/master/codex/skills/oojjrs-work-operations/SKILL.md)
- `oojjrs-project-finish-work`: [Web](https://oojjrs.github.io/codex/skills/oojjrs-project-finish-work/SKILL/) · [Source](https://raw.githubusercontent.com/oojjrs/oojjrs.github.io/refs/heads/master/codex/skills/oojjrs-project-finish-work/SKILL.md)
- `oojjrs-dirty-worktree-scope-split`: [Web](https://oojjrs.github.io/codex/skills/oojjrs-dirty-worktree-scope-split/SKILL/) · [Source](https://raw.githubusercontent.com/oojjrs/oojjrs.github.io/refs/heads/master/codex/skills/oojjrs-dirty-worktree-scope-split/SKILL.md)
- `oojjrs-visual-qa`: [Web](https://oojjrs.github.io/codex/skills/oojjrs-visual-qa/SKILL/) · [Source](https://raw.githubusercontent.com/oojjrs/oojjrs.github.io/refs/heads/master/codex/skills/oojjrs-visual-qa/SKILL.md)
- `oojjrs-multi-repo-integration-workflow`: [Web](https://oojjrs.github.io/codex/skills/oojjrs-multi-repo-integration-workflow/SKILL/) · [Source](https://raw.githubusercontent.com/oojjrs/oojjrs.github.io/refs/heads/master/codex/skills/oojjrs-multi-repo-integration-workflow/SKILL.md)
- `oojjrs-project-design-document-router`: [Web](https://oojjrs.github.io/codex/skills/oojjrs-project-design-document-router/SKILL/) · [Source](https://raw.githubusercontent.com/oojjrs/oojjrs.github.io/refs/heads/master/codex/skills/oojjrs-project-design-document-router/SKILL.md)
- `oojjrs-design-html-builder`: [Web](https://oojjrs.github.io/codex/skills/oojjrs-design-html-builder/SKILL/) · [Source](https://raw.githubusercontent.com/oojjrs/oojjrs.github.io/refs/heads/master/codex/skills/oojjrs-design-html-builder/SKILL.md)
- `oojjrs-readme-doc-generation`: [Web](https://oojjrs.github.io/codex/skills/oojjrs-readme-doc-generation/SKILL/) · [Source](https://raw.githubusercontent.com/oojjrs/oojjrs.github.io/refs/heads/master/codex/skills/oojjrs-readme-doc-generation/SKILL.md)
- `oojjrs-guideline-maintenance`: [Web](https://oojjrs.github.io/codex/skills/oojjrs-guideline-maintenance/SKILL/) · [Source](https://raw.githubusercontent.com/oojjrs/oojjrs.github.io/refs/heads/master/codex/skills/oojjrs-guideline-maintenance/SKILL.md)
- `oojjrs-unity-csharp-convention-maintenance`: [Web](https://oojjrs.github.io/codex/skills/oojjrs-unity-csharp-convention-maintenance/SKILL/) · [Source](https://raw.githubusercontent.com/oojjrs/oojjrs.github.io/refs/heads/master/codex/skills/oojjrs-unity-csharp-convention-maintenance/SKILL.md)
- `oojjrs-skill-maintenance`: [Web](https://oojjrs.github.io/codex/skills/oojjrs-skill-maintenance/SKILL/) · [Source](https://raw.githubusercontent.com/oojjrs/oojjrs.github.io/refs/heads/master/codex/skills/oojjrs-skill-maintenance/SKILL.md)
- `oojjrs-codex-work-incident-forensics`: [Web](https://oojjrs.github.io/codex/skills/oojjrs-codex-work-incident-forensics/SKILL/) · [Source](https://raw.githubusercontent.com/oojjrs/oojjrs.github.io/refs/heads/master/codex/skills/oojjrs-codex-work-incident-forensics/SKILL.md)
- `oojjrs-run-dhlottery-buyer`: [Web](https://oojjrs.github.io/codex/skills/oojjrs-run-dhlottery-buyer/SKILL/) · [Source](https://raw.githubusercontent.com/oojjrs/oojjrs.github.io/refs/heads/master/codex/skills/oojjrs-run-dhlottery-buyer/SKILL.md)
- `oojjrs-steamworks`: [Web](https://oojjrs.github.io/codex/skills/oojjrs-steamworks/SKILL/) · [Source](https://raw.githubusercontent.com/oojjrs/oojjrs.github.io/refs/heads/master/codex/skills/oojjrs-steamworks/SKILL.md)
- `oojjrs-unity-package-code-change-workflow`: [Web](https://oojjrs.github.io/codex/skills/oojjrs-unity-package-code-change-workflow/SKILL/) · [Source](https://raw.githubusercontent.com/oojjrs/oojjrs.github.io/refs/heads/master/codex/skills/oojjrs-unity-package-code-change-workflow/SKILL.md)
- `oojjrs-unity-package-docset-maintenance`: [Web](https://oojjrs.github.io/codex/skills/oojjrs-unity-package-docset-maintenance/SKILL/) · [Source](https://raw.githubusercontent.com/oojjrs/oojjrs.github.io/refs/heads/master/codex/skills/oojjrs-unity-package-docset-maintenance/SKILL.md)
- `oojjrs-unity-package-src-migration`: [Web](https://oojjrs.github.io/codex/skills/oojjrs-unity-package-src-migration/SKILL/) · [Source](https://raw.githubusercontent.com/oojjrs/oojjrs.github.io/refs/heads/master/codex/skills/oojjrs-unity-package-src-migration/SKILL.md)
- `oojjrs-unity-package-release`: [Web](https://oojjrs.github.io/codex/skills/oojjrs-unity-package-release/SKILL/) · [Source](https://raw.githubusercontent.com/oojjrs/oojjrs.github.io/refs/heads/master/codex/skills/oojjrs-unity-package-release/SKILL.md)
- `oojjrs-unity-asset-safety`: [Web](https://oojjrs.github.io/codex/skills/oojjrs-unity-asset-safety/SKILL/) · [Source](https://raw.githubusercontent.com/oojjrs/oojjrs.github.io/refs/heads/master/codex/skills/oojjrs-unity-asset-safety/SKILL.md)
- `oojjrs-unity-input-actions-workflow`: [Web](https://oojjrs.github.io/codex/skills/oojjrs-unity-input-actions-workflow/SKILL/) · [Source](https://raw.githubusercontent.com/oojjrs/oojjrs.github.io/refs/heads/master/codex/skills/oojjrs-unity-input-actions-workflow/SKILL.md)
- `oojjrs-unity-localization-string-table-workflow`: [Web](https://oojjrs.github.io/codex/skills/oojjrs-unity-localization-string-table-workflow/SKILL/) · [Source](https://raw.githubusercontent.com/oojjrs/oojjrs.github.io/refs/heads/master/codex/skills/oojjrs-unity-localization-string-table-workflow/SKILL.md)
- `oojjrs-unity-csharp-entity-workflow`: [Web](https://oojjrs.github.io/codex/skills/oojjrs-unity-csharp-entity-workflow/SKILL/) · [Source](https://raw.githubusercontent.com/oojjrs/oojjrs.github.io/refs/heads/master/codex/skills/oojjrs-unity-csharp-entity-workflow/SKILL.md)
- `oojjrs-unity-animation-asset-workflow`: [Web](https://oojjrs.github.io/codex/skills/oojjrs-unity-animation-asset-workflow/SKILL/) · [Source](https://raw.githubusercontent.com/oojjrs/oojjrs.github.io/refs/heads/master/codex/skills/oojjrs-unity-animation-asset-workflow/SKILL.md)
- `oojjrs-unity-prefab-edit-workflow`: [Web](https://oojjrs.github.io/codex/skills/oojjrs-unity-prefab-edit-workflow/SKILL/) · [Source](https://raw.githubusercontent.com/oojjrs/oojjrs.github.io/refs/heads/master/codex/skills/oojjrs-unity-prefab-edit-workflow/SKILL.md)
- `oojjrs-unity-prefab-guid-usage-lookup`: [Web](https://oojjrs.github.io/codex/skills/oojjrs-unity-prefab-guid-usage-lookup/SKILL/) · [Source](https://raw.githubusercontent.com/oojjrs/oojjrs.github.io/refs/heads/master/codex/skills/oojjrs-unity-prefab-guid-usage-lookup/SKILL.md)
- `oojjrs-image-first-art-workflow`: [Web](https://oojjrs.github.io/codex/skills/oojjrs-image-first-art-workflow/SKILL/) · [Source](https://raw.githubusercontent.com/oojjrs/oojjrs.github.io/refs/heads/master/codex/skills/oojjrs-image-first-art-workflow/SKILL.md)
- `oojjrs-crude-doodle-meme`: [Web](https://oojjrs.github.io/codex/skills/oojjrs-crude-doodle-meme/SKILL/) · [Source](https://raw.githubusercontent.com/oojjrs/oojjrs.github.io/refs/heads/master/codex/skills/oojjrs-crude-doodle-meme/SKILL.md)
- `oojjrs-mines-art-asset-pipeline`: [Web](https://oojjrs.github.io/codex/skills/oojjrs-mines-art-asset-pipeline/SKILL/) · [Source](https://raw.githubusercontent.com/oojjrs/oojjrs.github.io/refs/heads/master/codex/skills/oojjrs-mines-art-asset-pipeline/SKILL.md)
- `oojjrs-game-audio-asset-workflow`: [Web](https://oojjrs.github.io/codex/skills/oojjrs-game-audio-asset-workflow/SKILL/) · [Source](https://raw.githubusercontent.com/oojjrs/oojjrs.github.io/refs/heads/master/codex/skills/oojjrs-game-audio-asset-workflow/SKILL.md)
- `oojjrs-elevenlabs-sound-effects`: [Web](https://oojjrs.github.io/codex/skills/oojjrs-elevenlabs-sound-effects/SKILL/) · [Source](https://raw.githubusercontent.com/oojjrs/oojjrs.github.io/refs/heads/master/codex/skills/oojjrs-elevenlabs-sound-effects/SKILL.md)
- `oojjrs-ai-music-generator`: [Web](https://oojjrs.github.io/codex/skills/oojjrs-ai-music-generator/SKILL/) · [Source](https://raw.githubusercontent.com/oojjrs/oojjrs.github.io/refs/heads/master/codex/skills/oojjrs-ai-music-generator/SKILL.md)
- `oojjrs-bgmstore-listening-pages`: [Web](https://oojjrs.github.io/codex/skills/oojjrs-bgmstore-listening-pages/SKILL/) · [Source](https://raw.githubusercontent.com/oojjrs/oojjrs.github.io/refs/heads/master/codex/skills/oojjrs-bgmstore-listening-pages/SKILL.md)
- `oojjrs-bgmstore-workshop-publishing`: [Web](https://oojjrs.github.io/codex/skills/oojjrs-bgmstore-workshop-publishing/SKILL/) · [Source](https://raw.githubusercontent.com/oojjrs/oojjrs.github.io/refs/heads/master/codex/skills/oojjrs-bgmstore-workshop-publishing/SKILL.md)
- `oojjrs-windows-repo-forensics`: [Web](https://oojjrs.github.io/codex/skills/oojjrs-windows-repo-forensics/SKILL/) · [Source](https://raw.githubusercontent.com/oojjrs/oojjrs.github.io/refs/heads/master/codex/skills/oojjrs-windows-repo-forensics/SKILL.md)

- `oojjrs-steam-announcements`: [Web](https://oojjrs.github.io/codex/skills/oojjrs-steam-announcements/SKILL/) · [Source](https://raw.githubusercontent.com/oojjrs/oojjrs.github.io/refs/heads/master/codex/skills/oojjrs-steam-announcements/SKILL.md)

- `oojjrs-steam-achievements`: [Web](https://oojjrs.github.io/codex/skills/oojjrs-steam-achievements/SKILL/) · [Source](https://raw.githubusercontent.com/oojjrs/oojjrs.github.io/refs/heads/master/codex/skills/oojjrs-steam-achievements/SKILL.md)

## Disabled Skill Sources

- `oojjrs-suno-music`: preserved intact under [`codex/skills-disabled/oojjrs-suno-music`](https://github.com/oojjrs/oojjrs.github.io/tree/master/codex/skills-disabled/oojjrs-suno-music), excluded from installation, automatic discovery, and BGM routing until explicitly reactivated.
