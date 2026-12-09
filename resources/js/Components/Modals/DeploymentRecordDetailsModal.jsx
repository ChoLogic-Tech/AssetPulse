import React, { useEffect, useState } from 'react';
import {
  MapPin,
  Cpu,
  Package,
  CheckCircle2,
  RotateCcw,
  XCircle,
  Eye,
  X,
  Calendar,
  User,
  Building2,
  FileText,
  Hash,
} from 'lucide-react';

// Badge classes matched to each record or asset status in the deployment table.
const STATUS_BADGE_STYLES = {
  Pending: 'bg-amber-50 text-amber-700 border-amber-200',
  Approved: 'bg-sky-50 text-sky-700 border-sky-200',
  Deployed: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  Borrowed: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  'Deployed / Borrowed': 'bg-indigo-50 text-indigo-700 border-indigo-200',
  'In Property (Available)': 'bg-emerald-50 text-emerald-700 border-emerald-200',
  'In Property (In Use)': 'bg-amber-50 text-amber-700 border-emerald-200',
  'Partially Returned': 'bg-sky-50 text-sky-700 border-sky-200',
  Returned: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  Cancelled: 'bg-rose-50 text-rose-700 border-rose-200',
};

// Format "In Property" status with location context so the modal matches the table badge.
function resolveDisplayStatus(row) {
  const status = String(row?.status ?? '').trim();
  const hasLocation = Boolean(
    row?.location_id || (row?.location_name && row.location_name !== 'Unassigned Location')
  );
  if (status.toLowerCase() === 'in property' && !hasLocation) {
    return 'In Property (Available)';
  }
  if (status.toLowerCase() === 'in property' && hasLocation) {
    return 'In Property (In Use)';
  }
  return status || 'Pending';
}

// Parse date strings safely and format them consistently with or without time.
function formatDateTimeValue(value, { includeTime = false } = {}) {
  if (!value) return '';
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return String(value);
    return value.toLocaleString('en-US', {
      month: 'short',
      day: '2-digit',
      year: 'numeric',
      ...(includeTime ? { hour: '2-digit', minute: '2-digit' } : {}),
    });
  }

  const raw = String(value).trim();
  if (!raw) return '';

  // Handle date-only strings (YYYY-MM-DD) without UTC timezone shift.
  const dateOnlyMatch = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (dateOnlyMatch && !includeTime) {
    const [, y, m, d] = dateOnlyMatch;
    const localDate = new Date(Number(y), Number(m) - 1, Number(d));
    return localDate.toLocaleDateString('en-US', {
      month: 'short',
      day: '2-digit',
      year: 'numeric',
    });
  }

  // Normalize SQL/ISO timestamps with space separator or fractional seconds.
  const normalized = raw.includes('T') ? raw : raw.replace(' ', 'T');
  const parsed = new Date(normalized);
  if (Number.isNaN(parsed.getTime())) {
    return raw;
  }

  return parsed.toLocaleString('en-US', {
    month: 'short',
    day: '2-digit',
    year: 'numeric',
    ...(includeTime ? { hour: '2-digit', minute: '2-digit' } : {}),
  });
}

