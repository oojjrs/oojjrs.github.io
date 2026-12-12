---
name: oojjrs-file-work
description: Apply the loaded common rules to existing work, text edits, temporary output and shell-based GitHub access. Use before the relevant operation, including read-only GitHub requests. Route ambiguous hunk isolation and authorized Git completion to their dedicated skills.
---

# oojjrs File Work

Use the canonical rules already loaded by `$oojjrs-guidelines`. If absent, load them through that skill first. Take permissions, file formats, directories and execution settings from the current rules. Reuse this procedure across the request.

## Protect the working set (rule 1)

- Establish the affected paths and existing changes at request start. For Git work distinguish the working tree, index and untracked paths. For a plain directory inspect the intended targets. Reuse current evidence and refresh it when a target changes or a new path enters scope.
- Match proposed edits to the authorized outcome. Keep unrelated hunks intact even in a target file. When existing and requested work overlap or ownership is ambiguous, use `$oojjrs-dirty-worktree-scope-split` before writing or staging. If safe separation fails, preserve both versions and stop before mutation.
- If an existing defect falls outside the authorized content, report it without repairing it. Hand off eligible existing bytes and their provenance to the completion workflow only under rule 5. Protection alone never determines staging eligibility.

## Working files (rules 7 and 8)

- Use targeted searches, batch independent reads and reuse unchanged evidence. Resolve the project root and the temporary location specified in rule 8. Keep controllable intermediates there. Verify ownership before removing generated output elsewhere. Keep protected work out of disposable locations.
- Use the document writing rules for project memory, including resumption, decision recording and the final omission check. Keep the memory exception scoped to its designated file.
- Before editing, identify each existing file's encoding, BOM and line endings. Preserve them unless conversion was requested. For a new file, use the format from rule 7. Preserve an original with mixed line endings without a whole-file rewrite.
- At the validation point prescribed by rule 4, use `scripts/Test-OojjrsTextFormat.ps1` from the installed `oojjrs-guidelines` skill with the exact touched text paths. Follow the validation rules for check-only mode, corrections and reuse of results. For any batch with new files, pass the loaded rule 7 values as `-NewFileEncoding` and `-NewFileLineEnding` in both check and fix modes. Use the matching parameter choices. If the rule cannot be mapped, report the mismatch without guessing or rewriting. Share the result with the finish workflow to avoid duplicate passes.

## GitHub shell access (rule 17)

Identify the destination and transport before launching a shell request. For a matching request, set the permission mode specified by the loaded rule and provide the required justification on the initial call. Apply this to direct commands, scripts and Git remotes. If an earlier sandbox attempt failed, use the required execution context before drawing conclusions about credentials. Do not change credentials based on that failure.
