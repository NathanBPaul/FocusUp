# FocusUp

FocusUp is a local-first Manifest V3 Chrome extension for intentional browsing.

## Website blocking (v0.2)
- Separate custom domain blocklists for Focus and Personal.
- Add a domain or HTTP(S) URL; URLs are normalized to their hostname. Remove entries individually.
- A listed domain includes its subdomains (example.com includes www.example.com). A listed subdomain does not block its parent.
- DNR redirects matching top-level HTTP(S) navigations to a local blocking screen. It counts down for ten seconds, then opens the browser start page.
- Switching modes replaces the active dynamic rules immediately. An empty list allows all websites.
- Both lists and the selected mode persist locally across browser restarts. Existing v0.1 mode selections are preserved.
- No external services, dependencies, browsing history collection, or automatic categories.

## Installation
1. Open chrome://extensions and enable Developer mode.
2. Choose Load unpacked and select this repository root.
3. If updating from v0.1, reload the extension and accept the new permissions if prompted.

Storage saves your settings. declarativeNetRequest and HTTP(S) host access allow the extension to redirect user-selected websites. Only the blocked HTML entry point is web accessible. Chrome internal pages and other non-HTTP(S) URLs are outside this feature.

## Verification
Run `npm test` (Node.js 22 or newer; no install needed) for domain normalization, matching, profile isolation, migration, rule updates, persistence, startup reconciliation, serialized switches, limits, and failure recovery.

Manual browser checks:
1. In Focus, add example.com. Visit https://example.com and https://www.example.com; both should show the FocusUp countdown, then open the browser start page.
2. Switch to Personal with an empty list and revisit example.com; it should load.
3. Add a different domain in Personal and verify each mode enforces only its own list.
4. Remove a domain, then revisit it; it should load.
5. Try a duplicate, invalid domain, and a full URL. Check the feedback and normalized list.
6. Close and reopen the popup, reload the extension, then restart Chrome; the mode and lists should remain.
7. Check that unrelated domains remain accessible and the extension has no service-worker errors.

Rules affect subsequent top-level navigations, including reloads. Already loaded pages are not forcibly closed. Embedded resources are not filtered. A blocked page records the mode/domain responsible at navigation time; after changing settings, visit the website again. Each mode supports up to 500 domains.

Future work: rebuild presets, then consider focus sessions, commitments, and private analytics.

## YouTube controls
Open **Manage YouTube** from the popup. Select which mode to edit, configure it, and save. Editing does not activate a mode; switching modes in the popup applies its saved controls to open YouTube tabs.

- Shorts: allow, allow one Short, or block all. Both guarded modes hide the Shorts sidebar entry. Single-Short mode intercepts downward scrolling, ArrowDown/PageDown/End and upward swipes, shows a 10-second countdown that survives reload, then returns to Home. Block all also hides Shorts shelves and shows the countdown on direct Shorts visits.
- Hide the full Home feed and topic suggestions, the entire sidebar, related and end-screen suggestions, and comments. Hiding related videos also turns off YouTube autoplay for suggested next videos on regular watch pages, then restores the previous autoplay state when disabled.
- Search stays available. Allow or restrict subscriptions and video pages.
- Save channel allowlists and blocklists as @handles or /channel/UC… URLs, one per line. Blocklist wins. Strict access permits videos only after an allowed creator is identified; unknown creators are blocked. Recognized channel cards are hidden according to these rules, too.
- Whole-domain blocks always apply before the YouTube content adapter. Both modes start with permissive YouTube defaults, preserving earlier settings.

Blocked video and subscription pages show the same countdown before returning to YouTube Home. The large number, faint background number, and footer number update together. There is no button to skip or change settings on the blocking screen.

Channel aliases are not resolved through an external API: save both the handle and channel ID when needed. Creator matching uses rendered links, so identification depends on YouTube's markup. Desktop YouTube is the primary tested layout; mobile layouts and embeds may lack creator metadata and remain blocked in strict mode. Content controls act after the document starts loading, pause blocked playback, and update on navigation; they are not a network-level guarantee that video data never loads. YouTube UI changes may require adapter updates.

Browser verification: with Node.js 22+ and Edge installed, run `node tests/browser-smoke.mjs`. Set `FOCUSUP_BROWSER` to another Chromium executable if needed. The test uses a temporary isolated browser profile, real DNR redirects, controlled YouTube document responses with the actual extension content scripts, and settings form interactions. Add `--live` to verify live desktop Home and watch pages, channel rules, comments, autoplay, and persistence after reload. Live checks require network access and can be affected by consent or anti-bot pages. No packages need installing.

After updating the extension, reload it in chrome://extensions and refresh existing YouTube tabs once to inject the new adapter. Subsequent setting and mode changes apply automatically.

## Instagram controls (v0.4)
Open **Manage Instagram** from the popup, choose Focus Mode or Personal Mode, and save. Both modes start with unrestricted Instagram access; existing website and YouTube settings are preserved.

