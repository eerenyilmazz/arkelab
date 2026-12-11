---
name: ArkeLab
description: The workspace for production
colors:
  ground: "#191918"
  panel: "#20201e"
  border: "#343431"
  ink: "#e9e7e1"
  muted: "#a4a49b"
  copper: "#d6a584"
  positive: "#b6c7aa"
typography:
  title:
    fontFamily: "Manrope Variable, sans-serif"
    fontSize: "26px"
    fontWeight: 550
    letterSpacing: "-0.035em"
  body:
    fontFamily: "Manrope Variable, sans-serif"
    fontSize: "13px"
    fontWeight: 400
rounded:
  control: "6px"
  panel: "9px"
spacing:
  small: "8px"
  medium: "16px"
  canvas: "32px"
components:
  button-primary:
    backgroundColor: "#e4e1d7"
    textColor: "#20201c"
    rounded: "{rounded.control}"
    padding: "9px 13px"
---

# ArkeLab design system

## Overview

**Creative North Star: From layers to structure.** ArkeLab's layer mark tells how accumulated knowledge turns into a buildable structure. The identity is a calm workbench: charcoal surfaces, light stone text, measured copper marks. In daily use work and status come before decoration.

## Colors

Charcoal `ground` is the main background. The panel tone and hairline borders separate regions. Copper is used for the layer mark and the signature geometry. Pale green marks a real local/live state and always has a text equivalent. Active navigation is neutral. There are no fake charts or usage ratios.

## Typography

Manrope Variable is loaded from local WOFF2 files and covers Latin Extended glyphs. Main title 26/550; section title 16/600; body 13; helper text mostly 11px. Monospace is only for the terminal, paths and diffs. Tabular numerals align numeric fields.

## Layout

A 238px left organization column, a flexible center and a 252px context inspector. Main content uses 32px horizontal padding. The inspector closes below 1100px. Below 700px the left navigation collapses to an icon rail and content becomes a single column. Kanban becomes two columns at medium width and one when narrow. The minimum desktop window is 940×640; a 390px browser view is an extra resilience check.

## Elevation & Depth

Surfaces are separated by tone and a single line. Resting panels have no shadow. The command palette is a separate layer, so it carries a soft offset shadow.

## Shapes

Controls use 6px corners, the workbench 9px. The mark is three stacked, aligned diamond layers; it is not a stock app icon. On the workbench this geometry repeats as four layers.

## Components

The primary button has a light stone surface and dark text. Secondary buttons use a neutral outline. Focus is a 2px copper outline with a 3px offset. Forms have visible labels and errors have a related description. The command palette opens with Ctrl/Cmd+K and closes with Esc.

**Layer alignment:** mark layers align 7px apart at 90ms intervals; the workbench settles 12px at 70ms intervals. There is no continuous spinning/glowing. `prefers-reduced-motion` turns off all motion. Terminal cursor blink is handled separately as the terminal's own preference.

## Do's and Don'ts

- Count from real records; show a missing measurement with a dash and an explanation.
- Use copper sparingly for the mark and focus.
- Don't present a panel as evidence of state; don't turn terminal output into a guarantee of critical success.
- Leave CLI approval in its own terminal.
- Don't add cloud fonts or decorative stock graphics.

This version uses a dark theme, chosen for long terminal sessions and low-light work on the same surface.

## Surfaces

The organization tree keeps the automatic ArkeLab project visible above navigation. Profile selection shows real data separation. Two terminal surfaces pick independent sessions; task controls keep agent finished, tests, human review and merge states apart. Package apply and catalog updates show a plan first. Copper emphasis is reserved for action and selection; local Manrope, the layer geometry and reduced-motion support are kept.

## Nexus — dense workspace

Full-screen Nexus uses 16px edge spacing and 16px panel gaps. The horizontal default gives about 55% of the usable width to real terminals and project cards and 45% to the browser/kanban. The starting scale is 100%. In vertical layout content flows in a single column; cards are not shrunk until unreadable. Hidden panels take no space when visible panels are rearranged.

The layer mark and the copper Nexus wordmark carry the identity. Panel controls are always in the same order: shrink, enlarge, focus, hide. Visibility controls in the Panels menu are separate from real running processes. A focused panel's border turns copper. The only entrance motion is a short opening of the panel list; the reduced-motion preference is respected.

The browser is a separate native WebContentsView. The favorites and address field above it are app UI. Native content may be hidden while dragging, when a panel list/favorite form/error overlaps it, or at view boundaries. Close and reopen behavior is visible in the panel list.

## Reusable workflows

Workflows are a separate area in the normal menu and a "Turn the job into a workflow" shortcut in the terminal. The create/fix conversation is written to the existing agent terminal; Enter is not sent automatically. The run surface is not a code editor: the flow name, purpose, numbered steps, required variables and run results are visible. Running directly is the default; a detailed plan review is optional. New steps stop on error, and a failed record offers "Fix the error with an agent".

The library is a 270px left column with a flexible detail column on the right; it becomes a single column below 1000px. Version and history choices live inside the main detail. A saved version is never changed; going back to a previous version creates a new record. In run states pale green means real success, copper running, warm red an error. Results come only from verified process exits; success described by an agent is not a run result.

## Nexus reference layout

On a wide horizontal screen the browser sits in the middle with a near-video aspect; Kanban is directly below it, project and terminal groups are on both sides. Without a second terminal the right wing joins the middle area. Narrow horizontal and vertical layouts keep their existing adaptation. The reference layout button only resets positions/sizes; it does not open panels the user hid. A saved layout is never changed on its own.

The native browser is not hidden at the start of every drag. Position/size changes are applied on the same WebContentsView; repeated native bounds/visibility calls are deduplicated. When another panel overlaps the browser during a drag, hiding is held once and re-evaluated at the end of the gesture, so top controls never stay behind the native view.

## Nexus free workspace

Projects and real consoles sit in groups with a light dashed frame. Small headings and a charcoal/green background with 24px dot spacing show the free area; copper is used for selection and the camera line. Note cards use a warm stone tone. A 44px left tool rail and a camera map at the bottom right are helper surfaces. The live count is only process state; there are no fake agent activity badges. The existing layout is kept; an explicit preset choice rearranges groups and keeps notes.

A single-line 29px top bar, 30px icon controls, rails floating on both sides, a dark background with a fine 20px dot grid and a 560px command area at the bottom. Console groups are laid out in three columns in world coordinates with thin blue/green frames. A small zoom control sits at the bottom right. The horizontal camera targets a balanced density; the vertical view scrolls instead of shrinking text too far. A panel is focused with a double-click. Empty slots are explicitly empty; live state or agent content is never imitated.

Drawing, calendar, document/Markdown/diagram/code studios, team and handoff drafts, memory, a real console map, deterministic workflow repeats and a user-approved board plan are available in Nexus.
