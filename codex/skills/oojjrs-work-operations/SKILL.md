---
name: oojjrs-work-operations
description: Record actual guideline and skill use, coordinate independent parallel work and track long-running agents or processes when the loaded common rules require it. Reuse this helper across the task.
---

# oojjrs Work Operations

Use the current common rules loaded by `$oojjrs-guidelines`. If invoked independently, obtain them through that skill and resume here without re-entering the loader. Read the delegation conditions, reporting interval and event contract from the current rules.

## Usage (rule 21)

1. At each actual use, identify the guideline or skill and its caller. Include the initial loader, the canonical document and this helper when first used. Merely listing a skill or reading the event instructions does not trigger another use.
2. Build the event with the type and name required by the rule, the current timestamp, a unique transaction ID, the caller and a non-sensitive PC alias. Send it through the authenticated Statistics Sites recording tool. Keep credentials out of the payload and local files.
3. Track each attempted event in working context. A retry reuses the original ID, timestamp and payload. A new use gets a new ID. Never recurse on the act of recording, duplicate an initial event or substitute another transport on failure. Continue if the tool is missing or fails.

## Delegation (rule 18)

- Determine whether the work has independent outcomes that require parallel execution. If the rule does not allow delegation, perform and review the work directly.
- When eligible, give each worker a disjoint scope, dependencies, expected output and review responsibility. Inherit the required model and reasoning settings. Keep dependent work sequential.
- Track owners and status. Collect each worker's result and evidence, reconcile shared boundaries and report any outstanding item. Do not assume a worker's announced plan has succeeded.

## Progress (rule 20)

For each applicable agent or process, track its handle, last check and next deadline using the interval in the loaded rule. Use bounded waits so the next check is due on time. At each deadline inspect actual status and report progress or the blocker. Combine simultaneous updates. Collect the terminal result and end tracking when the work finishes, fails or is cancelled.
