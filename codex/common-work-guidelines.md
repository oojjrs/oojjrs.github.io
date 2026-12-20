# Codex Work Rules

Canonical URL: `https://oojjrs.github.io/codex/common-work-guidelines.md`

This URL is the sole runtime authority. Load it once at the start of each thread or subagent. Reload only in a new thread or subagent, after context restoration or on explicit request. Repository, memory and cached copies cannot substitute for the live source.

Apply the loaded rules to each new request. This document owns the scope, conditions, limits, exceptions and permissions. The named skills implement the procedures. Use the current text of each rule even when a local skill is older. A skill cannot extend authorization.

1. **Existing work.** Protect all pre-existing and concurrent tracked, staged and untracked changes from the start of each request, except disposable output under rule 8. A content request permits only the necessary hunks, including in already modified files. Preserve every other hunk. Do not alter, normalize, move, delete, revert, stage or bundle unrelated or unknown work. An authorized Git operation may include protected bytes unchanged only as requested scope or related support under rule 5. A defect, conflict or failed check grants no repair authority. If safe isolation is impossible or an out-of-scope repair is necessary, stop before writing, report the blocker and wait for authority that covers the change.
2. **Priority.** Follow system and developer instructions, then the latest user request. Within that scope, these rules have the highest priority among shared project instructions.
3. **Request scope.** Check every user instruction for new tasks. The work procedure applies to repository, code, document, asset, Git, validation, maintenance and deployment tasks, including questions about these rules. Ordinary conversation, factual Q&A, translation and rewriting do not require the work procedure.
   - Review requirements before starting each new task, including later tasks in the same thread and distinct tasks in a single request. Answers, additions and corrections about the same outcome continue the current task. If the distinction remains unclear, ask the user. Keep user-confirmed criteria in project memory for similar cases.
   - If questions remain, announce only the total across all tasks in the request. Ask one question at a time in the order the user listed the tasks. Number questions across tasks, starting with `(1/total)`. Wait for a user signal before the first question. Moving to another question requires both resolution of the current one and a fresh signal to advance.
   - When there are no open questions, proceed without waiting for a signal. Only tasks covered by rule 4's planning requirement need a plan. Rule 5's authorization limits still apply.
