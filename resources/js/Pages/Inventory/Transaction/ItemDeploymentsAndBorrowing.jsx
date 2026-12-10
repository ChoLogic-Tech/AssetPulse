import React, { useMemo, useState } from 'react';
import { Head, router, usePage } from '@inertiajs/react';
import AuthenticatedLayout from '@/Layouts/AuthenticatedLayout';
import { ItemDeploymentBorrowingModal } from '@/Components/Modals/ItemDeploymentBorrowingModal';
import { DeploymentRecordDetailsModal } from '@/Components/Modals/DeploymentRecordDetailsModal';
import {
  Repeat,
  Plus,
  Search,
  MapPin,
  Cpu,
  KeyRound,
  Package,
  Eye,
} from 'lucide-react';
import { toast } from 'sonner';

// Badge classes for each record or asset status.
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

// Resolve named routes safely with a fallback URL.
function resolveRouteUrl(name, fallback, params = null) {
  if (typeof window !== 'undefined' && typeof window.route === 'function') {
    try {
      return params !== null ? window.route(name, params) : window.route(name);
    } catch {
      return fallback;
    }
  }
  return fallback;
}

// Format a user object or string into a display name.
function formatUserName(userObj) {
  if (!userObj) return '';
  if (typeof userObj === 'string') return userObj.trim();
  const full = [userObj.fname, userObj.lname].filter(Boolean).join(' ').trim();
  return full || userObj.name || userObj.username || userObj.email || '';
}

// Get audit log entries attached to a record if present.
function getRecordAuditLogs(rec) {
  const candidates = [rec?.audit_logs, rec?.auditLogs, rec?.logs, rec?.activities];
  for (const list of candidates) {
    if (Array.isArray(list) && list.length > 0) {
      return list;
    }
  }
  return [];
}

// Extract the acting user's name from an audit log entry.
function extractAuditActor(log) {
  if (!log || typeof log !== 'object') return '';
  return (
    formatUserName(log.user) ||
    formatUserName(log.actor) ||
    formatUserName(log.causer) ||
    log.user_name ||
    log.actor_name ||
    log.causer_name ||
    ''
  ).trim();
}

// Extract description text from an audit log entry for reference matching.
function extractAuditText(log) {
  if (!log || typeof log !== 'object') return '';
  return String(
    log.description ??
      log.message ??
      log.details ??
      log.remarks ??
      log.action_label ??
      log.action ??
      ''
  ).trim();
}

// Resolve deployed timestamp for non-borrowing deployments from field, matching audit log, or created time.
function resolveRowDeployedAt(rec, auditLogs = []) {
  if (!rec || rec.record_type === 'Borrowing') return null;
  if (rec.deployed_at) return rec.deployed_at;

  if (Array.isArray(auditLogs) && auditLogs.length > 0) {
    const matchedLog = [...auditLogs]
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

    const logDate = matchedLog?.created_at ?? matchedLog?.timestamp ?? null;
    if (logDate) return logDate;
  }

  return rec.created_at ?? null;
}

// Use the latest audit log actor first so cancellations, approvals, and returns show the last processor.
function resolveProcessedByName(rec, fallbackActorName = 'System') {
  const logs = getRecordAuditLogs(rec);
  const refNo = String(rec?.reference_no ?? '').trim().toLowerCase();

  if (logs.length > 0) {
    const matchingLogs = refNo
      ? logs.filter((log) => extractAuditText(log).toLowerCase().includes(refNo))
      : [];
    const pool = matchingLogs.length > 0 ? matchingLogs : logs;

    const ordered = [...pool].sort((a, b) => {
      const idDiff = (Number(b?.id) || 0) - (Number(a?.id) || 0);
      if (idDiff !== 0) return idDiff;
      const timeA = Date.parse(a?.created_at ?? a?.timestamp ?? '') || 0;
      const timeB = Date.parse(b?.created_at ?? b?.timestamp ?? '') || 0;
      return timeB - timeA;
    });

    for (const log of ordered) {
      const actor = extractAuditActor(log);
      if (actor) return actor;
    }
  }

  return (
    rec?.processed_by_name ||
    rec?.cancelled_by_name ||
    rec?.returned_by_name ||
    rec?.approved_by_name ||
    formatUserName(rec?.latest_actor) ||
    formatUserName(rec?.updated_by_user) ||
    formatUserName(rec?.updatedBy) ||
    formatUserName(rec?.deployed_by_user) ||
    formatUserName(rec?.deployedBy) ||
    fallbackActorName
  );
}

