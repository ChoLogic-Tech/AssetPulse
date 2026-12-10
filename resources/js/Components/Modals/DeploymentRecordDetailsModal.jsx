import React, { useEffect, useState } from 'react';
import {
  MapPin,
  Cpu,
  KeyRound,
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
  AlertTriangle,
  RefreshCw,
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
  Damage: 'bg-rose-50 text-rose-700 border-rose-200',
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

  return row.processed_by_name || '';
}

// Extract replacement serial number from explicit field or damaged-replacement remarks note if present.
function resolveRecordedReplacementSerial(row) {
  if (row?.replacement_serial_number && String(row.replacement_serial_number).trim()) {
    return String(row.replacement_serial_number).trim();
  }
  const remarks = String(row?.remarks ?? '');
  const match = remarks.match(/\[Damaged Replacement\]\s*Replaced with SN:\s*([^\s—\n]+)/i);
  return match?.[1]?.trim() || '';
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
  const [remarksDraft, setRemarksDraft] = useState('');
  const [returnCondition, setReturnCondition] = useState('normal');
  const [damageRemarks, setDamageRemarks] = useState('');
  const [replacementSerialNumber, setReplacementSerialNumber] = useState('');
  const [replacementQty, setReplacementQty] = useState(1);

  useEffect(() => {
    setRemarksDraft(row?.remarks ?? '');
    setReturnCondition('normal');
    setDamageRemarks('');
    setReplacementSerialNumber('');
    const remainingQty = Math.max(1, Number(row?.qty ?? 1) - Number(row?.returned_qty ?? 0));
    setReplacementQty(remainingQty);
  }, [row]);

  if (!row) return null;

  const isSerialized = Boolean(row.is_serialized);
  const isLicenseKey = Boolean(!isSerialized && row.is_license_key);
  const isBorrowing = row.record_type === 'Borrowing';
  const displayStatus = resolveDisplayStatus(row);
  const badgeStyle =
    STATUS_BADGE_STYLES[displayStatus] ||
    'bg-slate-100 text-slate-700 border-slate-200';

  const statusLower = displayStatus.toLowerCase();
  const latestProcessorName = row.processed_by_name || '';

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

  const rowPropertyId = String(row.property_id ?? '');
  const requestorPropId = String(
    row.requestor_property_id ?? row.borrowing_property_id ?? row.source_property_id ?? ''
  );

  const isApproverSide =
    canSelectAnyProperty ||
    !scopedPropertyId ||
    scopedPropertyId === rowPropertyId;
  const isRequestorSide =
    Boolean(scopedPropertyId) &&
    requestorPropId !== '' &&
    scopedPropertyId === requestorPropId &&
    scopedPropertyId !== rowPropertyId;

  const isAlreadyDeployedOrInUse =
    displayStatus === 'Deployed' ||
    displayStatus === 'Borrowed' ||
    displayStatus === 'Deployed / Borrowed' ||
    displayStatus === 'Returned';

  const isPending = displayStatus === 'Pending';
  const canApproveOrDeploy = isPending && isApproverSide && !isAlreadyDeployedOrInUse;
  const showDisabledApproveOnRequestor =
    isPending && isBorrowing && isRequestorSide && !isAlreadyDeployedOrInUse;

  // For borrowings, show Cancel Record only while Pending (lender or requestor); hide once approved.
  const canCancel = isBorrowing
    ? isPending && (isApproverSide || isRequestorSide)
    : displayStatus === 'Pending' || displayStatus === 'Deployed';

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

  const statusAllowsReturn =
    !isBorrowedItemStillDeployed &&
    !isItemStillDeployed &&
    (effectiveStatusForReturn === 'Approved' ||
      effectiveStatusForReturn === 'Borrowed' ||
      effectiveStatusForReturn === 'Deployed / Borrowed' ||
      effectiveStatusForReturn === 'In Property (In Use)' ||
      effectiveStatusForReturn === 'Partially Returned');

  // Once a borrowing record is approved/borrowed, only the borrower/requestor side performs the return.
  const canReturn = isBorrowing
    ? statusAllowsReturn && isRequestorSide
    : statusAllowsReturn;

  const canEditRemarks = canApproveOrDeploy || canCancel || canReturn;
  const isDamagedReplacement = isBorrowing && canReturn && returnCondition === 'damaged_replacement';
  const missingReplacementSerial =
    isDamagedReplacement && isSerialized && !replacementSerialNumber.trim();
  const recordedReplacementSerial = resolveRecordedReplacementSerial(row);

  const resolvedPropertyName = (() => {
    if (row.property_name) return row.property_name;
    if (!row.property_id) return 'Main Warehouse';
    const found = properties.find((p) => String(p.id) === String(row.property_id));
    return found?.name || `Property #${row.property_id}`;
  })();

  const deployedAtRaw = resolveDeployedAtValue(row, isBorrowing, displayStatus);
  const formattedDeployedDate = formatDateTimeValue(deployedAtRaw, { includeTime: true });
  const formattedExpectedReturnDate = formatDateTimeValue(row.expected_return_date, {
    includeTime: false,
  });
  const formattedReturnedAt = formatDateTimeValue(row.returned_at, { includeTime: true });

  const hasAvailableActions =
    showDisabledApproveOnRequestor ||
    canApproveOrDeploy ||
    canCancel ||
    canReturn ||
    isBorrowedItemStillDeployed;

  const buildRowWithRemarks = () => ({
    ...row,
    remarks: canEditRemarks ? (remarksDraft.trim() || null) : (row.remarks ?? null),
    ...(isBorrowing && canReturn
      ? {
          return_condition: returnCondition,
          damage_remarks: isDamagedReplacement ? (damageRemarks.trim() || null) : null,
          replacement_serial_number:
            isDamagedReplacement && isSerialized
              ? (replacementSerialNumber.trim() || null)
              : null,
          replacement_qty:
            isDamagedReplacement && !isSerialized
              ? Math.max(1, Number(replacementQty) || 1)
              : null,
        }
      : {}),
  });

  const currentSerialLabel = row.serial_number || `Unit #${row.asset_unit_id}`;
  const currentLicenseLabel = row.license_key || `Key #${row.license_key_id}`;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 backdrop-blur-xs p-3 sm:p-5"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl shadow-xl border border-slate-200 w-full max-w-xl max-h-[90vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          className={`px-5 py-3.5 border-b flex items-center justify-between gap-3 ${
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

        {/* Scrollable body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-3.5 text-sm bg-slate-50/40">
          {/* Item & Status Card */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 flex items-start justify-between gap-3 shadow-2xs">
            <div className="min-w-0">
              <div className="font-semibold text-slate-900 text-[15px] leading-snug">
                {row.item_name}
              </div>
              {/* Display Serialized, License Key, or Non-Serialized badge and tracking value */}
              <div className="flex flex-wrap items-center gap-2 mt-2">
                {isSerialized ? (
                  <>
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-indigo-50 border border-indigo-200 font-semibold text-xs text-indigo-700">
                      <Cpu className="w-3.5 h-3.5" />
                      Serialized
                    </span>
                    <span className="font-mono text-xs font-medium text-slate-700 bg-slate-100 px-2 py-0.5 rounded-md">
                      {currentSerialLabel}
                    </span>
                  </>
                ) : isLicenseKey ? (
                  <>
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-violet-50 border border-violet-200 font-semibold text-xs text-violet-700">
                      <KeyRound className="w-3.5 h-3.5" />
                      License Key
                    </span>
                    <span className="font-mono text-xs font-medium text-slate-700 bg-slate-100 px-2 py-0.5 rounded-md">
                      {currentLicenseLabel}
                    </span>
                  </>
                ) : (
                  <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200 font-medium text-xs text-slate-700">
                    <Package className="w-3.5 h-3.5 text-slate-500" />
                    Non-Serialized
                  </span>
                )}
              </div>
              {recordedReplacementSerial && (
                <div className="mt-2 text-xs text-slate-600">
                  <span>Replacement SN:</span>{' '}
                  <span className="font-mono font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded">
                    {recordedReplacementSerial}
                  </span>
                </div>
              )}
            </div>

            <div className="flex flex-col items-end gap-1 shrink-0">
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

          {/* Core Metadata Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="p-3 rounded-xl border border-slate-200 bg-white shadow-2xs">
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

            <div className="p-3 rounded-xl border border-slate-200 bg-white shadow-2xs">
              <div className="text-slate-500 font-medium text-xs flex items-center gap-1.5">
                <Building2 className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                {isBorrowing ? 'Lending Property' : 'Source Property'}
              </div>
              <div className="font-semibold text-slate-900 text-sm mt-1 break-words">
                {resolvedPropertyName}
              </div>
            </div>

            <div className="p-3 rounded-xl border border-slate-200 bg-white shadow-2xs">
              <div className="text-slate-500 font-medium text-xs flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5 text-sky-600 shrink-0" />
                Location
              </div>
              <div className="font-semibold text-slate-900 text-sm mt-1 break-words">
                {row.location_name || 'Unassigned Location'}
              </div>
            </div>

            <div className="p-3 rounded-xl border border-slate-200 bg-white shadow-2xs">
              <div className="text-slate-500 font-medium text-xs flex items-center gap-1.5">
                <User className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                {isBorrowing ? 'Borrower' : 'Last Processed By'}
              </div>
              <div className="font-semibold text-slate-900 text-sm mt-1 break-words">
                {isBorrowing ? row.assigned_to || '—' : latestProcessorName || '—'}
              </div>
            </div>

            {isBorrowing && latestProcessorName && (
              <div className="p-3 rounded-xl border border-slate-200 bg-white shadow-2xs sm:col-span-2 flex items-center justify-between gap-3">
                <div className="text-slate-500 font-medium text-xs flex items-center gap-1.5">
                  <User className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  Last Processed By
                </div>
                <div className="font-semibold text-slate-800 text-xs sm:text-sm text-right break-words">
                  {latestProcessorName}
                </div>
              </div>
            )}

            {(formattedDeployedDate || formattedExpectedReturnDate || formattedReturnedAt) && (
              <div className="p-3 rounded-xl border border-slate-200 bg-white shadow-2xs sm:col-span-2 flex flex-wrap gap-6">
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

          {/* Return Condition & Damaged Replacement Card */}
          {isBorrowing && canReturn && (
            <div className="p-4 rounded-xl border border-slate-200 bg-white shadow-2xs space-y-3.5">
              <div>
                <label className="block text-slate-700 font-semibold text-xs mb-2">
                  Return Condition
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setReturnCondition('normal')}
                    className={`flex items-center gap-2.5 p-2.5 rounded-xl border text-left transition cursor-pointer ${
                      returnCondition === 'normal'
                        ? 'bg-emerald-50/80 border-emerald-300 text-emerald-950 ring-2 ring-emerald-500/15'
                        : 'bg-slate-50/60 border-slate-200 text-slate-700 hover:bg-slate-100/70'
                    }`}
                  >
                    <RotateCcw
                      className={`w-4 h-4 shrink-0 ${
                        returnCondition === 'normal' ? 'text-emerald-600' : 'text-slate-400'
                      }`}
                    />
                    <div>
                      <div className="text-xs font-semibold">Normal Return</div>
                      <div className="text-[11px] text-slate-500">Item returned in working state</div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setReturnCondition('damaged_replacement')}
                    className={`flex items-center gap-2.5 p-2.5 rounded-xl border text-left transition cursor-pointer ${
                      isDamagedReplacement
                        ? 'bg-amber-50/90 border-amber-300 text-amber-950 ring-2 ring-amber-500/15'
                        : 'bg-slate-50/60 border-slate-200 text-slate-700 hover:bg-slate-100/70'
                    }`}
                  >
                    <RefreshCw
                      className={`w-4 h-4 shrink-0 ${
                        isDamagedReplacement ? 'text-amber-600' : 'text-slate-400'
                      }`}
                    />
                    <div>
                      <div className="text-xs font-semibold">Damaged — Replace</div>
                      <div className="text-[11px] text-slate-500">Log damage &amp; record replacement</div>
                    </div>
                  </button>
                </div>
              </div>

              {isDamagedReplacement && (
                <div className="space-y-3 pt-3 border-t border-slate-100">
                  <div className="p-2.5 rounded-lg bg-amber-50/80 border border-amber-200/80 text-xs text-amber-900 flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                    <div>
                      {isSerialized ? (
                        <span>
                          Unit <strong className="font-mono">{currentSerialLabel}</strong> will be
                          marked <strong className="font-semibold">Damage</strong> under{' '}
                          <strong className="font-semibold">{resolvedPropertyName}</strong>, and the
                          replacement serial will be recorded as available.
                        </span>
                      ) : (
                        <span>
                          Damaged stock will not be added back as usable inventory; only the
                          replacement quantity will be added to{' '}
                          <strong className="font-semibold">{resolvedPropertyName}</strong>.
                        </span>
                      )}
                    </div>
                  </div>

                  {isSerialized ? (
                    <div>
                      <label className="block text-slate-700 font-semibold text-xs mb-1">
                        Replacement Serial Number <span className="text-rose-600">*</span>
                      </label>
                      <input
                        type="text"
                        value={replacementSerialNumber}
                        onChange={(e) => setReplacementSerialNumber(e.target.value)}
                        placeholder="Enter replacement unit serial number..."
                        className={`w-full px-3 py-2 text-sm font-mono border rounded-lg bg-slate-50/50 text-slate-800 outline-none focus:bg-white transition ${
                          missingReplacementSerial
                            ? 'border-amber-300 focus:border-amber-500'
                            : 'border-slate-200 focus:border-indigo-500'
                        }`}
                      />
                    </div>
                  ) : (
                    <div>
                      <label className="block text-slate-700 font-semibold text-xs mb-1">
                        Replacement Quantity ({row.uom_name})
                      </label>
                      <input
                        type="number"
                        min="1"
                        value={replacementQty}
                        onChange={(e) =>
                          setReplacementQty(Math.max(1, Number(e.target.value) || 1))
                        }
                        className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg bg-slate-50/50 text-slate-800 outline-none focus:bg-white focus:border-indigo-500"
                      />
                    </div>
                  )}

                  <div>
                    <label className="block text-slate-700 font-semibold text-xs mb-1">
                      Damage Details / Remarks
                    </label>
                    <textarea
                      rows="2"
                      value={damageRemarks}
                      onChange={(e) => setDamageRemarks(e.target.value)}
                      placeholder="Describe damage on the borrowed item..."
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-slate-50/50 text-slate-800 outline-none focus:bg-white focus:border-indigo-500 leading-relaxed"
                    />
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Remarks card */}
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
                  rows="2"
                  value={remarksDraft}
                  onChange={(e) => setRemarksDraft(e.target.value)}
                  placeholder="Add additional comments or reason..."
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

          {!isSerialized && canReturn && (
            <div className="p-3.5 rounded-xl border border-amber-200 bg-amber-50 text-xs text-amber-900 leading-relaxed">
              Note: Non-serialized consumables (such as cables or connectors) may not be physically
              returnable once installed. Confirm before selecting{' '}
              <strong className="font-semibold">Return Item</strong>.
            </div>
          )}
        </div>

        {/* Footer */}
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
                  disabled={missingReplacementSerial}
                  title={
                    missingReplacementSerial
                      ? 'Enter a replacement serial number first'
                      : undefined
                  }
                  onClick={() => onReturn(buildRowWithRemarks())}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold border rounded-lg transition ${
                    missingReplacementSerial
                      ? 'text-slate-400 bg-slate-100 border-slate-200 cursor-not-allowed'
                      : isDamagedReplacement
                        ? 'text-white bg-amber-600 hover:bg-amber-700 border-amber-600 shadow-2xs cursor-pointer'
                        : 'text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border-emerald-200 cursor-pointer'
                  }`}
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  {isDamagedReplacement ? 'Confirm Replacement Return' : 'Return Item'}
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