- Allow all Reels, block all Reels, or allow 1–10 distinct Reels during a visit. Choose 1 to stop after the first Reel. Returning to a previously allowed Reel doesn't use another allowance.
- A limit of 1 uses ShortBlock’s wheel, keyboard and swipe guard with a 10-second countdown. Reels-tab advances return Home and retain the first Reel for this tab; individual and DM Reel viewers pause during the countdown, then return to Home or the message thread. Limits of 2–10 use the distinct-Reel counter and reset when leaving Reels or changing settings.
- Block Explore independently. Hide the homepage's main feed, including posts and stories, while leaving navigation outside the main feed available.
- Messaging routes remain accessible when feed, Explore, or Reel settings are active. A Reel opened on a separate Reel page follows Reel restrictions. Media played inside a message may remain accessible. Whole-website blocking still blocks Instagram, including messages.

The desktop Instagram adapter supports Reels, Explore, and homepage feed controls. The single-Reel guard discovers the first visible Reel on the Reels tab and detects shared Reel viewers using their matching permalink. Limits above one require an identifiable Reel URL. Instagram layout changes may require adapter updates.

No additional permissions, backend, accounts, or dependencies are added. The adapter batches DOM changes and disconnects its observer when all controls are off. Content restrictions apply after document loading starts and pause blocked playback; they do not prevent all media data from downloading.

Verification: `npm test` includes Instagram policy, Reel allowance, migration and mode-isolation checks. `node tests/browser-smoke.mjs` also tests the actual Instagram adapter against controlled document responses: Reels, Explore, feed restoration, messaging routes, settings form validation, reload persistence, and DNR precedence. Live feeds, Reel scrolling, and DMs need a separate manual check; fixture tests don't prove support for every current Instagram layout.

To try it, reload FocusUp in chrome://extensions and refresh open Instagram tabs. In Focus Mode, save a Reel limit of 1, enable Explore blocking and feed hiding, then check those pages and messaging. Switch to Personal Mode with default settings and confirm access returns. Close/reopen settings and restart Chrome to confirm persistence.

## Sage & Paper settings
The YouTube and Instagram pages use warm ivory surfaces, sage controls, local serif headings, and numbered sections. Short-video controls and mode selection use keyboard-accessible radio groups. YouTube video access and channel rules expand when needed; Instagram shows its Reel stepper only when a limit is selected. Choosing a mode edits its saved configuration; the active browsing mode is shown separately. Save changes applies the edits, and Restore saved reloads the currently selected mode.

## Sage & Paper popup
The compact popup shares the settings pages’ ivory and sage palette and serif headings. Modes apply immediately, each mode shows its own blocked-site count, and long website lists scroll inside the card. YouTube and Instagram links open the full settings pages. The refresh icon reloads saved settings; no Save button is needed.

## Settings navigation
Manage YouTube and Manage Instagram link to each other in the same tab. Both are also accessible from the popup.

Presets and website exceptions have been removed. Old saved website exceptions are ignored, so they no longer bypass website blocks or YouTube and Instagram controls.

`npm test` covers policy rules, separate modes, older saved data, and failure recovery. `node tests/browser-smoke.mjs --settings-only` checks settings navigation and the removal of old website bypasses using an isolated browser profile and controlled page responses.

## Code formatting
The project uses two-space indentation, consistent block braces and the settings in `.prettierrc.json`. To format source files without adding a project dependency, run:

```powershell
npm exec --yes --package=prettier@3.6.2 -- prettier --write src popup settings blocked tests manifest.json package.json .prettierrc.json
```

Formatting tools are development utilities; the extension itself still has no external runtime dependencies.

Scroll guards were ported from NathanBPaul/ShortBlock main (6719cc9d71c320be8b8573d419c170c74c9d8b8c), adapting storage to FocusUp’s local profile settings and keeping FocusUp wording. `tests/scroll-guard.test.js` verifies input interception, cooldown persistence, direct-route blocking, allowed mode, and DM scrolling. Live authenticated YouTube and Instagram layouts still need manual verification.

`node tests/shorts-sidebar-browser.mjs` checks whole-row hiding and restoration in expanded and compact YouTube sidebars using a Chromium browser (set `FOCUSUP_BROWSER` when Edge is unavailable).

## Countdown tab return

While a blocking screen's ten-second countdown is running, opening or selecting another tab returns to the blocking tab. Switching to another normal browser window also brings the blocking window forward. New-tab creation, activation, late URL updates, moving tabs between windows, and background-worker wake all recheck the current tab state. Hidden blocking screens immediately resync their countdown instead of relying only on background timers. Temporary tab-strip or window-focus failures are retried.

The original countdown deadline is preserved. Tab switching becomes available again when the countdown finishes, the screen is removed, or its tab is closed. Normal and incognito windows remain separate; switching to another app does not force the browser forward. If several countdowns are active, the earliest deadline takes priority. This does not prevent closing the blocked tab, leaving the site in that tab, or disabling the extension.

Verification: `npm test` includes new-tab and window switching, registration timing, retries, expiry, worker wake, moved and closed tabs, simultaneous countdowns, website blocking screens, and hidden-page synchronization. For a live browser check, reload FocusUp and refresh existing YouTube/Instagram tabs, trigger a blocking screen, then repeatedly open a new tab with both the + button and Ctrl+T and switch to another browser window. Confirm the blocking screen returns during the countdown and that tabs work normally once it reaches zero. `node tests/live-block-screen.mjs --tab-return` remains available for live Shorts and website-block checks.
