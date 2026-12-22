# 11. Visual design: blend with Boosty

* **Status:** Accepted
* **Date:** 2026-12-22
* **Authors:** @HardDie

---

## Context

1. Users said the extension "looks like a beta test".
   1. Plain system buttons, blue focus rings, a bare black loading box.
   2. The popup was unstyled text and default buttons.
2. Our player sits inside a Boosty post; it should feel native there.
3. It must never pass for Boosty's official player.
4. Boosty's look, read from computed styles on 2026-12-22 (test post):
   1. Font: `Inter, Arial, sans-serif` on every element.
   2. Accent: `#f15f2c`; hover `#db440f`; dark-theme links `#ef7729`.
   3. Text `#242b2c`; secondary `#8c8c8c`; borders `#eaeaea`.
   4. Light: app `#f6f6f6`, cards `#fff`.
   5. Dark: app `#191919`, cards `#262626`, borders `#3c3c3c`, text `#eee`.
   6. Radius: 8 px buttons, 16 px cards, 4 px small parts.
   7. Buttons: 14 px, weight 600, orange fill or white with a 1 px border.
   8. Theme signal: `<body>` class `light-theme`, `dark-theme` or `light-x-theme`.
   9. The site ignores `prefers-color-scheme`; the class is a user setting.
   10. Colors live in `--var-color-*` custom properties on `:root`.
5. Boosty's logo is an orange lightning bolt shaped like a "b".
6. Shadow DOM keeps page CSS out, but inherited custom properties and fonts still reach it.

## Considered options

1. **Own tokens modelled on Boosty, theme from the body class**
   1. Won.
   2. Looks native; never breaks when Boosty renames its variables.
2. **Read Boosty's `--var-color-*` variables directly**
   1. Lost.
   2. Private names; one rename on their side breaks our colors.
3. **Our own distinct brand colors**
   1. Lost.
   2. The user chose "blend with Boosty".
4. **A CSS framework or a web font**
   1. Lost.
   2. No runtime dependencies; no font requests.

## Decision

Use option 1.

1. Tokens: `extension/src/shared/theme.ts`, CSS custom properties `--bb-*`.
   1. Colors: accent, accent-hover, accent-strong, accent-text, text, muted.
   2. Surfaces: bg, surface, surface-raised, surface-hover, chip, border.
   3. States: danger, warning, success, each with a `-soft` background.
   4. Radius: sm 4 px, md 8 px, lg 16 px, pill.
   5. Spacing: 4, 8, 12, 16, 24 px.
   6. Font: `Inter, system-ui, …, Arial, sans-serif`; mono stack for logs.
   7. Shadow, focus ring (2 px accent), `--bb-duration` 150 ms.
2. Light and dark sets.
   1. `themeCss(":host")`: light on `:host`, dark on `:host([data-bb-theme="dark"])`.
   2. `themeCss(":root")`: the popup; dark under `prefers-color-scheme: dark`.
   3. `videoTokensCss(selector)`: always dark, for everything over the video.
3. Theme detection (`pageTheme`, `bindTheme`).
   1. `dark-theme` on `<body>`: dark; `light-theme` or `light-x-theme`: light.
   2. No class: `prefers-color-scheme`.
   3. A MutationObserver on the body class and a `matchMedia` listener keep it live.
   4. The player host binds in `mountReplacement`; `restore()` unbinds.
   5. The "Use Boosty Boost player" host binds itself.
4. Fonts: Inter comes from the page's own `@font-face`; we never fetch fonts.
   1. The popup has no Inter unless installed; it falls back to `system-ui`.
5. Accent use.
   1. `#f15f2c` for marks: seek, volume and speed bars, switch, focus ring, spinner.
   2. Text on orange uses `accent-strong` `#c8430f`; Boosty's orange is 3.3:1 with white.
   3. Shaka bar colors come from `UI_CONFIG` (`seekBarColors`, `volumeBarColors`).
6. Styled parts.
   1. Shaka: font, menu radius and shadow, hover fills, chosen item, tooltips.
   2. Cover: preview, bottom title, round play button that turns orange.
   3. Loading box: dark, spinner and shimmer; no preview yet (the post is still loading).
   4. Error overlay: blurred backdrop, mono details card, orange Retry.
   5. Toasts and diagnostics: dark cards with a left accent or danger stripe.
   6. Stats: health pill with icon, text and a tinted background.
   7. Bar buttons ("Server", "Use Boosty player"): small, quiet, outlined.
   8. Popup: header with our icon, cards, switch, version badge, status dot.
   9. Update card: scrollable changelog (160 px), primary "Update" button.
   10. Helper update: progress bar; indeterminate until the size is known.
   11. Guided steps: numbered list on a soft accent card.
   12. Result boxes: success (green) and error (red, `role="alert"`).
