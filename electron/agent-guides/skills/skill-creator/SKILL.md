---
name: arkelab-skill-creator
description: Use when the user wants to create or edit a skill, or turn repeated expert work into a skill.
---
# Creating small, scoped skills

If the provider already has a suitable skill-creator, use it; don't load this guide as well.

- Define the expected output and the trigger condition. First check the project's related skill catalog; don't copy an existing capability.
- If a fixed command order and variable inputs are enough, choose a workflow/script. A skill should carry decisions that need judgment and expertise. Don't start automation outside the user's scope.
- In SKILL.md write a short YAML name/description and only instructions that change behavior. Don't copy the ArkeLab shared rules again.
- Keep long topic-specific examples under references; state when they should be read. Don't load all references at the start.
- Place the skill in the related project scope; don't add it globally unless the capability is needed everywhere. Keep existing provider settings and user files.
- Check the scope with one representative use and one example that should not trigger it. If there is a script, run and verify it; don't multiply paid model tries on your own.
