# FinDeck Repository Agent Guidelines

Every AI agent modifying UI, CSS, views, copy, or layout in this repository MUST follow these non-negotiable standards so mobile layout regressions never reach the user.

## 1. Mobile-First Layout Invariants (360px Baseline)

Treat **360×780** (narrow Android / HarmonyOS / WeChat in-app browser) and **390×844** as first-class targets alongside Desktop:

1. **Zero Horizontal Overflow**: `document.documentElement.scrollWidth <= window.innerWidth` on every view, modal, drawer, and language mode (`zh`, `bi`, `en`).
2. **Zero Truncated Input Placeholders**: Every visible `<input placeholder="...">` must fit inside its 360px available width without cutting off words or trailing parentheses.
3. **Zero Desktop Keyboard Clutter on Mobile**: Hide `.search-kbd`, `.hub-dir-kbd`, and `.desktop-only-hint` on mobile; never leave `(快捷键 /)` or `(Esc)` or `Space/Enter` visible on touch viewports.
4. **Zero Banner / Control Tight Collisions**: Every `.info-banner` / `.error-banner` must maintain `>= 6px` vertical separation from adjacent siblings and support dismissal when transient.
5. **Zero Orphan Button Wraps**: Toolbars and action bars (`.materials-action-bar`, `.materials-dir-controls`, `.kp-actions`, etc.) must use semantic grid/two-row alignment on `< 640px` so a single short button never dangles alone on a trailing line.
6. **Clean Filter Dimensions & Compact Height**: Never mix independent filter dimensions (e.g. document type + file format) inside one flat horizontal scroll strip; never leave an `.active` pill half-clipped at the edge; mobile module filter strips must stay single-row scrollable (height `<= 92px`), never a 200px+ multi-row wall hiding the primary card.
7. **Zero Vertical Squishing & Bounded Table Headers**: Status pills (`.status-pill`), mode badges, breadcrumb buttons (`.breadcrumb-link`, `.breadcrumb-btn`), and table headers (`.broadsheet-table th`) must never wrap into vertical single-character columns nor stretch a single header wider than the mobile viewport (`min-width: 4.5em; max-width: 14em`).
8. **Zero Flex-Column Empty Voids**: Whenever a horizontal flex container switches to `flex-direction: column` on mobile, reset any pixel `flex-basis` on children to `flex: 0 0 auto` so it never inflates into a blank vertical void.
9. **Zero Internal Button Clipping & Accessible Touch Targets**: Every visible button, pill, and close icon on `< 960px` viewports must have `scrollWidth <= clientWidth` (zero internal text clipping) and touch target dimensions `>= 28×28px`, plus WCAG-compliant badge contrast in both Light and Dark themes (use semantic `--badge-on-*` tokens, never hardcode `#ffffff`).

## 2. Mandatory Pre-Delivery Verification Gate

After ANY change to `src/ui/**`, `src/styles/**`, or user-facing strings, run all gates from `findeck/` before reporting completion (the 13-invariant `verify:mobile` gate also runs automatically in GitHub Actions CI & Pages deployment):

```bash
npm run typecheck
npm test
npm run build
npm run check:compliance
npm run verify:mobile
npm run verify:browser
```

**Visual Sign-Off Rule**: After `npm run verify:mobile` prints the generated 360×780 / 390×844 screenshot paths, visually inspect the affected screens before delivering to the user. Never ship mobile UI changes based on CSS intuition or `scrollWidth <= innerWidth` alone.
