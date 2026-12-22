# Writing a pull request

Start with the outcome, who is affected and any action needed before merging.
Keep the overview and evidence visible. Put supporting detail in the expandable sections.

## Choose the level of detail

- For small changes, keep the TL;DR, overview, evidence and AI Revision. A concrete manual check can be sufficient.
- For standard changes, also explain why, summarize the changes and include steps to reproduce the behavior.
- For complex changes, fill in every section. Include risks and recovery for any breaking change, migration or operational risk, regardless of size.

Remove unused sections and empty rows. Link related issues or dependencies. Update evidence when the implementation changes.

## Overview values

| Field | Guidance |
| --- | --- |
| Type | Choose Feature, Fix, Refactor, Performance, Security, Documentation, Test or Maintenance. |
| Risk | Give the level and a concrete reason. Low means localized and easy to reverse. Medium affects a workflow or compatibility. High could interrupt service or require data recovery. Critical could cause irreversible loss or expose sensitive data. |
| Breaking changes | Use Yes, No or Unknown. Name affected consumers, including scripts and API clients. |
| Migration | Explain required steps and timing, or write None. |
| Verification | Use Passed, Failed, Partial or Not run. Flag outstanding checks and blockers. |
| AI assisted | Use Yes or No. |

## Evidence and review

Report observed results separately from expectations. Include reproducible commands, relevant environment details and any failed, skipped or untested cases. Label illustrative examples. Use screenshots or video when they clarify visible behavior. Remove credentials, private paths and personal data.

For technical changes, point reviewers to the relevant files and explain the decisions, constraints and behavior that must remain unchanged. Describe how to detect and recover from failures.

In AI Revision, distinguish implementation, testing and independent review. Identify the provider, model, configured reasoning effort, skills and agents when known. Record unknown values as **Not reported**. Use **None** for confirmed absence. An agent checking its own work does not count as independent review.