// Extract requestor property ID from explicit fields, remarks text, or creator's property on borrow records.
function parseRequestorPropertyId(rec, properties = [], locations = []) {
  if (rec.requestor_property_id !== undefined && rec.requestor_property_id !== null && rec.requestor_property_id !== '') {
    return String(rec.requestor_property_id);
  }
  if (rec.borrowing_property_id !== undefined && rec.borrowing_property_id !== null && rec.borrowing_property_id !== '') {
    return String(rec.borrowing_property_id);
  }
  if (rec.source_property_id !== undefined && rec.source_property_id !== null && rec.source_property_id !== '') {
    return String(rec.source_property_id);
  }

  if (typeof rec.remarks === 'string') {
    const tagMatch = rec.remarks.match(/\[req_prop:(\d+)\]/i);
    if (tagMatch?.[1]) return String(tagMatch[1]);

    const idMatch = rec.remarks.match(/Borrowing Property ID:\s*(\d+)/i);
    if (idMatch?.[1]) return String(idMatch[1]);

    const sentenceMatch = rec.remarks.match(
      /Borrowed\s+from\s+.+?\s+for\s+([^.]+?)\.(?:\s+Notes:|$)/i
    );
    if (sentenceMatch?.[1]) {
      const forName = sentenceMatch[1].trim().toLowerCase();
      const matchedProp = properties.find(
        (p) => String(p.name ?? '').trim().toLowerCase() === forName
      );
      if (matchedProp) return String(matchedProp.id);
    }

    const nameMatch = rec.remarks.match(/\[From\s+(.+?)\s+to\s+([^\]]+)\]/i);
    if (nameMatch?.[2]) {
      const toName = nameMatch[2]
        .replace(/\(Borrowing Property ID:\s*\d+\)/i, '')
        .trim()
        .toLowerCase();
      const matchedProp = properties.find(
        (p) => String(p.name ?? '').trim().toLowerCase() === toName
      );
      if (matchedProp) return String(matchedProp.id);
    }
  }

  if (rec.record_type === 'Borrowing') {
    const creatorPropId =
      rec.deployed_by_user?.property_id ??
      rec.deployedBy?.property_id ??
      null;
    if (
      creatorPropId !== null &&
      creatorPropId !== undefined &&
      String(creatorPropId) !== String(rec.property_id ?? '')
    ) {
      return String(creatorPropId);
    }

    if (rec.location_id !== null && rec.location_id !== undefined) {
      const matchedLoc = locations.find(
        (loc) => String(loc.id) === String(rec.location_id)
      );
      if (
        matchedLoc?.property_id !== null &&
        matchedLoc?.property_id !== undefined &&
        String(matchedLoc.property_id) !== String(rec.property_id ?? '')
      ) {
        return String(matchedLoc.property_id);
      }
    }
  }

  return '';
}

// Build a map of license_id -> license_key from licenseKeysByItem so rows always display the key text.
function buildLicenseKeyMap(licenseKeysByItem) {
  const map = new Map();
  const list = Array.isArray(licenseKeysByItem)
    ? licenseKeysByItem
    : licenseKeysByItem && typeof licenseKeysByItem === 'object'
    ? Object.values(licenseKeysByItem).flat()
    : [];

  for (const lic of list) {
    if (!lic || lic.id === undefined || lic.id === null) continue;
    const keyText = lic.license_key || lic.key || lic.serial_number || `Key #${lic.id}`;
    map.set(String(lic.id), String(keyText));
  }
  return map;
}

