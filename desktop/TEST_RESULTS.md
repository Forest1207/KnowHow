# Initial rebuilt desktop preview verification, 2026-11-06

## Subsequent Windows CI work

This report preserves the initial Linux-only reconstruction checks below. The user subsequently authorized publishing to the separate `desktop/windows-build-20261106` branch and running Windows Actions; main and the original desktop branch remain unchanged.

Windows run [42150652495](https://github.com/Forest1207/KnowHow/actions/runs/42150652495) passed the application bundle build, actual embedded CPython preparation, native imports and stdio bridge startup. Its test stage passed 124 tests with two Unix-only skips, but failed five vault fixtures that forced Linux permission semantics on Windows; the fixture correction is being validated in the next run. These results do not establish clean-machine installation, GUI behavior or live model quality. Use the exact commit's [Actions run](https://github.com/Forest1207/KnowHow/actions) for later build results.

Windows run [42151466893](https://github.com/Forest1207/KnowHow/actions/runs/42151466893) subsequently passed the corrected test stage and the live public HTTPS/arXiv PDF diagnostic. Its Electron smoke remained blocked. Source inspection established two startup defects: top-level ESM waiting for Electron readiness creates a circular wait, and smoke setup selected a userData directory before creating it. The next revision fixes production startup and the smoke harness, adds readiness/import/timeout regressions and bounded stage diagnostics, and retains actual OS encryption, private API and real PDF-worker checks. The precise blocking stage in that uninstrumented run cannot be distinguished from its incomplete logs.

## Source provenance

This is a reconstruction, **not recovery of the lost local commit**. The former workspace and its newer unpushed source were unavailable after the execution environment changed. The baseline was reconstructed from the remote `desktop/local-first-preview` commit `7a279d0e6e143dbcd5ef52ea780969aa39fbdcc6`; all 391 source blob hashes were verified against that Git tree. The local Git baseline is a synthetic reconstruction with the verified contents, not a recovered remote ancestry; future synchronization should apply the supplied patch to the verified remote base, never force-push this synthetic history. New browser, fulltext, DNS and packaging changes are local to `desktop/`. Shared cloud source and existing data were not edited, and the initial reconstruction was not pushed or deployed at that stage. Subsequent authorized branch publication is recorded above; no cloud deployment occurred.

Previous test counts from the missing workspace do not validate this reconstruction. The results below are fresh checks of these files.

## Passed in Linux

- Node 24.22.1 desktop backend/UI bundle build, desktop ESLint, and `git diff --check`.
- Aggregate automated suite: **124 passed, zero failures, zero skips**. It includes an actual isolated Python 3.12 runtime, not skipped native-engine tests.
- Native LangGraph + Stanford Biomni ToolRetriever + PaperQA research through the real stdio bridge, with controlled HTTP/model fixtures. Original evidence, cited answer, exact model routing, usage, cancellation, forbidden socket escape and malformed child messages are covered. These are not live API or answer-quality acceptance tests.
- Real loopback API identity, launch credentials, Host/Origin/CSRF, account isolation, SQLite revisions, transaction rollback, restart durability, encrypted provider configuration, chat replay and key-recovery failure paths. Test-only credentials and mocked OS encryption were used, never user keys.
- System-DNS provider checks, IPv4-only/IPv6-only hosts, private/mixed/malformed/empty DNS results, sanitized DNS failure, no Cloudflare/Google DoH calls, and a preflight-to-connect DNS rebinding rejection before credentials can be transmitted. Built connection-test and chat handlers were exercised with simulated HTTPS.
- Reconstructed WebContentsView controller, authenticated public-only CONNECT relay and actual local HTTP browser routes. Tests cover navigation/history, isolation, minimal permissions, bounds/modal hiding, exact proxy-auth scope, forbidden local URLs, direct PDF handoff, size/magic/save checks, cancellation, partial-file cleanup and immediate retry while older cleanup finishes. Native content stays hidden until a fresh renderer acknowledgement matches its displayed address to the committed/native URL; Stop/PDF diversion, dirty address drafts, blank-to-PDF progress and startup timeouts are covered. Electron objects are mocks in these tests.
- Browser DOM controls preserve typed addresses, reject stale responses, hide the native view behind dialogs, stop polling when hidden/closed and restore layout on reopen. These are DOM tests, not screenshot/Windows GUI tests.
- Open-access resolver integration, safe redirects without browser cookies/authentication, 20 MiB/PDF validation, cancellation, identical-file deduplication, revision conflicts, deleted/replaced items, restart persistence, UI attach flow and actual PDF text extraction. Network responses are fixtures.
- Desktop-only PyMuPDF 1.28.2 was installed and validated in a separate Linux 3.12.14 environment, including real PDF create/parse and native bridge checks. Cross-target Windows wheel download resolved 103 wheels / 80.9 MiB without the ONNX/layout distributions; the exact official PyMuPDF Windows wheel hash and license details are recorded in `WINDOWS_RELEASE_CHECKLIST.md`.
- Runtime preparation/validation tests: retained Windows profile paths in a scrubbed child environment; explicit isolated Python flags; wrong architecture/source/version/hash and stale dependency inputs rejected; missing files/import-path injection rejected; native-import/bridge process failures reaped; staged replacement/rollback contract inspected. PowerShell and Windows DLL branches are not executed by Linux tests.
- Existing dialogue citation mapping, research presentation and agent progress regression scripts.

## Real external / GUI attempts

- A fresh public HTTPS/OA diagnostic script was run without keys or user data. The public HTTPS check failed with `Public HTTPS request failed`; the separately attempted arXiv download also returned `download_failed`, so the live deduplication check could not run. Live public-site reachability remains unverified in this environment. The script is `desktop/scripts/check-live-network.mjs` and can be rerun after building.
- The official Electron 45.2.3 binary was obtained as a workspace development dependency; `electron --version` returned that version. The actual Electron smoke was attempted without disabling Chromium security. Startup timed out with a D-Bus socket `Operation not permitted` error. No real GUI, DPAPI, WebContentsView rendering, browser login or PDF-worker success is claimed.
- No user API key was read or used. Real model connectivity and response quality remain separate acceptance work, even though local API use was authorized.

## Windows delivery boundary

At the initial Linux verification stage, no Windows installer was generated and no Windows/PowerShell/NSIS run or CI dispatch had occurred. Subsequent Windows CI results are recorded above and in Actions. This remains an unsigned preview pending clean-machine installation and end-user acceptance.

The Windows runtime/package checks are fail-closed, and a clean-machine release checklist is included. Microsoft Visual C++ v14 x64 runtime is an explicit system prerequisite; preparation does not install it or copy host DLLs. Cross-target Windows wheel resolution from Linux is useful dependency evidence only: it does not fully emulate Windows dependency markers, execute the Windows ABI or prove clean-machine compatibility. A CI runner with VC++ preinstalled cannot stand in for that test.

The CPython embedded compatibility baseline remains 3.12.10 and must be security-reviewed before release. Transitive dependencies are not yet a complete hash-locked reproducible environment. Upstream licenses and distribution obligations must be reviewed before distribution.

## Other limits

- The native browser only supports public HTTPS/443 and denies extra device permissions. Some popup/login/clipboard/nonstandard-port flows may not work; the system-browser fallback remains explicit.
- Automatic fulltext retrieval uses legal public sources, not browser-login cookies or paywall bypass. Website PDF downloads save a separate file and do not silently become library attachments.
- Cloud data migration/synchronization, arbitrary generated code execution, complete Biomni A1/E1, offline local-LLM inference, token streaming and automatic updates are not implemented.
- PDF annotation editing/writeback and Windows clipboard compatibility have not been established.
