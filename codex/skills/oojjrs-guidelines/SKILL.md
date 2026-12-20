---
name: oojjrs-guidelines
description: Load the canonical shared rules when host instructions name $oojjrs-guidelines, including conversation and Q&A. Reassess each request, select applicable workflows, check chat titles and review replies against the loaded rules. Also use when inspecting or refreshing the rules.
---

# oojjrs Guidelines

## Load the authority

1. Run `scripts/Read-OojjrsGuidelines.ps1` directly in a single shell call with `sandbox_permissions: require_escalated` and a user-facing justification. Scope escalation to that script. Never probe inside the sandbox or launch a child PowerShell. The script checks the final URL and reports the fetched body's SHA-256.
2. Only if the script itself is missing, open `https://oojjrs.github.io/codex/common-work-guidelines.md` directly. Never replace an available script with another fetch route or altered TLS options. If the canonical URL is unreachable, stop rule-dependent work and report the failure.
3. Reuse the body in the current conversation and follow its reload conditions. On a required reload, discard previous rule selections and use the new body. Never persist the body or derived policy as local instructions, cached defaults or memory.
4. Immediately after the canonical read, apply the first-use procedure below to this skill and `oojjrs-work-operations` together. If this file changed, read the installed version before continuing without repeating the canonical read or recording a second use.
5. Apply the usage rule through `$oojjrs-work-operations` for this skill, the common rules and that helper itself. Count these as their actual uses. Reuse the loaded helper for subsequent events.

## Before a skill's first use

- Before reading or executing any other managed skill for the first time in this chat, including a user-named skill or a helper, follow the canonical first-use rule. From the installed `oojjrs-guidelines` directory, run `scripts/Sync-OojjrsSkills.ps1 -FirstUse <skill-name>` with rule 17 escalation on the first attempt. Use the directory name without `$`. Batch names needed together as a PowerShell array. The updater handles its own GitHub access without invoking another skill.
- If the updater is absent, follow the bootstrap in the published skill index. Use only official GitHub sources. Keep the manifest, hashes and unchanged file contents out of chat.
- Use the installed instructions after success. Reuse successful checks across turns and context restoration in the same chat. If the host supplies no thread or session ID, track successful names in conversation context. On failure, report the affected skill and leave it eligible for a retry. Never run a stale or retired copy.

## At each request

- Reassess the latest request, including corrections and follow-ups. Match each current rule to the requested outcome, domain, next action and authorization. Keep the applicable obligations, prohibitions and evidence of completion in working context only. Preserve direct rules even when they have no skill. If the task changes, update the matches before the affected action.
- Enforce rule 5's authority boundary before selecting any action. For read-only work, apply the title and usage rules within rule 5's exceptions and keep the review itself read-only. Distinguish observations, inferences and uncertainty. For a change, identify the authorized content and reserve Git completion for a request that covers it. Reconcile the requested outcomes with the actual results at the end.
- Apply rule 3 to every instruction using the rules already loaded. Identify each independently requested outcome, even when it appears alongside an answer to an earlier question. Skip exempt conversation while still applying chat rules. If the boundary is unclear, consult similar user-confirmed cases in project memory. Ask if still unsure and record the confirmed distinction under the memory rules.
  1. For each new task, silently identify the goal, constraints and completion criteria. Check the conversation and available evidence first. Prepare a separate list of unresolved questions that could change the result. For a continuation, retain decisions and the current question number and reassess only what changed.
  2. Combine the lists in the user's task order. If questions remain, give only the combined count and wait as rule 3 requires. On the user's cue, ask one question, for example `(1/3)`. Continue numbering across tasks. Keep the current number through discussion and corrections. Skip later questions already answered and adjust the total if needed.
  3. An answer alone does not advance the list. A cue alone does not settle an open issue. Ask the next question only when both conditions hold. As soon as the list is empty, including at the outset, follow the required planning or execution route within existing authority.
