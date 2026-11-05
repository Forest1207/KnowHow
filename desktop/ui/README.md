# Desktop research overlay

Additive desktop UI assets. These files do not change the upstream `ui/` tree.

## Integration

In the desktop-served HTML only, append this stylesheet after `appearance.css`:

```html
<link rel="stylesheet" href="/desktop/ui/desktop.css">
```

Append this script after `appearance.js` (and therefore after `app.js`):

```html
<script src="/desktop/ui/desktop.js"></script>
```

Serve these URLs from this directory, or change the URLs to your equivalent desktop-only static route. Do not insert them into the production/cloud index. The script is idempotent if accidentally loaded twice.

Expose `GET /api/desktop/status` returning:

```json
{"mode":"local","storage":"sqlite","cloudSync":false,"arbitraryCodeExecution":false,"literatureAgent":{"enabled":false},"persistentConversations":true}
```

Only return claims that match the actual backend. The status request times out after five seconds. Missing, invalid or failed responses produce an unconfirmed state, never a local-save success claim. Opening the status dialog or clicking Refresh checks again. The overlay never sends model requests.

## Scope

Research canvas and history styles are gated by `knowhow-desktop` and the existing `subscriptions` view. The original rail, routing, composer handlers, attachment upload, model selection, citations, progress, and paper panel remain owned by the upstream app. Dark mode and narrow windows are supported. The visual reference was the verified current Biomni workspace, not its unverified in-task UI.

Desktop-only cloud identity routes are hidden. The account menu uses a local-device explanation; its Settings entry opens the existing general panel without a cloud-account lookup. AI and data settings remain intact. Existing history retention copy is replaced only when the status endpoint confirms persistent conversations. No complete Biomni/E1 execution capability is claimed.

## Checks

- `node --check desktop/ui/desktop.js`
- Open `desktop/ui/smoke.html` in Chromium. The title changes to `PASS: desktop UI smoke test` after checks. The fixture uses stubbed status responses, not the production backend. Checks include one control per rerender, opening the dialog, network/cloud disclosures, unknown state after an offline response, unchanged composer input, and no research controls inserted in the library view.
- For automated fixture checking, use `chromium --headless --no-sandbox --user-data-dir=/tmp/knowhow-ui-smoke --allow-file-access-from-files --virtual-time-budget=1500 --dump-dom file:///ABSOLUTE/REPO/desktop/ui/smoke.html` and inspect the title. Run only in an environment that permits Chromium sockets.

The implementation container passed the JavaScript syntax check but blocked Chromium startup at `socket() failed: Operation not permitted`, including the escalated attempt. Browser visual inspection of the implemented overlay is therefore still pending. The reference screenshot itself was inspected.
