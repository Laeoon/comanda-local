---
name: anti-ai-slop-ui
description: "Trigger: CSS, UI, view, component, redesign, public menu, layout, polish. Block AI slop CSS, redundant badges, filler copy, and useless buttons."
license: Apache-2.0
metadata:
  author: "Laeoon"
  version: "1.0"
---

## Activation Contract

Load before creating, redesigning, styling, or polishing any file under `src/styles/`, `src/views/`, or `src/components/`.

## Hard Rules

- Inherit tokens from `src/styles/tokens-base.css` (Warm Dim Mode: `#1C1B1A`/`#252423`, `#2A2826`, cream `#EAE3D2`, secondary `#9C9488`, coral `#DF5757`, geometric sans-serif). Never invent parallel gold/brown palettes or swap to serif/Georgia unless the user explicitly asks.
- Ban filler copy and status chrome: no `Carta en vivo`, green live dots, `Actualizado al momento`, `X opciones` counters beside headings, or verbose example-stuffed placeholders (use concise labels like `Buscar en el menú...`).
- Ban useless or duplicate buttons: never add manual `Actualizar` buttons on live/reloadable screens, nor redundant action pills repeating what a tap/scroll already does.
- Ban boxy card soup: render lists and menus as compact editorial rows separated by hairlines (`rgba(235, 219, 178, 0.08)`) with `tabular-nums` alignment instead of empty bordered cards.
- Polish real edges: every horizontal scroll chip rail uses a right-edge gradient `mask-image` fade; dark surfaces never use stark `#FFFFFF` active pills (use `#DF5757` with `#FAF6EE` or a subtle elevated tint).
- Keep logos bare and headers compact on mobile (no decorative square boxes around SVG brand marks; never waste half a phone viewport).
- Display the real business name from `settings/business` (fallback `PLAY · CAFÉ`, never internal repo names like `Comanda Local`).

## Decision Gates

| UI Element | Required Pattern | Forbidden Pattern |
|---|---|---|
| List / menu item | Hairline-divided row, tight padding, right-aligned `tabular-nums` | Thick bordered card with dead space |
| Active chip / tab | Brand coral `#DF5757` (`#FAF6EE` text) or subtle elevated pill | Stark white `#FFFFFF` pill on dark ground |
| Horizontal scroll rail | Gradient fade `mask-image` + trailing scroll padding | Hard-clipped text/chip edge |
| Sticky bar | Translucent surface + `backdrop-filter: blur(18px) saturate(140%)` | Solid opaque slab hiding context |
| Placeholder / heading | Action-only concise Spanish (`Buscar en el menú...`) | Listed examples, eyebrows, `X opciones` |
| Footer / empty area | Minimal brand mark + name only | Status claims, checkmarks, reload buttons |

## Execution Steps

1. Read `src/styles/tokens-base.css` and `AGENTS.md` before writing CSS or JSX.
2. Audit every planned badge, counter, button, and sentence: delete anything that adds zero user action or duplicates visible data.
3. Align typography, spacing, radii, and elevation to Warm Dim Mode with `tabular-nums` for prices/totals.
4. Inspect the built markup/CSS (and live render when available) against every row in Decision Gates before committing.

## Output Contract

Return:
- UI/CSS files changed and slop patterns removed or avoided.
- Confirmation of Warm Dim Mode token reuse, zero filler badges/buttons, and `mask-image` fade on any horizontal scroll rail.

## References

- `src/styles/tokens-base.css` — canonical Warm Dim Mode & Light Mode palette, radii, and typography tokens.
- `AGENTS.md` — repo layout, microcopy rules, and skill registry.
- `skills/comanda-pos-invariants/SKILL.md` — POS functional invariants and forbidden technical terms.
