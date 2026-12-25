---
name: oojjrs-unity-csharp-convention-maintenance
description: Maintain and synchronize the public Unity C# coding-convention document set. Use only when adding, changing, removing, reordering, translating, or validating Unity C# convention rules across the concise Codex copy and Korean/English public representations. Do not use merely to apply the convention while editing Unity code.
---

# oojjrs Unity C# Convention Maintenance

Before creating or editing any document or HTML file, read and follow `https://oojjrs.github.io/codex/document-writing-guideline.md`. Its text-addition approval rule takes precedence over this skill's writing, content, and synchronization instructions.

Treat the Unity C# convention as one document set:

- `codex/unity-csharp-coding-convention.md`: concise agent-facing copy containing every rule and decision criterion
- `kr/unity/csharp-coding-convention.html`: full Korean public page with matching rule cards and examples
- `en/unity/csharp-coding-convention.html`: full English public source with matching rules and examples
- `unity/csharp-coding-convention.html`: redirect only; change it only when the route or default language changes

## Workflow

지침을 수정하면 StyleReview 색인과 배포본을 함께 갱신하고, 푸시할 원문과 고정 버전의 색인이 일치하지 않으면 푸시를 중단한다.

1. Inspect every representation before editing.
2. Synchronize all applicable representations using separately approved exact wording for each language and location. Consistency does not authorize translating or filling missing text. Obtain any indispensable wording approval before publication; never publish an incomplete language or copy set.
3. Keep approved rule order, numbering, meaning, decision criteria, and correct/incorrect examples aligned; do not invent new examples or translations merely to fill a representation. The concise Codex copy may omit long examples but must not omit or weaken a rule.
4. Preserve each file's encoding and line endings while editing.
5. Compare rule inventories across all representations, and validate HTML structure only when an HTML representation changed.
6. Report a redirect problem or publication delay only when one actually affects the result.
