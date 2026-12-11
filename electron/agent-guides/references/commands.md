# ArkeLab — commands

- One-off npm command: recipe.plan / recipe.run. A development server that stays open: service.list, service.plan / service.start, service.stop. Review the real command, its pre/post steps and the port; don't report success without verifying it in the output. Don't duplicate a server that is already running. Check whether the PORT environment variable is supported.
- The workflow.create/list/next tools are kept for the old one-off background command sequences. For those old records with human review on, the approval is in the pending jobs area of the terminal; never make up that approval yourself. Prefer the routine tools for flows reused daily.