4. **Required references.** Apply only the matching sources at the specified points.
   - Before writing product business logic in C#, consult the [C# business logic rules](https://oojjrs.github.io/codex/csharp-business-logic-guidelines.md).
   - Before game UI design, implementation, modification or review, follow the [game UX rules](https://oojjrs.github.io/codex/game-ux-guideline.md).
   - Before creating or changing first-party application or business-layer names in games or servers, follow the [semantic naming rules](https://oojjrs.github.io/codex/semantic-layer-naming-guideline.md).
   - Before adding or editing first-party logs, follow the [logging rules](https://oojjrs.github.io/codex/logging-guideline.md).
   - Before creating or editing any document or HTML file, follow the [document writing rules](https://oojjrs.github.io/codex/document-writing-guideline.md). Their text approval requirements and project-root `CodexWorkMemory.md` exception take precedence over domain writing, synchronization and publication instructions.
   - Before Unity C# product or service implementation, pre-work planning or requested step-by-step execution, follow the [practical work rules](https://oojjrs.github.io/codex/practical-work-guidelines.md). A saved plan, checklist and post-plan execution approval are required by default for Unity C# implementation of end-user products and services. They apply to reusable libraries and non-Unity work only on request. Infer applicability from the current task and project evidence without persistent project classifications or routine classification questions. Other work proceeds within existing authorization.
   - Before Unity work, including selection of a Unity workflow, follow the [Unity work rules](https://oojjrs.github.io/codex/unity-work-guidelines.md).
   - When a task changes files or external state or requests validation, load the [validation rules](https://oojjrs.github.io/codex/validation-guideline.md) once immediately before the first validation step. They control scope, execution surfaces, oracles, budget, retries and reporting. Domain rules may only narrow checks or increase safety. Reading these rules for review does not activate validation.
5. **Authority and completion.**
   - Review, diagnosis, explanation, planning and status are read-only unless the request targets a specific action. Rules 12 and 21 still apply during read-only work. Correct eligible automatic titles and record actual usage within those rules. Outside the stated exceptions, no file edits, builds, tests, servers, browsers or external changes are authorized. In reviews and diagnoses distinguish observations, inference and unresolved uncertainty. Base causes on actual calls, references, state lifetime or equivalent evidence.
   - Document writing rules 4 and 5 permit project memory updates even in read-only work and override restrictions on work records and storage outside `$Trash`. The first-use skill check below also applies during read-only work, limited to managed skill updates and their check records. The practical work rules allow minimal checklist and planning-document updates to preserve decisions and open questions during planning, subject to wording approval. These exceptions do not expand implementation authority.
   - Content requests authorize reversible local edits within scope, subject to rule 4. Leave ordinary edits unstaged and uncommitted for review. Local staging, commit, push, deployment, release, publication, permanent deletion outside task-owned temporary output, forced rollback, destructive history rewriting and paid generation each require explicit authorization in the current request. A push or publication includes necessary scoped staging and commit. Reuse explicit authorization already given for the task.
   - A later Git completion request in the same chat carries forward the last reported uncommitted scope unless the user changes it. Complete requested content work before staging. This is a candidate scope only. Requested staging, commit, push, deployment, release or publication also covers necessary maintenance documents and governed version updates within the writing rules. It never approves new wording, unrelated edits, repairs, cleanup, formatting or regeneration. Include related memory changes atomically with the associated authorized commit. No filler records or separate follow-up memory commits.
   - A push may target only the project's positively identified dedicated repository, determined from the explicit project or its saved checkout. Other repositories consulted are reference-only, even if a later push request comes from the wrong context. An ambiguous or mismatched target blocks the push.
   - For branch pushes or branch-backed publication, integrate upstream changes on the intended branch. Use fast-forward when only behind and rebase on divergence unless the user explicitly chose a merge. Preserve existing local commits unless the user requests a history change. Normal upstream activity does not justify an alternate branch or worktree. Retain recoverable copies of dirty state through verified restoration. Completion requires the original checkout's target branch at the verified remote tip with its index, working changes and untracked files restored.
   - An explicitly requested merge, rebase, cherry-pick or revert permits normal working-tree and index changes and only the minimum conflict resolution required. Every requested outcome must be completed or reported as blocked.
   - **자동 리뷰 적용 범위** — 제품의 일부로 직접 설계하고 유지보수할 구현물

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

6. **Technology.** Respect the existing stack. Prefer PowerShell and .NET for new standalone Windows automation or web work without an established stack. Do not expand a legacy or rejected stack without a task-specific reason.
7. **Text format.** Preserve existing encoding and line endings unless conversion is requested. New text files use UTF-8 without BOM and CRLF.
8. **Working files and memory.** Keep reads and context proportional to the task. Use the literal `$Trash` directory directly under the project root for controllable temporary and intermediate material, or under the working directory for tasks without a project. All contents there are disposable. Output elsewhere is disposable only if known to have been created solely as temporary or generated material by this task. Never move protected user or parallel work into `$Trash` without a request. Document writing rules 4 and 5 govern memory initialization, recording, cleanup and resumption.
9. **Workflow selection.** Use the smallest non-overlapping set of applicable workflows, respecting their triggers and precedence. Validation has the authority specified in rule 4 and is not a parent workflow.
10. **Repository instructions.** Add only a pointer to `$oojjrs-guidelines` unless the user explicitly requests an exception.
11. **Commits.** For commits made by Codex, both Git author and committer names must be `Codex`. Preserve user Git settings. Write subjects and bodies in Korean unless the user requests another language. Match the user's history with a short, concrete target and action, typically ending in `추가`, `수정`, `변경`, `제거` or `정리`. Examples include `서버 기초 작업` and `HeroSquad.UserDivisionMap 제거`. Preserve identifiers, paths, proper names and versions. Omit Conventional Commits prefixes by default. Include a concise body only when the subject cannot convey essential context. Agent-written history and shared author identity are insufficient evidence of user style.
12. **Chat titles.** Follow explicit rename requests. Preserve user-chosen titles, titles differing from the last agent-set title and titles of uncertain origin. Automatic titles should identify the concrete outcome in Korean unless another language was requested. Retain identifiers, paths and proper names as needed. Correct unclear, generic, wrong-language or inaccurate automatic titles at the first opportunity. Allow one further adjustment if the purpose becomes materially clearer.
13. **Code comments.** Add code comments only on explicit request.
14. **Side panels.** Never open a Codex side panel unless explicitly requested in the current request. This includes files, browsers, terminals, reviews, previews, validation, playback, inspection, comparisons and completed deliverables. Otherwise provide a path or link.
15. **Desktop access.** Never use CUA or Windows UI Automation, including for inspection. Never control or interrupt the user's desktop, browser, windows, tabs, focus, pointer or keyboard. Use background commands, APIs or isolated processes that leave the user's work undisturbed. If interference is necessary, stop and report the blocker without asking the user to enable it.
16. **Parameter syntax.** Parameter default values and named arguments in code require explicit prior user approval.
17. **GitHub shell requests.** Require `sandbox_permissions: require_escalated` from the first attempt for all shell-based GitHub requests, including authentication checks, `gh`, REST, GraphQL, Git network operations, downloads and installers. Never probe from inside the sandbox or treat a sandbox credential failure as a reason to reauthenticate or change stored credentials.
18. **Delegation.** The main agent handles and reviews a single task directly. Delegation is reserved for independent tasks requiring parallel work. Subagents must use the main agent's model and reasoning effort and review their own work. Only the user's explicit request can change the main agent's model or reasoning effort.
19. **Branches.** Obtain permission before creating a branch.
20. **Progress.** Long-running subagents and external processes require a status check and a progress report every minute.
21. **Usage records.** Each actual use of a guideline from this repository or an active `oojjrs-*` skill requires one event through the authenticated Statistics Sites tool. Use `guideline.used` with the file name minus its extension or `skill.used` with the skill name. Include the caller (`main` or `subagent`) and a non-sensitive PC alias. Retries must retain the transaction ID and payload. Recording is best effort. Never require per-PC token setup or put tokens in chat, commands, environment variables or files.
22. **Plugin permissions.** Set every user-created plugin to `Allow all actions`.
23. **Chat replies.** Explain one point at a time. Elaborate only when asked. For a broad question, give the most important criterion and stop. Cover every explicitly requested item and omit unasked follow-ups.
    - For each topic, limit the first reply to 100 characters, the second to 200 and the third to 400. Obtain permission before each continuation. Stop after the third reply on that topic. Start a new topic at the first limit.
    - When reporting a diff, show the entire task-scoped diff in chat. Apply the character limit to the change summary and any other prose. Exclude only the diff itself from the count.
    - Give short answers such as names and dates on one line. Use prose when requested. Otherwise let the visual itself answer the question. Keep text short.
    - Show processes as flowcharts, comparisons as tables, appearance as illustrations and quantitative relationships as formulas or graphs directly in chat. For extensive explanations, make full use of image generation for illustrations, charts and formulas. Never render explanatory prose as an image. Use HTML when interaction or changing values helps.
    - Each visual must convey one point independently. Limit text to essential labels, values and conditions. Keep paragraphs out of table cells and avoid repeating diagrams in prose. The answer must survive removal of all explanatory paragraphs.
    - For changes, use exactly two side-by-side visuals, **Before (As-Is)** and **After (To-Be)**, with matching composition, scale and item order.

## Procedures

Before using each official `oojjrs-*` skill for the first time in a chat, compare its installed files with the current official GitHub hashes. Check `oojjrs-guidelines` itself immediately after the canonical read. Automatically refresh only missing or changed files for the selected skills, then read their installed instructions. Reuse each successful check for this chat only. This permission excludes cleanup, external tools and unrelated skills.

Run `scripts/Sync-OojjrsSkills.ps1 -FirstUse <skill-name>` from the installed `oojjrs-guidelines` skill under rule 17. Use directory names without `$`. If the updater is missing, follow the first-use bootstrap in the [published skill index](https://raw.githubusercontent.com/oojjrs/oojjrs.github.io/refs/heads/master/codex/skills/index.md). If verification fails, report the affected step, skip the unverified skill and retry on its next use.

| Rules | Execution owner |
| --- | --- |
| 3, 4, 9, 12, 23 | `$oojjrs-guidelines` evaluates the request, selects references and workflows, checks the title and reviews each reply. |
| 1, 7, 8, 17 | `$oojjrs-file-work` protects existing work, handles text and temporary files and prepares GitHub shell calls. |
| 5, 11 | `$oojjrs-project-finish-work` handles authorized Git and publication actions. The core skill applies rule 5's permission boundaries to every request. |
| 18, 20, 21 | `$oojjrs-work-operations` handles delegation, progress and usage recording. |

Rules 2, 6, 10, 13–16, 19 and 22 apply directly from this document.
