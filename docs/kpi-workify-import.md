# Workify article allocation and partial import

The uploaded Uppdelning Artiklar från Workify(1).xlsx was loaded into the existing Elleholms tenant register: 297 unique rules (92 project, 205 executing vehicle). Four equivalent duplicate codes were consolidated; source rows and SHA256 are retained. Register is tenant scoped and read-only through authenticated RLS. Changes require a deliberate new register version; no implicit defaults.

Detected Workify order exports use exact normalized article codes. An explicit project overrides the export project and clears normalized vehicle/person attribution. Blank project explicitly routes to the resolved executing vehicle and clears normalized project/person. Original source fields remain unchanged. Each transaction stores the rule ID and source hash. Unknown articles and missing required vehicles are quarantined. Existing imports are not rewritten.

Valid rows in completed or needs_review batches count in existing reports. Row data errors split failed insert chunks to isolate the offending transaction, whose raw source remains saved with invalid typed values cleared. Authorization/service/storage failures remain batch failures. Negative hours are held before insertion. Nonempty single-cell transactions remain reviewable; Workify attachment-only continuation lines are excluded, with the original workbook preserved.

Recent imports exposes paginated invalid transactions with full original fields. KPI managers can now correct and approve individual held rows with a mandatory reason. The atomic RPC validates the destination and required fields, preserves original source, records before/after audit history, and updates batch counts and periods. Already approved rows cannot be approved twice. Unknown cost accounts require an active rule. Manual revenue allocation applies to this transaction only; it does not create a general article rule. Do not reimport a full file to correct individual transactions: deduplication remains in force. Account mappings continue independently and unknown cost accounts remain excluded.

Validation: synthetic mixed rows, project/vehicle exclusivity, unknown articles, negative hours, existing parser tests. Actual August Workify export: 1668 transaction rows, 1417 valid (178 project/1239 vehicle), 251 review including 40 unknown articles. Dry run only, no revenue inserted. Authenticated browser end-to-end was not available. Database transaction tests verify approval, exclusive allocation, audit history, original preservation, duplicate rejection, account-rule gating, and unauthorized rejection; test fixtures were rolled back.

## Verified order revisions

A verified Workify export uses the existing revenue import and its immutable source observations.
The importing KPI administrator explicitly confirms that every included order is complete and
enters the actual source export date. Upload time is not used as source-version ordering.
A conflicting snapshot of the same day or an earlier date is held, not silently activated.
An incomplete/undated import cannot replace an already verified order.

The Hub records the active version per order in a private, tenant-protected revision register.
Exact unchanged article occurrences retain their canonical row IDs, including repeated identical
loads. New/changed occurrences are inserted once; obsolete occurrences are withdrawn with the full
before-image and replacement batch recorded in the existing reconciliation audit. The original
source remains immutable. A complete order containing only zero rows can withdraw its old
financial lines; an entirely absent order is never assumed deleted. Status-only changes use the
verified observation, including when the source status moves backward. Manual overrides and
rows already accounted elsewhere are held if no exact replacement exists.

Previously uploaded originals can be verified by re-uploading the exact file and confirming the
source date; the server checks original observation counts and raw content. The old incremental
guard remains for unverified orders. Report rebuilds are requested even for status-only or
deletion-only revisions. All financial pricing rules remain in their existing Hub functions.

Internal-transfer exports whose source rows have been replaced are exposed through the revision
reconciliation panel. New automatic export of an affected order is held, preserving prior export
and posting evidence. The historical ledger stores gross debited amounts, so a gross difference
is not represented as a verified net accounting correction. Current period purchase/net figures
are read from the existing economy report, not recomputed in the browser.

Regression: `supabase/tests/workify_verified_revision.sql` exercises duplicate multiplicity,
replacement/deletion, older-export rejection, idempotent re-import, verified status and grants
in a rollback-only transaction. Configure `test.tenant_id` in the test session. The previous
published status-evidence corrections are included in timestamped migrations. Historic recovery
from the observation table requires an explicitly confirmed source scope and a rolled-back
reconciliation preview before using the same revision function.
