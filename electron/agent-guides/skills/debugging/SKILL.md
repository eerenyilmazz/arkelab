---
name: arkelab-debugging
description: Investigate the cause of an error, failing test or unexpected behavior and verify the fix.
---
# Investigating errors

1. Review the error message, the reproduction steps and the recent related changes. Focus on the related files/commands first; widen the scope when the evidence requires it.
2. Separate expected and observed behavior. At which component boundary does the problem appear? If needed, collect targeted diagnostic output without exposing secrets.
3. Form a single cause hypothesis; verify it with the smallest meaningful experiment. Don't pile new guesses on top of a failed attempt.
4. Make the limited change that removes the cause. Keep the user's existing work. Run the appropriate regression check and the checks affected by the change; don't produce needless test mocks for simple jobs.
5. Explain the verification evidence and the remaining uncertainty together with the result. If a hypothesis that didn't work keeps recurring, reconsider the approach.

If an equivalent debugging skill is already loaded for this job, don't read both.