// Flatten records into individual item rows for the table.
function normalizeRows(sourceRows = [], properties = [], locations = [], licenseKeyMap = new Map()) {
  const rows = [];

  for (const rec of Array.isArray(sourceRows) ? sourceRows : []) {
    const defaultActor =
      formatUserName(rec.deployed_by_user) ||
      formatUserName(rec.deployedBy) ||
      'System';
    const actorName = resolveProcessedByName(rec, defaultActor);
    const auditLogs = getRecordAuditLogs(rec);
    const deployedAt = resolveRowDeployedAt(rec, auditLogs);

    const locName = rec.location_name || rec.location?.name || 'Unassigned Location';
    const propName = rec.property_name || rec.property?.name || '';
    const requestorPropId = parseRequestorPropertyId(rec, properties, locations);
    const parentStatusLower = String(rec.status ?? '').trim().toLowerCase();
    const isParentCancelled = parentStatusLower === 'cancelled';
    const isParentDeployed = parentStatusLower === 'deployed';
    const isBorrowing = rec.record_type === 'Borrowing';
    const hasActiveDeployment = Boolean(rec.has_active_deployment ?? false);
    const isCurrentlyDeployed = Boolean(rec.is_currently_deployed ?? hasActiveDeployment);
    const activeDeploymentRef = rec.active_deployment_ref ?? null;

    if (Array.isArray(rec.items) && rec.items.length > 0) {
      rec.items.forEach((line, idx) => {
        const unit = line.assetUnit || line.asset_unit || null;
        const lic = line.licenseKey || line.license_key_record || null;
        const itemObj = line.item || null;
        const unitId = line.asset_unit_id || unit?.id || null;
        const serialNo = line.serial_number || unit?.serial_number || null;
        const licenseKeyId = line.license_key_id || lic?.id || null;
        const licenseKeyVal =
          line.license_key ||
          lic?.license_key ||
          lic?.key ||
          (licenseKeyId ? licenseKeyMap.get(String(licenseKeyId)) || null : null);
        const unitStatus =
          line.line_unit_status ??
          line.unit_status ??
          line.asset_status ??
          unit?.status ??
          (isBorrowing ? null : rec.unit_status ?? rec.asset_status) ??
          null;
        const lineHasActiveDeployment = isBorrowing
          ? Boolean(line.line_has_active_deployment ?? line.has_active_deployment ?? false)
          : Boolean(line.has_active_deployment ?? hasActiveDeployment);
        const lineIsCurrentlyDeployed = isBorrowing
          ? Boolean(line.line_is_currently_deployed ?? line.is_currently_deployed ?? lineHasActiveDeployment)
          : Boolean(line.is_currently_deployed ?? lineHasActiveDeployment);
        const lineActiveDeploymentRef = isBorrowing
          ? (line.line_active_deployment_ref ?? line.active_deployment_ref ?? null)
          : (line.active_deployment_ref ?? activeDeploymentRef);
        const lineStatus = isParentCancelled
          ? 'Cancelled'
          : isParentDeployed
            ? 'Deployed'
            : line.status || rec.status;

        rows.push({
          rowKey: `${rec.id ?? rec.deployment_id}-${line.id ?? idx}`,
          id: line.id ?? idx,
          deployment_id: rec.id ?? rec.deployment_id,
          deployment_item_id: line.id ?? null,
          reference_no: rec.reference_no,
          record_type: rec.record_type || 'Deployment',
          status: lineStatus,
          header_status: rec.status,
          unit_status: unitStatus,
          asset_status: unitStatus,
          has_active_deployment: lineHasActiveDeployment,
          is_currently_deployed: lineIsCurrentlyDeployed,
          active_deployment_ref: lineActiveDeploymentRef,
          assigned_to: rec.assigned_to,
          processed_by_name: actorName,
          returned_by_name: rec.returned_by_name ?? null,
          cancelled_by_name: rec.cancelled_by_name ?? null,
          approved_by_name: rec.approved_by_name ?? null,
          deployed_by_name: rec.deployed_by_name ?? actorName,
          property_id: rec.property_id,
          requestor_property_id: requestorPropId,
          source_property_id: rec.source_property_id ?? null,
          target_property_id: rec.target_property_id ?? null,
          property_name: propName,
          location_id: rec.location_id,
          location_name: locName,
          created_at: rec.created_at ?? null,
          deployed_at: deployedAt,
          expected_return_date: rec.expected_return_date,
          returned_at: rec.returned_at,
          remarks: rec.remarks,
          audit_logs: auditLogs,
          item_id: line.item_id || itemObj?.id,
          item_name:
            line.item_name ||
            itemObj?.item_name ||
            (line.item_id ? `Item #${line.item_id}` : 'Item'),
          is_serialized: Boolean(line.is_serialized ?? (serialNo || unitId)),
          is_license_key: Boolean(line.is_license_key || licenseKeyVal || licenseKeyId),
          asset_unit_id: unitId,
          serial_number: serialNo,
          license_key_id: licenseKeyId,
          license_key: licenseKeyVal,
          qty: line.qty ?? line.quantity ?? 1,
          returned_qty: line.returned_qty ?? 0,
          uom_name: line.uom_name || itemObj?.uom_name || 'Unit',
        });
      });
    } else {
      const unit = rec.assetUnit || rec.asset_unit || null;
      const lic = rec.licenseKey || rec.license_key_record || null;
      const unitId = rec.asset_unit_id || unit?.id || null;
      const serialNo = rec.serial_number || unit?.serial_number || null;
      const licenseKeyId = rec.license_key_id || lic?.id || null;
      const licenseKeyVal =
        rec.license_key ||
        lic?.license_key ||
        lic?.key ||
        (licenseKeyId ? licenseKeyMap.get(String(licenseKeyId)) || null : null);
      const unitStatus = rec.unit_status ?? rec.asset_status ?? unit?.status ?? null;

      rows.push({
        rowKey: String(rec.id ?? rec.deployment_id ?? Math.random()),
        id: rec.id,
        deployment_id: rec.deployment_id || rec.id,
        deployment_item_id: rec.deployment_item_id || null,
        reference_no: rec.reference_no,
        record_type: rec.record_type || 'Deployment',
        status: rec.status,
        header_status: rec.status,
        unit_status: unitStatus,
        asset_status: unitStatus,
        has_active_deployment: hasActiveDeployment,
        is_currently_deployed: isCurrentlyDeployed,
        active_deployment_ref: activeDeploymentRef,
        assigned_to: rec.assigned_to,
        processed_by_name: actorName,
        returned_by_name: rec.returned_by_name ?? null,
        cancelled_by_name: rec.cancelled_by_name ?? null,
        approved_by_name: rec.approved_by_name ?? null,
        deployed_by_name: rec.deployed_by_name ?? actorName,
        property_id: rec.property_id,
        requestor_property_id: requestorPropId,
        source_property_id: rec.source_property_id ?? null,
        target_property_id: rec.target_property_id ?? null,
        property_name: propName,
        location_id: rec.location_id,
        location_name: locName,
        created_at: rec.created_at ?? null,
        deployed_at: deployedAt,
        expected_return_date: rec.expected_return_date,
        returned_at: rec.returned_at,
        remarks: rec.remarks,
        audit_logs: auditLogs,
        item_id: rec.item_id,
        item_name:
          rec.item_name ||
          rec.item?.item_name ||
          (rec.item_id ? `Item #${rec.item_id}` : 'Item'),
        is_serialized: Boolean(rec.is_serialized ?? (serialNo || unitId)),
        is_license_key: Boolean(rec.is_license_key ?? (licenseKeyVal || licenseKeyId)),
        asset_unit_id: unitId,
        serial_number: serialNo,
        license_key_id: licenseKeyId,
        license_key: licenseKeyVal,
        qty: rec.qty ?? rec.quantity ?? 1,
        returned_qty: rec.returned_qty ?? 0,
        uom_name: rec.uom_name || 'Unit',
      });
    }
  }

  return rows;
}