7. Motion: transitions and animations use `--bb-duration`.
   1. `prefers-reduced-motion: reduce` sets it to 0 and stops spinners.
8. Branding: we keep our own.
   1. Name "Boosty Boost" in the popup header and manifest.
   2. Icon: dark rounded square, white play triangle, three orange speed lines.
   3. No lightning bolt, no "b" shape, no Boosty logo, wordmark or assets.
   4. Source `extension/src/assets/icon.svg`; PNGs in `extension/public/icon/`.
   5. `mise run ext:icons` renders 16, 32, 48 and 128 px with Playwright.
   6. Manifest `icons` and `action.default_icon` point to them.
9. Not taken from Boosty.
   1. Muted grey `#8c8c8c`: 3.4:1 on white; we use `#6b6b6b` (light), `#9a9a9a` (dark).
   2. Upper-case button labels.
10. Contrast (WCAG 2.x), checked numerically; translucent fills blended first.
    1. Text needs 4.5:1; UI marks need 3:1.

| Theme | Pair | Foreground | Background | Ratio |
|-------|------|------------|------------|-------|
| Light | text on surface | `#242b2c` | `#ffffff` | 14.41 |
| Light | text on bg | `#242b2c` | `#f6f6f6` | 13.34 |
| Light | muted on surface | `#6b6b6b` | `#ffffff` | 5.33 |
| Light | muted on bg | `#6b6b6b` | `#f6f6f6` | 4.93 |
| Light | accent-text on surface | `#c8430f` | `#ffffff` | 4.92 |
| Light | on-accent on accent-strong | `#ffffff` | `#c8430f` | 4.92 |
| Light | on-accent on accent-strong-hover | `#ffffff` | `#b23a0b` | 5.99 |
| Light | danger on danger-soft | `#bd2e3e` | `#f8eaec` | 4.96 |
| Light | success on success-soft | `#1a7530` | `#e8f1ea` | 5.01 |
| Light | warning on warning-soft | `#9a5b00` | `#fdf3dd` | 4.92 |
| Light | accent (switch, bar) on surface | `#f15f2c` | `#ffffff` | 3.27 |
| Dark | text on surface | `#eeeeee` | `#262626` | 13.04 |
| Dark | text on bg | `#eeeeee` | `#191919` | 15.15 |
| Dark | muted on surface | `#9a9a9a` | `#262626` | 5.38 |
| Dark | accent-text on surface | `#ef7729` | `#262626` | 5.29 |
| Dark | on-accent on accent-strong | `#ffffff` | `#c8430f` | 4.92 |
| Dark | danger on danger-soft | `#ff7a6e` | `#443230` | 4.73 |
| Dark | success on success-soft | `#5fd07a` | `#2e3e32` | 5.83 |
| Dark | warning on warning-soft | `#f0b429` | `#423a26` | 6.04 |
| Dark | accent (switch, bar) on surface | `#f15f2c` | `#262626` | 4.62 |
| Video | text on panel | `#ffffff` | `#1a1a1a` | 17.40 |
| Video | muted on panel | `#b3b3b3` | `#1a1a1a` | 8.30 |
| Video | danger on panel | `#ff7a6e` | `#1a1a1a` | 6.85 |
| Video | warning on panel | `#ffcc4d` | `#1a1a1a` | 11.60 |
| Video | text on Retry | `#ffffff` | `#c8430f` | 4.92 |
| Video | accent seek bar on black | `#f15f2c` | `#000000` | 6.41 |

11. Screenshots: `docs/images/`.
    1. `player-light.png`, `player-error-dark.png`.
    2. `popup-update-light.png`, `popup-progress-dark.png`.

## Consequences

### Positive

1. The player and popup look native on boosty.to in both themes.
2. One token file; new parts get the look for free.
3. All main text pairs pass WCAG AA.

### Negative and risks

1. Boosty may rename its theme classes; we then fall back to the system theme.
2. Shaka class names may change; the overrides then fade to Shaka's defaults.
3. Primary buttons are darker than Boosty's orange, for contrast.

### Neutral

1. Over the video the UI is always dark, like any video player.
2. ADR 010 keeps the Shaka UI; this ADR only themes it.
