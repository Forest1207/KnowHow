# Canvas six-round improvements

Each round uses source inspection only; no tests, browser, lint or typecheck.
Production builds are performed by the coordinating task. No publication or storage change.

## Round 1: Context menu navigation

Canvas context menus previously required arrow-by-arrow traversal. Printable-key
typeahead now matches normalized visible labels, cycles repeated characters and
keeps composition and modified shortcuts untouched. No action is activated by typing.

## Round 2: Oversized-node keyboard focus

The minimal-scroll rule alternated between leading and trailing edges when a
node exceeded the viewport. Keyboard reveal now anchors oversized nodes at their
leading edges, keeping the start of long Markdown visible without changing zoom
or saved node geometry. Smaller nodes retain minimal-scroll behavior.

## Round 3: Zoom-independent connection targeting

The transparent SVG hit stroke previously shrank with the scene transform, making
connections difficult to select in an overview. Its stroke now remains in screen
pixels, with a larger coarse-pointer hit width. Visible line geometry, labels,
routing and stored coordinates remain unchanged. Actual browser SVG hit testing
has not been exercised.

## Round 4: Palette state and meaningful saves

Normal-node palettes previously omitted the current-color indicator and wrote
the same value again, adding an unnecessary revision/history entry. Both node
palette entry points now mark the current live color; the compact palette starts
keyboard focus there. Reapplying that color is a no-op. Existing group-color
no-op behavior is preserved.

## Round 5: Reconnection recovery focus

Opening an uncertain or conflicted reconnection previously tried to focus a
disabled target selector. It now focuses the first available operation instead.
Save/readback completion restores focus only when it still belongs to that
editor; an asynchronous completion does not pull focus back from another task.
When a disabled control drops focus to the body, a still-open recovery editor
provides an actionable keyboard focus target. No save semantics are changed.

## Round 6: Stable label-draft recovery tray

The label tray used a signature but replaced all children whenever one draft
changed. It now keeps a stable summary and keyed rows, updating only changed
labels/statuses and removing obsolete rows. Existing focus and expanded state
survive unrelated draft updates; removing the focused final row returns focus
to the viewport. Newly created rows respect the global busy lock.