// Add location context to "In Property" statuses.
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

export default function ItemDeploymentsAndBorrowing({
  borrowings = [],
  records = [],
  borrowedItems = [],
  items = [],
  propertyInventory = [],
  serializedUnitsByItem = {},
  licenseKeysByItem = {},
  locations = [],
  properties = [],
  userPropertyId = '',
  canSelectAnyProperty = true,
  canCreate = true,
  canDeploy = true,
  canReturnItems = true,
}) {
  const { props: pageProps } = usePage();
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [selectedDetailKey, setSelectedDetailKey] = useState(null);

  const scopedPropertyId = useMemo(() => {
    if (userPropertyId === '' || userPropertyId === null || userPropertyId === undefined) {
      return '';
    }
    return String(userPropertyId);
  }, [userPropertyId]);

  const licenseKeyMap = useMemo(() => buildLicenseKeyMap(licenseKeysByItem), [licenseKeysByItem]);

  const allNormalizedRows = useMemo(() => {
    const rawSource = Array.isArray(records) && records.length > 0 ? records : borrowings;
    return normalizeRows(rawSource, properties, locations, licenseKeyMap);
  }, [records, borrowings, properties, locations, licenseKeyMap]);

  // Always derive the open modal row from the latest normalized rows so status and remarks stay fresh.
  const selectedDetailRow = useMemo(() => {
    if (!selectedDetailKey) return null;
    return allNormalizedRows.find((r) => r.rowKey === selectedDetailKey) ?? null;
  }, [allNormalizedRows, selectedDetailKey]);

  const borrowingByUnitOrSerial = useMemo(() => {
    const byKey = new Map();
    for (const row of allNormalizedRows) {
      if (row.record_type !== 'Borrowing') continue;
      const statusLower = String(row.status ?? '').trim().toLowerCase();
      if (statusLower === 'pending' || statusLower === 'cancelled') continue;

      if (row.asset_unit_id) {
        byKey.set(`unit:${String(row.asset_unit_id)}`, row);
      }
      if (row.serial_number) {
        byKey.set(`serial:${String(row.serial_number).trim().toLowerCase()}`, row);
      }
    }
    return byKey;
  }, [allNormalizedRows]);

  const findLinkedBorrowingRow = (row) => {
    if (!row || row.record_type === 'Borrowing') return null;
    if (row.asset_unit_id) {
      const match = borrowingByUnitOrSerial.get(`unit:${String(row.asset_unit_id)}`);
      if (match) return match;
    }
    if (row.serial_number) {
      const match = borrowingByUnitOrSerial.get(
        `serial:${String(row.serial_number).trim().toLowerCase()}`
      );
      if (match) return match;
    }
    return null;
  };

  const pendingAssetUnitIds = useMemo(() => {
    return allNormalizedRows
      .filter(
        (row) =>
          String(row.status ?? '').trim().toLowerCase() === 'pending' &&
          row.asset_unit_id !== null &&
          row.asset_unit_id !== undefined &&
          row.asset_unit_id !== ''
      )
      .map((row) => row.asset_unit_id);
  }, [allNormalizedRows]);

  const normalizedRows = useMemo(() => {
    if (canSelectAnyProperty || !scopedPropertyId) {
      return allNormalizedRows;
    }

    return allNormalizedRows.filter((row) => {
      const matchesLendingProperty = String(row.property_id ?? '') === scopedPropertyId;
      const matchesRequestorProperty =
        String(row.requestor_property_id ?? '') === scopedPropertyId ||
        String(row.source_property_id ?? '') === scopedPropertyId;

      return matchesLendingProperty || matchesRequestorProperty;
    });
  }, [allNormalizedRows, scopedPropertyId, canSelectAnyProperty]);

  const filteredRecords = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return normalizedRows.filter((row) => {
      const displayStatus = resolveDisplayStatus(row);
      const isBorrowing = row.record_type === 'Borrowing';

      const matchesQuery =
        !q ||
        String(row.reference_no ?? '').toLowerCase().includes(q) ||
        (isBorrowing && String(row.assigned_to ?? '').toLowerCase().includes(q)) ||
        String(row.processed_by_name ?? '').toLowerCase().includes(q) ||
        String(row.item_name ?? '').toLowerCase().includes(q) ||
        String(row.serial_number ?? '').toLowerCase().includes(q) ||
        String(row.license_key ?? '').toLowerCase().includes(q) ||
        String(row.location_name ?? '').toLowerCase().includes(q) ||
        displayStatus.toLowerCase().includes(q);

      const matchesStatus =
        statusFilter === 'all' ? true : displayStatus === statusFilter;

      return matchesQuery && matchesStatus;
    });
  }, [normalizedRows, searchQuery, statusFilter]);

  const stayOrReturnToPage = () => {
    setIsModalOpen(false);
    setSelectedDetailKey(null);
    const indexUrl = resolveRouteUrl('deployments.index', '/deployments');
    const targetPath = new URL(indexUrl, window.location.origin).pathname;
    if (typeof window !== 'undefined' && window.location.pathname !== targetPath) {
      router.visit(indexUrl, { preserveScroll: true });
    }
  };

  const handleOpenCreateModal = () => {
    if (!canCreate || pageProps?.canCreate === false) {
      stayOrReturnToPage();
      return;
    }
    setIsModalOpen(true);
  };

  const handleUpdateRecordStatus = (row, nextStatus, approveQty = null) => {
    if (!canDeploy || pageProps?.canDeploy === false) {
      stayOrReturnToPage();
      return;
    }

    const recordId = row.deployment_id || row.id;
    const lineItemId = row.deployment_item_id || null;
    const isBorrowing = row.record_type === 'Borrowing';
    const url = isBorrowing
      ? resolveRouteUrl('borrowings.update', `/borrowings/${recordId}`, recordId)
      : resolveRouteUrl('deployments.update', `/deployments/${recordId}`, recordId);

    const payload = isBorrowing
      ? {
          status: nextStatus,
          line_item_id: lineItemId,
          ...(approveQty !== null ? { approve_qty: approveQty } : {}),
          location_id: row.location_id ?? null,
          assigned_to: row.assigned_to ?? null,
          expected_return_date: row.expected_return_date ?? null,
          remarks: row.remarks ?? null,
        }
      : {
          property_id: row.property_id ?? null,
          location_id: row.location_id,
          line_item_id: lineItemId,
          ...(approveQty !== null ? { approve_qty: approveQty } : {}),
          assigned_to: null,
          status: nextStatus,
          expected_return_date: null,
          returned_at: row.returned_at ?? null,
          remarks: row.remarks ?? null,
        };

    router.put(url, payload, {
      preserveScroll: true,
      onSuccess: () => {
        setSelectedDetailKey(null);
      },
      onError: (errs) => {
        const firstError = errs ? Object.values(errs).flat()[0] : null;
        if (firstError) {
          toast.error(firstError);
        }
        if (errs?.permission || errs?.authorization) {
          stayOrReturnToPage();
        }
      },
    });
  };

  const handleDeploy = (row, approveQty = null) => {
    const isBorrowing = row.record_type === 'Borrowing';
    handleUpdateRecordStatus(row, isBorrowing ? 'Borrowed' : 'Deployed', approveQty);
  };

  const handleCancel = (row) => {
    handleUpdateRecordStatus(row, 'Cancelled');
  };

  const handleReturn = (row) => {
    if (!canReturnItems || pageProps?.canReturnItems === false) {
      stayOrReturnToPage();
      return;
    }

    const targetRow = row;
    const recordId = targetRow.deployment_id || targetRow.id;
    const isBorrowing = targetRow.record_type === 'Borrowing';

    const url = isBorrowing
      ? resolveRouteUrl('borrowings.return', `/borrowings/${recordId}/return`, recordId)
      : resolveRouteUrl('deployments.return', `/deployments/${recordId}/return`, recordId);

    const remainingQty = Math.max(
      1,
      Number(targetRow.qty ?? 1) - Number(targetRow.returned_qty ?? 0)
    );
    const lineItemId = targetRow.deployment_item_id || null;
    const payload = {
      ...(targetRow.remarks !== undefined ? { remarks: targetRow.remarks } : {}),
      ...(targetRow.return_condition !== undefined
        ? { return_condition: targetRow.return_condition }
        : {}),
      ...(targetRow.damage_remarks !== undefined
        ? { damage_remarks: targetRow.damage_remarks }
        : {}),
      ...(targetRow.replacement_serial_number !== undefined
        ? { replacement_serial_number: targetRow.replacement_serial_number }
        : {}),
      ...(targetRow.replacement_qty !== undefined
        ? { replacement_qty: targetRow.replacement_qty }
        : {}),
      ...(lineItemId
        ? {
            items: [
              {
                id: lineItemId,
                return_qty: remainingQty,
              },
            ],
          }
        : {}),
    };

    router.post(url, payload, {
      preserveScroll: true,
      onSuccess: () => {
        setSelectedDetailKey(null);
      },
      onError: (errs) => {
        const firstError = errs ? Object.values(errs).flat()[0] : null;
        if (firstError) {
          toast.error(firstError);
        }
        if (errs?.permission || errs?.authorization) {
          stayOrReturnToPage();
        }
      },
    });
  };
  return (
    
    <AuthenticatedLayout pageTitle={['Inventory', 'Item Deployment & Borrowing']}>
      <Head title="Item Deployment & Borrowing" />

      <div className="p-6 space-y-6 bg-slate-50 min-h-screen">
        {/* Page header and create button */}
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div className="flex items-start gap-3">
            <span className="p-2.5 rounded-xl bg-indigo-50 text-indigo-600 border border-indigo-200/70 shrink-0">
              <Repeat className="w-6 h-6" />
            </span>
            <div>
              <h1 className="text-xl font-bold text-slate-800">Item Deployment &amp; Borrowing</h1>
              <p className="text-sm text-slate-500">
                Deploy serialized assets to locations or issue non-serialized items and track returns.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleOpenCreateModal}
            className="inline-flex items-center justify-center gap-2 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-medium text-sm rounded-lg shadow-sm transition cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            New Deployment / Borrow
          </button>
        </div>

        {/* Search input and status filter */}
        <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-col sm:flex-row gap-3 justify-between items-center shadow-sm">
          <div className="relative w-full sm:w-80">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search ref, borrower, user, item, serial, key, or location..."
              className="w-full pl-9 pr-4 py-2 text-sm border border-slate-200 rounded-lg outline-none focus:border-indigo-600 focus:ring-2 focus:ring-indigo-500/20"
            />
          </div>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="w-full sm:w-auto px-3 py-2 text-sm border border-slate-200 rounded-lg text-slate-700 bg-white outline-none focus:border-indigo-600"
          >
            <option value="all">All Statuses</option>
            <option value="Pending">Pending</option>
            <option value="Approved">Approved</option>
            <option value="In Property (Available)">In Property (Available)</option>
            <option value="In Property (In Use)">In Property (In Use)</option>
            <option value="Deployed">Deployed</option>
            <option value="Borrowed">Borrowed</option>
            <option value="Partially Returned">Partially Returned</option>
            <option value="Returned">Returned</option>
            <option value="Damage">Damage</option>
            <option value="Cancelled">Cancelled</option>
          </select>
        </div>

        {/* Deployment and borrowing records table */}
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-gradient-to-r from-slate-100 via-indigo-50/40 to-slate-100 text-slate-600 uppercase text-xs font-semibold tracking-wider border-b border-slate-200">
                <tr>
                  <th className="py-3.5 px-4">Item &amp; Tracking</th>
                  <th className="py-3.5 px-4">Type &amp; Borrower</th>
                  <th className="py-3.5 px-4">Processed By (User)</th>
                  <th className="py-3.5 px-4">Location</th>
                  <th className="py-3.5 px-4">Qty</th>
                  <th className="py-3.5 px-4">Status</th>
                  <th className="py-3.5 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-slate-700">
                {filteredRecords.length > 0 ? (
                  filteredRecords.map((row) => {
                    const isSerialized = Boolean(row.is_serialized);
                    const isLicenseKey = Boolean(row.is_license_key);
                    const isBorrowing = row.record_type === 'Borrowing';
                    const displayStatus = resolveDisplayStatus(row);
                    const badgeStyle =
                      STATUS_BADGE_STYLES[displayStatus] ||
                      'bg-slate-100 text-slate-700 border-slate-200';

                    return (
                      <tr key={row.rowKey} className="hover:bg-indigo-50/25 transition">
                        <td className="py-3.5 px-4">
                          <div className="font-semibold text-slate-900">{row.item_name}</div>
                          <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500 mt-1">
                            {isSerialized ? (
                              <>
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-indigo-50 border border-indigo-200/80 font-semibold text-[11px] text-indigo-700">
                                  <Cpu className="w-3 h-3" />
                                  Serialized
                                </span>
                                <span className="font-mono text-xs text-slate-700">
                                  {row.serial_number || `Unit #${row.asset_unit_id}`}
                                </span>
                              </>
                            ) : isLicenseKey ? (
                              <>
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-violet-50 border border-violet-200/80 font-semibold text-[11px] text-violet-700">
                                  <KeyRound className="w-3 h-3" />
                                  License Key
                                </span>
                                <span className="font-mono text-xs text-slate-700">
                                  {row.license_key || `Key #${row.license_key_id}`}
                                </span>
                              </>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200/80 font-medium text-[11px] text-slate-600">
                                <Package className="w-3 h-3" />
                                Non-Serialized
                              </span>
                            )}
                          </div>
                        </td>

                        <td className="py-3.5 px-4 text-xs">
                          <div className="font-semibold text-slate-800">
                            {row.record_type || 'Deployment'}
                          </div>
                          {isBorrowing && (
                            <div className="text-slate-700 mt-0.5">
                              <span className="text-slate-400">Borrower:</span>{' '}
                              <span className="font-medium">{row.assigned_to || '—'}</span>
                            </div>
                          )}
                          {row.reference_no && (
                            <div className="font-mono text-[11px] text-slate-400 mt-0.5">
                              {row.reference_no}
                            </div>
                          )}
                        </td>

                        <td className="py-3.5 px-4 text-xs">
                          <div className="font-medium text-slate-800">
                            {row.processed_by_name}
                          </div>
                          <div className="text-[11px] text-slate-400 mt-0.5">
                            {isBorrowing ? 'Borrow Transaction User' : 'Deployed by User'}
                          </div>
                        </td>

                        <td className="py-3.5 px-4 text-xs">
                          <span className="inline-flex items-center gap-1.5 font-medium text-slate-700">
                            <MapPin className="w-3.5 h-3.5 text-sky-600 shrink-0" />
                            {row.location_name}
                          </span>
                        </td>

                        <td className="py-3.5 px-4 font-mono text-xs font-semibold text-slate-800">
                          {row.qty} {row.uom_name}
                        </td>

                        <td className="py-3.5 px-4">
                          <span
                            className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold border ${badgeStyle}`}
                          >
                            {displayStatus}
                          </span>
                        </td>

                        <td className="py-3.5 px-4 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => setSelectedDetailKey(row.rowKey)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-indigo-50 hover:text-indigo-700 hover:border-indigo-200 border border-slate-200 rounded-lg shadow-2xs transition cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5 text-indigo-600" />
                            View Details
                          </button>
                        </td>
                      </tr>
                    );
                  })
                ) : (
                  <tr>
                    <td colSpan="7" className="py-8 text-center text-slate-400 text-sm">
                      No deployments or borrow records found.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        <ItemDeploymentBorrowingModal
          isOpen={isModalOpen}
          onClose={() => setIsModalOpen(false)}
          items={items}
          propertyInventory={propertyInventory}
          serializedUnitsByItem={serializedUnitsByItem}
          licenseKeysByItem={licenseKeysByItem}
          pendingAssetUnitIds={pendingAssetUnitIds}
          locations={locations}
          properties={properties}
          records={records}
          borrowings={borrowings}
          borrowedItems={borrowedItems}
          userPropertyId={userPropertyId}
          canSelectAnyProperty={canSelectAnyProperty}
          onPermissionDenied={() => {
            stayOrReturnToPage();
          }}
        />

        <DeploymentRecordDetailsModal
          row={selectedDetailRow}
          onClose={() => setSelectedDetailKey(null)}
          properties={properties}
          scopedPropertyId={scopedPropertyId}
          canSelectAnyProperty={canSelectAnyProperty}
          findLinkedBorrowingRow={findLinkedBorrowingRow}
          onDeploy={handleDeploy}
          onCancel={handleCancel}
          onReturn={handleReturn}
        />
      </div>
    </AuthenticatedLayout>
  );
}