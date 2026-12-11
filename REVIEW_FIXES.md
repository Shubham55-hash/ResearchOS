# Review fixes for researchos-feature-09-40

## Follow-up findings

Fixed incompatible model substitutions with validation and explicit worker errors; empty rolling-window ablations; copied dataset registrations and dataset references in configurations/passports/snapshots; HTML passport seed and bibliography-year escaping; and owner checks for share creation, listing and revocation. The frontend establishes the existing owner session before share administration. Dataset copies retain the same immutable stored CSV with a separate workspace registration.

Verification: the expanded backend run passed 72 tests and found one Markdown export regression introduced during escaping changes. After correcting it, both affected export tests passed (71 deselected). The frontend production build passed with its existing bundle-size warning. The earlier PDF owner-access regression tests also passed in the expanded run. No changes were pushed.

The branch was fetched from origin at ae5debe. Pre-existing local changes are preserved in the recovery stash named `codex-preserve-local-before-feature-09-40` and reconciled in the working tree. The branch's reader is used with a `/read` compatibility alias for the earlier inline reader. No commits have been pushed.

| Finding | Change | Regression coverage |
| --- | --- | --- |
| Async runs remain running without a worker | Atomically claim approved runs before dispatch. Worker accepts the committed running state. Dispatch failure returns the run to approved. Concurrent requests cannot claim the same run twice. | Immediate worker execution, duplicate start, dispatch failure |
| Copied checkpoints reuse original IDs | Remap live and historical node/edge IDs, workspace IDs, nested references and paper/run references. Restore deletion and insertion share a transaction with rollback. | Copy then restore without changing source, failed restore leaves live graph intact |
| Ridge sweep repeats one configuration | Sweep `alpha`, pass it to Ridge, retain and validate it in run configuration, and report parameter name/value per trial. | Constructor parameters, normalized configuration, invalid alpha |
| Private network URL imports | Only public HTTP(S) addresses on standard ports. Validate every redirect. Pin the TCP connection to the validated numeric address, retain TLS hostname verification, and bound response size. No proxy environment forwarding. | Private/reserved/IPv6 destinations, private redirect and pinned address |
| Unauthenticated original PDFs | Require an owner session or bearer owner token and constrain files to managed paper storage. Workspace ID still must match the paper. Shared-workspace tokens do not grant original-file access. | Missing/wrong token denied, authorized original, path escape denied, local bootstrap origin/client checks |
| Proposal schema leaks from server paths | Authorize paths before existence/schema inspection. Permit only the shipped benchmark or a dataset registered to the current workspace. | Unregistered schema never inspected, registry scope |
| Redirect bypasses agent proposal permission | Check `propose_node` before generating or changing the redirected task. | Forbidden redirect leaves original assignment/proposal intact |

## Desktop access boundary

ResearchOS remains a single-owner desktop application, not a multi-user service. The document reader obtains an HttpOnly, same-site owner cookie through `POST /api/v1/session/local`, which only bootstraps from a configured local frontend origin over a loopback client and host. Scripts can use `Authorization: Bearer ...` with a configured `RESEARCHOS_OWNER_TOKEN`. Set this through the server environment, never a frontend build variable or a share URL. Cookie sessions expire after eight hours and are refreshed when opening the reader.

Other existing APIs retain the application's local trust model. Bind the server to loopback. These changes do not establish per-user authorization for every API or make public deployment safe.

## Verification

Final verification on 2026-12-10: all 68 backend tests passed using the isolated runner. Frontend TypeScript/Vite production build passed, with the existing large-bundle warning. Git diff whitespace checks passed and no unresolved merge conflicts remain.

Run backend tests with `python backend/run_tests_isolated.py`. It creates a disposable database, upload storage and dataset copy. Run `npm ci` followed by `npm run build` in `frontend`. The pulled branch additionally requires LightGBM and pandas from `backend/requirements.txt`.