- For rule 12, compare the current title with the request and any known user or agent title. Check eligibility before renaming. If eligible, name the concrete outcome in the prescribed language. Retain the last agent-set title in context to detect later user edits. Revisit only when the rule permits.

## Before each applicable action

1. Use rule 4's trigger, timing and URL for each reference. Load it at its entry point and apply its authority. Check Unity guidance before Unity skill selection and the practical rules before gated work. Require the specified approval before implementation. Apply document writing rules before any document or HTML edit and their memory provisions at project start, decision points and completion.
   - When the C# business logic guide applies, follow its project-specific enforcement decision. For rule 4 under **Writing Functions**, trace each affected action from every external entry point to the first state change. Identify trust boundaries from actual callers, including UI callbacks and network handlers. A `public` method can be an internal step.
   - Locate each required check and verify that failure stops the action before mutation. If a caller bypasses a check, fix that entry path within scope. Remove a repeated check only if every caller guarantees the condition and it still holds after intervening calls or waits. In a read-only review, report gaps and duplicates with their call paths.
2. Under rule 9, choose the most specific matching workflow for the active phase. Finish that phase before moving to another primary domain. Add only triggered helpers. Check each selected skill before first use, even if the host already lists it. Consult `codex/skills/index.md` only for ambiguous routing. Keep review and diagnosis out of the completion workflow.
3. Use `$oojjrs-file-work` for existing-work protection, working files, text formatting and GitHub shell calls. Apply its protection step before the first affected operation and its GitHub check before dispatch, including read-only requests. The canonical loader above handles its own initial access.
4. Use `$oojjrs-work-operations` for applicable delegation and progress checks as well as usage events. Follow the current policy even when a helper is already loaded.
5. Load the canonical validation rules at the point specified in rule 4. Apply their scope, execution authority, oracle, budget, retry and reporting limits to every downstream check. After ordinary edits, run the prescribed scoped finish and leave the changes for review. For authorized Git or publication actions, route to `$oojjrs-project-finish-work` before staging or committing.
6. If an applicable requirement is unmet, complete it before the dependent action. If blocked, preserve the affected work and report the specific blocker. Loading a reference or announcing a step never counts as performing it.

## Mandatory Code Review

1. Before editing code, capture the task-scoped baseline using `scripts/Review-Code.cjs start`. Register additional files with `add` before editing them.
2. After implementation, run `review` and have an independent reviewer examine the entire task-scoped diff against the user's requirements, applicable StyleReview rules, design intent and actual execution paths.
3. Submit the reviewer's verdict through `decide`. Resolve every finding within scope and repeat the review until it passes. Ask the user about unresolved design decisions. Never bypass an unavailable, blocked or failed review.
4. Any subsequent code change invalidates the previous approval and requires another review.
5. Only after passing review and completing required validation, run `show` and present the complete approved diff in chat. Wait for the user's review before proceeding.
6. Apply the same process to corrections requested by the user. Review approval never grants permission to stage, commit or push.

## Before sending a reply

1. Apply rule 23 to the current request, including ordinary conversation. Identify the actual questions, the requested form and any applicable domain requirements. Track the reply number by topic. Check permission before each continuation and stop at the final reply allowed by rule 23. Reset the number only when the topic changes.
2. Match every paragraph, table row and visual to a requested point. Remove unasked follow-ups. For a visual answer, hide the explanatory prose mentally. If the answer vanishes, repair the visual. Check paired views for alignment when a comparison is required.
3. Take the applicable character limit from the loaded rule. When a diff is required, prepare the complete task-scoped diff separately and include it in chat unchanged. Count the rest of the reply, including the summary, spaces and any permission request, before sending. Use `Array.from(candidate).length` in memory for an exact count, returning only the count. If over the limit, keep the essential answer, reserve room to ask permission for any necessary continuation, shorten and recount. Never split a reply into unsolicited messages to bypass the limit.
4. Verify the applicable actions against actual evidence. Resolve omissions within scope, recheck changed text and send only the compliant reply.
