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

**자동 리뷰 적용 범위** — 제품의 일부로 직접 설계하고 유지보수할 구현물

| 대상 | 자동 리뷰 |
|---|---|
| 자체 게임 클라이언트·서버 | O |
| 자체 애플리케이션·서비스 | O |
| 자체 라이브러리(`oh`, `oui`, `oplat` 등) | O |
| 기능 구현에 관련된 프리팹 | O |
| Codex 스킬·지침·StyleReview 자체와 DB | X |
| 작업용 도구·임시 스크립트 | X |
| 문서·이미지·음원 | X |
| 외부 SDK·자동 생성 코드 | X |

- **섞인 작업** — 대상 구현의 변경분만 리뷰하고 나머지는 필요할 때 근거로 읽어.
- 제외 대상도 명시적으로 리뷰를 요청하면 수행하고, 라이브러리에는 해당 영역의 규칙만 적용해.

### 자동 리뷰 O

1. Before editing code, capture the task-scoped baseline using `scripts/Review-Code.ps1 start`. Register additional files with `add` before editing them.
2. After implementation, run `review` and have an independent reviewer examine the entire task-scoped diff against the user's requirements, applicable StyleReview rules, design intent and actual execution paths.
3. 자동 리뷰는 한 번만 실행하고 판정과 근거를 보고한다. 지적 사항은 위치, 영향, 수정 방향을 포함한다.
4. 리뷰를 통과하면 전체 diff를 함께 제시한다.
5. 결과 보고 후 종료한다. 사용자의 지시 없이 수정하거나 재검토하지 않는다.
6. 사용자가 수정을 요청하면 동일한 절차를 적용한다. 리뷰 통과는 커밋이나 푸시를 허가하지 않는다.

### 사용자 코드 리뷰
- 매 턴 사용자가 코드 리뷰에서 직접 지적한 사항을 별도 요청 없이 건별로 처리한다. 질문이나 자동 리뷰 결과만으로 사용자 판단을 확정하지 않는다.
- 관련 코드와 기존 원칙·사례를 대조한다. 개별 지적은 해당 범위의 사례로 기록하고, 사용자가 일반화한 기준만 원칙으로 등록한다. 같은 지적은 중복 등록하지 않는다.
- 판단이 모호하거나 기존 원칙과 충돌할 때만 해당 건을 보류하고 이유와 선택지를 제시해 하나씩 묻는다. 나머지는 즉시 반영한다.
- 명확해진 지적은 출처와 판단 근거를 담은 JSON을 `scripts/Review-Code.ps1 feedback`에 전달해 저장한다. 비공개 DB 게시와 배포 버전 갱신을 확인하고, 게시 실패 시 재등록하지 않고 `publish`로 재시도한다.

## Before sending a reply

1. Apply rule 23 to the current request, including ordinary conversation. Identify the actual questions, the requested form and any applicable domain requirements. Track the reply number by topic. Check permission before each continuation and stop at the final reply allowed by rule 23. Reset the number only when the topic changes.
2. Match every paragraph, table row and visual to a requested point. Remove unasked follow-ups. For a visual answer, hide the explanatory prose mentally. If the answer vanishes, repair the visual. Check paired views for alignment when a comparison is required.
3. Take the applicable character limit from the loaded rule. When a diff is required, prepare the complete task-scoped diff separately and include it in chat unchanged. Count the rest of the reply, including the summary, spaces and any permission request, before sending. Use `Array.from(candidate).length` in memory for an exact count, returning only the count. If over the limit, keep the essential answer, reserve room to ask permission for any necessary continuation, shorten and recount. Never split a reply into unsolicited messages to bypass the limit.
4. Verify the applicable actions against actual evidence. Resolve omissions within scope, recheck changed text and send only the compliant reply.
