---
name: oojjrs-skill-maintenance
description: Maintain and synchronize user-authored oojjrs-* Codex skills through GitHub, including active installation sources and intentionally disabled preserved sources. Use whenever one is created, changed, enabled, disabled, routed, published, installed, refreshed, or synchronized; every refresh checks the complete active set but transfers only changed or missing files.
---

# oojjrs Skill Maintenance

Before creating or editing any document or HTML file, read and follow `https://oojjrs.github.io/codex/document-writing-guideline.md`. Its text-addition approval rule takes precedence over this skill's writing, content, and synchronization instructions.

Publication and full-set installation transfer approved source bytes; they never authorize authoring extra wording. Maintain the GitHub repository's `codex/skills` tree as the source of truth for the user's shared Codex skills.

For authorized commits and publication, use `$oojjrs-project-finish-work`, including its pre-commit check against the canonical commit-message rule. Skill maintenance does not define a separate message language or template.

## Requirements

지침을 수정하면 StyleReview 색인과 배포본을 함께 갱신하고, 푸시할 원문과 고정 버전의 색인이 일치하지 않으면 푸시를 중단한다.

1. Prefix every user-authored skill with `oojjrs-` so its ownership is clear from the name.
2. Keep every active user-authored skill and every file it needs under `codex/skills` so a clean Codex machine can reproduce the complete active skill environment.
3. Keep an intentionally disabled skill intact under `codex/skills-disabled`. Exclude it from active routing, installation, and automatic discovery; retain its complete files so it can be explicitly reactivated later.
4. Give every active skill a precise frontmatter `description`, keep implicit invocation enabled, and use the most-specific available skill whenever a task matches it.
5. Check every active official `oojjrs-*` skill and its files against one immutable GitHub commit per install or refresh. Keep matching files untouched. Never use unpublished workspace copies. For an automatic first-use check, follow the canonical procedure through `$oojjrs-guidelines`. Transfer only missing or changed files for the selected skills. Reject retired skills and leave cleanup and tool installation to full explicit refreshes. Full installs and explicit refreshes synchronize the complete set and remove installed skills disabled or deleted upstream.
6. When disabling or reactivating a skill, move its entire directory between `codex/skills` and `codex/skills-disabled`, update routing and catalogs in the same change, and never keep duplicate active and disabled copies.
7. When publication is authorized, push the completed sources first and then run the full installer from that pushed commit. Report full synchronization only after the complete active managed set is present and verified.