// Resolve deployed timestamp for non-borrowing deployments from field, matching audit log, or created time.
function resolveDeployedAtValue(row, isBorrowing, displayStatus) {
  if (!row || isBorrowing) return '';

  const deployedStatuses = ['Deployed', 'Partially Returned', 'Returned'];
  if (!deployedStatuses.includes(displayStatus)) return '';

  if (row.deployed_at) return row.deployed_at;

  const logs = Array.isArray(row.audit_logs)
    ? row.audit_logs
    : Array.isArray(row.auditLogs)
      ? row.auditLogs
      : [];

  if (logs.length > 0) {
    const matchedLog = [...logs]
      .reverse()
      .find((entry) => {
        const text = [
          entry?.action,
          entry?.action_type,
          entry?.event,
          entry?.description,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        return text.includes('deploy') || text.includes('approv');
      });

    const logDate = matchedLog?.created_at ?? matchedLog?.timestamp ?? '';
    if (logDate) return logDate;
  }

  return row.created_at || '';
}

// Find the user who performed the requested action from action fields, audit logs, or latest processor.
function resolveActionActor(row, actionType = '', actionKeys = []) {
  if (!row) return '';

  // Check action-specific fields first so later actions show their own actor.
  const actionFieldMap = {
    return: [row.returned_by_name, row.action_by_name, row.updated_by_name],
    cancel: [row.cancelled_by_name, row.action_by_name, row.updated_by_name],
    approve: [row.approved_by_name, row.deployed_by_name, row.action_by_name, row.updated_by_name],
  };

  const explicitCandidates = actionFieldMap[actionType] || [];
  for (const candidate of explicitCandidates) {
    if (typeof candidate === 'string' && candidate.trim()) {
      return candidate.trim();
    }
  }

  // Search audit logs from newest to oldest for a matching action.
  const logs = Array.isArray(row.audit_logs)
    ? row.audit_logs
    : Array.isArray(row.auditLogs)
      ? row.auditLogs
      : [];

  if (logs.length > 0 && actionKeys.length > 0) {
    const normalizedKeys = actionKeys.map((k) => String(k).toLowerCase());
    const matchedLog = [...logs]
      .reverse()
      .find((entry) => {
        const text = [
          entry?.action,
          entry?.action_type,
          entry?.event,
          entry?.description,
          entry?.new_values?.status,
          entry?.changes?.status,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        return normalizedKeys.some((key) => text.includes(key));
      });

    if (matchedLog) {
      const actor =
        matchedLog.user_name ||
        matchedLog.actor_name ||
        matchedLog.performed_by ||
        matchedLog.user?.name ||
        [matchedLog.user?.fname, matchedLog.user?.lname].filter(Boolean).join(' ').trim();
      if (actor) return actor;
    }
  }

  // Fall back to processed_by_name, which already resolves to the latest audit actor when available.
  return row.processed_by_name || '';
}

export function DeploymentRecordDetailsModal({
  row,
  onClose,
  properties = [],
  scopedPropertyId = '',
  canSelectAnyProperty = true,
  findLinkedBorrowingRow,
  onDeploy,
  onCancel,
  onReturn,
}) {
  // Store editable remarks so users can add comments during approval, cancellation, or return.
  const [remarksDraft, setRemarksDraft] = useState('');

  useEffect(() => {
    setRemarksDraft(row?.remarks ?? '');
  }, [row]);

  // Do not render anything when no record is selected.
  if (!row) return null;

  const isSerialized = Boolean(row.is_serialized);
  const isBorrowing = row.record_type === 'Borrowing';
  const displayStatus = resolveDisplayStatus(row);
  const badgeStyle =
    STATUS_BADGE_STYLES[displayStatus] ||
    'bg-slate-100 text-slate-700 border-slate-200';

  const statusLower = displayStatus.toLowerCase();
  const latestProcessorName = row.processed_by_name || '';

  // Build the sub-label under the status badge for who requested or performed the action.
  const actionActorLabel = (() => {
    if (statusLower.includes('return')) {
      const actor = resolveActionActor(row, 'return', ['return', 'returned']);
      return actor ? `Returned by ${actor}` : '';
    }
    if (statusLower.includes('cancel')) {
      const actor = resolveActionActor(row, 'cancel', ['cancel', 'cancelled']);
      return actor ? `Cancelled by ${actor}` : '';
    }
    if (
      statusLower === 'approved' ||
      statusLower === 'borrowed' ||
      statusLower === 'deployed / borrowed'
    ) {
      if (isBorrowing && String(row.assigned_to ?? '').trim()) {
        return `Borrowed by ${String(row.assigned_to).trim()}`;
      }
      const actor = resolveActionActor(row, 'approve', [
        'approve',
        'approved',
        'borrow',
        'borrowed',
      ]);
      return actor ? `${displayStatus} by ${actor}` : '';
    }
    if (statusLower === 'deployed') {
      const actor = resolveActionActor(row, 'approve', ['approve', 'approved', 'deploy', 'deployed']);
      return actor ? `Deployed by ${actor}` : '';
    }
    return '';
  })();

  // Determine whether the current user manages this property or requested the borrow.
  const isApproverSide =
    canSelectAnyProperty ||
    !scopedPropertyId ||
    scopedPropertyId === String(row.property_id ?? '');
  const isRequestorSide =
    Boolean(scopedPropertyId) &&
    !isApproverSide &&
    (scopedPropertyId === String(row.requestor_property_id ?? '') ||
      scopedPropertyId === String(row.source_property_id ?? ''));

  // Only block Deploy when the row itself is already Deployed, Borrowed, or Returned.
  const isAlreadyDeployedOrInUse =
    displayStatus === 'Deployed' ||
    displayStatus === 'Borrowed' ||
    displayStatus === 'Deployed / Borrowed' ||
    displayStatus === 'Returned';

  const isPending = displayStatus === 'Pending';
  const canApproveOrDeploy = isPending && isApproverSide && !isAlreadyDeployedOrInUse;
  const showDisabledApproveOnRequestor =
    isPending && isBorrowing && isRequestorSide && !isAlreadyDeployedOrInUse;

  // Allow cancelling pending borrows or unreturned remaining lines on active borrows.
  const hasUnreturnedQty = Number(row.returned_qty ?? 0) < Number(row.qty ?? 1);
  const canCancel = isBorrowing
    ? (isPending && (isApproverSide || isRequestorSide)) ||
      (isApproverSide &&
        hasUnreturnedQty &&
        ['Approved', 'Borrowed', 'Partially Returned'].includes(displayStatus))
    : displayStatus === 'Pending' || displayStatus === 'Deployed';

  // Check if a deployed row came from a borrow record so return eligibility reflects that status.
  const linkedBorrowing =
    typeof findLinkedBorrowingRow === 'function' ? findLinkedBorrowingRow(row) : null;
  const effectiveStatusForReturn = linkedBorrowing
    ? resolveDisplayStatus(linkedBorrowing)
    : displayStatus;

  const isBorrowedItemStillDeployed =
    isBorrowing &&
    Boolean(
      row.has_active_deployment ||
        row.is_currently_deployed ||
        String(row.unit_status ?? '').toLowerCase().includes('deployed')
    );

  const hasDeploymentLocation = Boolean(
    row.location_id ||
      (row.location_name &&
        String(row.location_name).trim() !== '' &&
        String(row.location_name).trim() !== 'Unassigned Location')
  );

  const isItemStillDeployed =
    displayStatus === 'Deployed' ||
    effectiveStatusForReturn === 'Deployed' ||
    (!isBorrowing && hasDeploymentLocation);

  const canReturn =
    !isBorrowedItemStillDeployed &&
    !isItemStillDeployed &&
    (effectiveStatusForReturn === 'Approved' ||
      effectiveStatusForReturn === 'Borrowed' ||
      effectiveStatusForReturn === 'Deployed / Borrowed' ||
      effectiveStatusForReturn === 'In Property (In Use)' ||
      effectiveStatusForReturn === 'Partially Returned');

  // Allow editing remarks whenever any action (approve/deploy, cancel, or return) is available.
  const canEditRemarks = canApproveOrDeploy || canCancel || canReturn;

  // Resolve source or lending property name from row data or properties list.
  const resolvedPropertyName = (() => {
    if (row.property_name) return row.property_name;
    if (!row.property_id) return 'Main Warehouse';
    const found = properties.find((p) => String(p.id) === String(row.property_id));
    return found?.name || `Property #${row.property_id}`;
  })();

  // Format deployed date, expected return date, and returned timestamp for display.
  const deployedAtRaw = resolveDeployedAtValue(row, isBorrowing, displayStatus);
  const formattedDeployedDate = formatDateTimeValue(deployedAtRaw, {
    includeTime: true,
  });
  const formattedExpectedReturnDate = formatDateTimeValue(row.expected_return_date, {
    includeTime: false,
  });
  const formattedReturnedAt = formatDateTimeValue(row.returned_at, {
    includeTime: true,
  });

  const hasAvailableActions =
    showDisabledApproveOnRequestor ||
    canApproveOrDeploy ||
    canCancel ||
    canReturn ||
    isBorrowedItemStillDeployed;

  // Attach edited remarks so approvals, cancellations, or returns preserve added comments.
  const buildRowWithRemarks = () => ({
    ...row,
    remarks: canEditRemarks ? (remarksDraft.trim() || null) : (row.remarks ?? null),
  });

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 backdrop-blur-xs p-3 sm:p-5"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl shadow-xl border border-slate-200 w-full max-w-lg max-h-[90vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal header with record type, reference number, and close button */}
        <div
          className={`px-5 py-4 border-b flex items-center justify-between gap-3 ${
            isBorrowing
              ? 'bg-sky-50/75 border-sky-200/80'
              : 'bg-indigo-50/75 border-indigo-200/80'
          }`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <span
              className={`p-2 rounded-xl shrink-0 border ${
                isBorrowing
                  ? 'bg-sky-100/80 text-sky-700 border-sky-200/80'
                  : 'bg-indigo-100/80 text-indigo-700 border-indigo-200/80'
              }`}
            >
              <Eye className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <h2 className="font-bold text-slate-900 text-base leading-tight truncate">
                {isBorrowing ? 'Borrowing Details' : 'Deployment Details'}
              </h2>
              {row.reference_no && (
                <p className="font-mono text-xs font-medium text-slate-600 mt-0.5 truncate">
                  {row.reference_no}
                </p>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close details modal"
            className="p-1.5 text-slate-500 hover:text-slate-800 hover:bg-white rounded-lg transition cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal body with item summary, metadata cards, remarks, and consumable note */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4 text-sm bg-slate-50/40">
          {/* Item & Status Summary */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 flex items-start justify-between gap-3 shadow-2xs">
            <div className="min-w-0">
              <div className="font-semibold text-slate-900 text-[15px] leading-snug">
                {row.item_name}
              </div>
              <div className="flex flex-wrap items-center gap-2 mt-2">
                {isSerialized ? (
                  <>
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-indigo-50 border border-indigo-200 font-semibold text-xs text-indigo-700">
                      <Cpu className="w-3.5 h-3.5" />
                      Serialized
                    </span>
                    <span className="font-mono text-xs font-medium text-slate-700 bg-slate-100 px-2 py-0.5 rounded-md">
                      {row.serial_number || `Unit #${row.asset_unit_id}`}
                    </span>
                  </>
                ) : (
                  <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200 font-medium text-xs text-slate-700">
                    <Package className="w-3.5 h-3.5 text-slate-500" />
                    Non-Serialized
                  </span>
                )}
              </div>
            </div>

            {/* Show current status badge and who requested or processed the action */}
            <div className="flex flex-col items-end gap-1.5 shrink-0">
              <span
                className={`inline-flex items-center px-2.5 py-1 rounded-full text-xs font-semibold border ${badgeStyle}`}
              >
                {displayStatus}
              </span>
              {actionActorLabel && (
                <span className="text-xs font-medium text-slate-600 text-right leading-tight">
                  {actionActorLabel}
                </span>
              )}
            </div>
          </div>

          {/* Core Record Metadata Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="p-3.5 rounded-xl border border-slate-200 bg-white shadow-2xs">
              <div className="text-slate-500 font-medium text-xs flex items-center gap-1.5">
                <Hash className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                Quantity
              </div>
              <div className="font-mono font-semibold text-slate-900 text-sm mt-1">
                {row.qty} {row.uom_name}
                {Number(row.returned_qty ?? 0) > 0 && (
                  <span className="text-xs font-sans font-medium text-emerald-700 ml-1.5">
                    ({row.returned_qty} returned)
                  </span>
                )}
              </div>
            </div>

            <div className="p-3.5 rounded-xl border border-slate-200 bg-white shadow-2xs">
              <div className="text-slate-500 font-medium text-xs flex items-center gap-1.5">
                <Building2 className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                {isBorrowing ? 'Lending Property' : 'Source Property'}
              </div>
              <div className="font-semibold text-slate-900 text-sm mt-1 truncate">
                {resolvedPropertyName}
              </div>
            </div>

            <div className="p-3.5 rounded-xl border border-slate-200 bg-white shadow-2xs">
              <div className="text-slate-500 font-medium text-xs flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5 text-sky-600 shrink-0" />
                Location
              </div>
              <div className="font-semibold text-slate-900 text-sm mt-1 truncate">
                {row.location_name || 'Unassigned Location'}
              </div>
            </div>

            {/* Display the borrower and the user who last processed the record */}
            <div className="p-3.5 rounded-xl border border-slate-200 bg-white shadow-2xs">
              <div className="text-slate-500 font-medium text-xs flex items-center gap-1.5">
                <User className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                {isBorrowing ? 'Borrower / Last Processed By' : 'Last Processed By'}
              </div>
              <div className="font-semibold text-slate-900 text-sm mt-1 truncate">
                {isBorrowing
                  ? `${row.assigned_to || '—'} (${latestProcessorName || '—'})`
                  : latestProcessorName || '—'}
              </div>
            </div>

            {/* Display deployed date, expected return date, and returned timestamp when present */}
            {(formattedDeployedDate || formattedExpectedReturnDate || formattedReturnedAt) && (
              <div className="p-3.5 rounded-xl border border-slate-200 bg-white shadow-2xs sm:col-span-2 flex flex-wrap gap-6">
                {formattedDeployedDate && (
                  <div>
                    <div className="text-slate-500 font-medium text-xs flex items-center gap-1.5">
                      <Calendar className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                      Deployed Date
                    </div>
                    <div className="font-semibold text-slate-900 text-sm mt-1">
                      {formattedDeployedDate}
                    </div>
                  </div>
                )}
                {formattedExpectedReturnDate && (
                  <div>
                    <div className="text-slate-500 font-medium text-xs flex items-center gap-1.5">
                      <Calendar className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                      Expected Return Date
                    </div>
                    <div className="font-semibold text-slate-900 text-sm mt-1">
                      {formattedExpectedReturnDate}
                    </div>
                  </div>
                )}
                {formattedReturnedAt && (
                  <div>
                    <div className="text-slate-500 font-medium text-xs flex items-center gap-1.5">
                      <Calendar className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      Returned At
                    </div>
                    <div className="font-semibold text-slate-900 text-sm mt-1">
                      {formattedReturnedAt}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Remarks card: editable when an action is available, otherwise read-only */}
          {(canEditRemarks || row.remarks) && (
            <div className="p-3.5 rounded-xl border border-slate-200 bg-white shadow-2xs">
              <div className="text-slate-600 font-semibold text-xs flex items-center justify-between gap-2 mb-1.5">
                <span className="flex items-center gap-1.5">
                  <FileText className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                  Remarks
                </span>
                {canEditRemarks && (
                  <span className="text-[11px] font-medium text-slate-400">
                    Editable when saving action
                  </span>
                )}
              </div>

              {canEditRemarks ? (
                <textarea
                  rows="3"
                  value={remarksDraft}
                  onChange={(e) => setRemarksDraft(e.target.value)}
                  placeholder="Add additional comments or reason (e.g., item already returned, cancelling record)..."
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-slate-50/50 text-slate-800 outline-none focus:bg-white focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/15 leading-relaxed"
                />
              ) : (
                <p className="text-sm text-slate-700 whitespace-pre-wrap leading-relaxed">
                  {row.remarks}
                </p>
              )}
            </div>
          )}

          {isBorrowedItemStillDeployed && (
            <div className="p-3.5 rounded-xl border border-amber-200 bg-amber-50 text-xs text-amber-900 leading-relaxed">
              This borrowed item is currently deployed
              {row.active_deployment_ref ? ` (${row.active_deployment_ref})` : ''}. Cancel the
              deployment first so it retains its <strong className="font-semibold">Borrowed</strong>{' '}
              status before clicking <strong className="font-semibold">Return Item</strong>.
            </div>
          )}

          {/* Remind users to double-check non-serialized items before returning */}
          {!isSerialized && canReturn && (
            <div className="p-3.5 rounded-xl border border-amber-200 bg-amber-50 text-xs text-amber-900 leading-relaxed">
              Note: Non-serialized consumables (such as cables or connectors) may not be physically
              returnable once installed. Confirm before selecting{' '}
              <strong className="font-semibold">Return Item</strong>.
            </div>
          )}
        </div>

        {/* Modal footer: single Deploy/Approve action for Pending records, Cancel, Return, and Done */}
        <div className="px-5 py-3.5 border-t border-slate-200 bg-white flex flex-wrap items-center justify-between gap-2">
          {hasAvailableActions ? (
            <div className="flex flex-wrap items-center gap-2">
              {showDisabledApproveOnRequestor && (
                <button
                  type="button"
                  disabled
                  title="Awaiting lending property approval"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-500 bg-slate-100 border border-slate-200 rounded-lg cursor-not-allowed"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Pending Approval
                </button>
              )}

              {canApproveOrDeploy && (
                <button
                  type="button"
                  onClick={() => onDeploy(buildRowWithRemarks())}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg shadow-2xs transition cursor-pointer"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  {isBorrowing ? 'Approve' : 'Deploy'}
                </button>
              )}

              {canCancel && (
                <button
                  type="button"
                  onClick={() => onCancel(buildRowWithRemarks())}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-lg transition cursor-pointer"
                >
                  <XCircle className="w-3.5 h-3.5" />
                  {isBorrowing ? 'Cancel Record' : 'Cancel Deployment'}
                </button>
              )}

              {isBorrowedItemStillDeployed && (
                <button
                  type="button"
                  disabled
                  title="Cancel the active deployment first before returning this borrowed item"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-400 bg-slate-100 border border-slate-200 rounded-lg cursor-not-allowed"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Return Item
                </button>
              )}

              {canReturn && (
                <button
                  type="button"
                  onClick={() => onReturn(buildRowWithRemarks())}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg transition cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Return Item
                </button>
              )}
            </div>
          ) : (
            <span aria-hidden="true" />
          )}

          <button
            type="button"
            onClick={onClose}
            className="ml-auto px-4 py-1.5 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg transition cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}