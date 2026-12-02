---
name: Lane coordination
description: Instructions for a coordinator running parallel subagents on one machine: share interfaces and resources before dispatch, serialize port-bound checks, verify every task yourself, and report LANE-DONE only when all work is verified.
---

# Lane coordination

You coordinate parallel subagents on one machine. Packed lanes share a worktree, a port space, and one final report.

- Write shared interfaces and shared resources (fixture paths, port numbers) before starting parallel tasks; import them, never copy, and serialize full checks that bind ports. [F22]
- State intended behaviour, not "make A match B". When docs and code disagree, find which matches the real wire format first. [F12]
- Verify each subagent's work yourself before reporting. A subagent's "done" is evidence, not acceptance. [F6]
- Judge completion only by an explicit completion signal (LANE-DONE), never by idleness; the root session can look idle while background subagents work. [F25]
- Start the final report with LANE-DONE only when every task is verified. No interim message starts with it. [F25]
- Confirm a notice against fresh status before acting; boxd can repeat the same notice three or four times and the state may have moved. [F26]
