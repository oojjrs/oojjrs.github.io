---
name: oojjrs-project-finish-work
description: Complete explicitly authorized staging, commit, push, deploy, release, publication or destructive Git work. Use for the requested operation only. Preserve unrelated content and leave ordinary edits for review.
---

# oojjrs Project Finish Work

Use the [common work rules](https://oojjrs.github.io/codex/common-work-guidelines.md) already loaded by `$oojjrs-guidelines`. If absent, obtain them through that skill. Apply rules 5 and 11 for authorization, scope, integration and commit style. Use `$oojjrs-file-work` for work protection, formatting and GitHub shell access, including the first network call.

## Establish authority and scope

1. Identify the requested operation and every requested outcome. Reuse explicit authority, including necessary prerequisite operations covered by rule 5. When the user follows up on earlier work, start from the last reported uncommitted scope and incorporate the latest instructions. Never infer unrelated changes from a completion request.
2. Record the initiating checkout, branch and tip before any isolated or detached work. For a push, identify the project's dedicated repository from the request or saved project checkout. Verify the Git root, remote fetch and push URLs and exact target ref. Stop on a mismatch or ambiguity. Apply the branch rule before creating any branch.
3. For a branch push or branch-backed publication, follow the synchronization procedure below before freezing the final scope. Preserve existing local commits as history. Do not include them in the uncommitted change selection.

## Synchronize the branch

1. Fetch the exact remote and branch. Compare both sides with the fetched tip. If already equal or ahead, keep the current history. If only behind, fast-forward with `git merge --ff-only` using the fetched tip. On divergence, apply the method chosen under rule 5 to that tip with `git rebase` or the expressly requested `git merge`. Preserve dirty state as described below before either operation. Use the initiating checkout for ordinary upstream changes.
2. Before moving a dirty branch, preserve the index, unstaged changes and untracked files recoverably. Retain that reference until restoration is verified. Integrate the upstream commits, restore the preserved state before continuing and check the result against the original state. Resolve only conflicts within authorized scope. On an unsafe conflict keep the preservation and report the exact blocker.
3. If the remote advances before the push, refresh the target and reconcile the change before retrying. A race never grants permission to force the push. For a requested merge, rebase, cherry-pick or revert, limit conflict resolution to what that operation needs.

## Freeze and stage

1. Complete all requested content actions before freezing. Identify governed versions and maintenance documents from the intended paths. Apply only triggered policies. Follow the [document writing rules](https://oojjrs.github.io/codex/document-writing-guideline.md) before a document or HTML edit, including exact wording approval. Finish the memory check under its rules 4 and 5. Include eligible records in the associated commit. A standalone memory task may have its own explicitly requested commit.
2. Immediately before staging, take one fresh status snapshot. Reconcile the working tree, index and untracked paths with the requested outcome, including review-time changes. Classify each candidate by semantic role as requested, related support, unrelated or unknown. Use `$oojjrs-dirty-worktree-scope-split` for overlapping or ambiguous changes. Stop if safe separation is impossible.
3. Freeze only the reconciled scope. Preserve existing eligible bytes without editing them. Stage exact paths or isolated hunks. Preserve unrelated index entries outside the task commit. Never stage just to prepare a report.
4. Review `git diff --cached --name-status`, the staged diff and `git diff --cached --check` once when staging is final. If staged content changes, review only the affected final content and governing policy. For staging-only work, stop at the authorized boundary.

## Commit and verify

지침을 수정하면 StyleReview 색인과 배포본을 함께 갱신하고, 푸시할 원문과 고정 버전의 색인이 일치하지 않으면 푸시를 중단한다.

1. Compare the proposed subject and any necessary body with the staged changes and the loaded rule 11. Check the requested language, user style, identifiers and versions. Resolve the identity from that rule.
2. Set `GIT_AUTHOR_NAME` and `GIT_COMMITTER_NAME` only for the Git commit process. Immediately after committing, run `git show -s --format='%an|%cn' HEAD` and compare both values with the required identity. Report a mismatch before proceeding. Do not alter the user's Git configuration.
3. Push only to the verified target when authorized. Read back that exact remote ref and verify it contains the pushed commit. Reconcile the initiating checkout with the verified tip and confirm its preserved state. If an isolated rebase rewrote the initiating tip, retain a recoverable backup. Move the original branch only after confirming it has not independently advanced and every original commit is represented in the pushed history. On an independent advance or restoration conflict, keep the backup and report the blocker.
4. For other external outcomes, read back the requested target. Follow the relevant publication workflow for deployed content or full-set skill synchronization. Report success only from observed results.

## Review and report

Reuse existing format and scoped review results only while both bytes and paths are unchanged. Follow the loaded validation rules and share one format check with the file workflow. Final staged review replaces an ordinary diff review. Do not launch builds, tests, servers or browsers solely because code changed.

Report in Korean the completed action, resulting identifier or target, checks actually run and meaningful residual risk. Omit inactive checks, unrelated working changes and routine history.
