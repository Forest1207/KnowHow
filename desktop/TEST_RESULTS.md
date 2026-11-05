# Preview verification, 2026-11-05

Base: `Forest1207/KnowHow` main commit `8c0ab8e7e5028246bec72f5c14f2476c269b1271`.
All existing tracked cloud source files were preserved unchanged. This preview adds only `desktop/` and a manual Windows workflow.

## Passed in Linux

- Node 24.22.1 desktop backend/UI bundle build.
- 43 automated tests with zero skips, including the actual Python 3.12 LangGraph + Stanford Biomni ToolRetriever + PaperQA engine. HTTP/model responses in these tests are controlled fixtures, not live external API verification.
- Real loopback HTTP identity, invalid/expired launch token, Host and Origin/CSRF checks; forged platform identity cannot select a different local workspace.
- SQLite migration, atomic rollback, revision conflicts, restart persistence for notes, attachments, conversations and selected UI preferences.
- AES-GCM provider credential storage; plaintext test credential absent from SQLite; API responses omit it.
- Chat sends once, replay does not call the model again, answer survives server restart.
- Public HTTPS transport tests: private/reserved addresses, mixed DNS, pinning, TLS hostname, blocked redirects, time/body budgets, cancellation.
- Python stdio bridge: credential substitution, no direct socket/DNS/subprocess access, cancellation, malformed/oversized messages, terminal-job idempotence and exact ASAR-unpacked path mapping.
- Native research fixture: original evidence read, cited answer and model usage returned through the full bridge. No paid model requests were made.
- DOM-level UI tests: existing composer, repeated navigation, status dialog, settings and account isolation, duplicate bootstrap protection. These are not screenshot/visual tests.
- Desktop system-browser handoff passes the final HTTPS URL instead of opening an intermediate blank popup. Tests cover duplicate clicks, cancelled opening, refused/unavailable embed fallback, navigation history and truthful status. Remote content still receives no privileged Electron window.
- Unreadable OS-protected keys no longer prevent local-library access. Fourteen vault failure-path tests plus API/UI integration cover cancellation, backup-before-replacement, individual provider key reentry, preserved ciphertext, data accessibility and restart behavior. OS encryption is mocked in Linux tests; actual Windows DPAPI remains unverified.
- Desktop ESLint and syntax checks; existing dialogue citation mapping, research presentation and agent progress regression scripts.

## Not yet verified

- Windows embedded Python wheel compatibility, Windows installer generation, install/upgrade/uninstall, SmartScreen, actual Electron window, system key protection and PDF worker in Windows.
- The manual workflow contains Electron and packaged-Python smoke checks, but was not dispatched. A new manual workflow must be registered on the default branch before GitHub exposes its dispatch entry; this preview does not merge it there.
- Chromium visual testing could not start in the implementation container because its process-singleton socket operation was blocked. No screenshot-based layout acceptance is claimed.
- Live provider API connectivity, real document-source availability and model-answer quality. Those require separate checks using authorized accounts/inputs.
- Cloud-to-local data migration, cross-device synchronization, arbitrary code execution, complete Biomni A1/E1, local/offline LLM inference, token-by-token streaming and automatic updates are not included.
- PDF annotation editing/writeback is not implemented. Windows clipboard permission compatibility has not been established; the current restrictive permission handler was not weakened.

The current artifact is a tested source preview and build procedure, not a signed or Windows-accepted installer.
