import React, { useEffect, useMemo, useRef, useState } from 'react';
import { router, usePage } from '@inertiajs/react';
import { ArrowLeftRight, Check, ChevronDown, Plus, Search, X } from 'lucide-react';
import { toast } from 'sonner';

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

// Include license_key_id on each line while keeping existing item_id, asset_unit_id, and qty fields.
function createEmptyLine() {
  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    item_id: '',
    asset_unit_id: '',
    license_key_id: '',
    qty: 1,
  };
}

function generateReferenceNo(recordType) {
  const prefix = recordType === 'Borrowing' ? 'BRW' : 'DEP';
  const now = new Date();
  const ymd = [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0'),
  ].join('');
  const rand = Math.floor(1000 + Math.random() * 9000);
  return `${prefix}-${ymd}-${rand}`;
}

function formatUserFullName(user) {
  if (!user) return '';
  const full = [user.fname, user.lname].filter(Boolean).join(' ').trim();
  return full || user.name || user.username || '';
}

function getUnitPropertyId(unit) {
  return (
    unit?.property_id ??
    unit?.current_property_id ??
    unit?.custody_property_id ??
    unit?.property?.id ??
    ''
  );
}

// Check if an item uses license keys instead of plain quantity or hardware serials.
function isLicenseKeyItem(item) {
  return Boolean(
    item?.is_license ||
      item?.is_licensed ||
      item?.has_license_key ||
      item?.track_license_key ||
      String(item?.tracking_type ?? '').trim().toLowerCase() === 'license' ||
      String(item?.tracking_type ?? '').trim().toLowerCase() === 'license_key'
  );
}

// Format local YYYY-MM-DD so date comparisons match the user's calendar day.
function toLocalDateString(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

// Check if a license is expired by explicit status or a past renewal/expiration date while keeping Expiring Soon allowed.
function isExpiredLicense(lic) {
  const normalized = String(lic?.status ?? '').trim().toLowerCase();
  if (normalized === 'expired') {
    return true;
  }

  const rawDate = lic?.renewal_date ?? lic?.expiration_date ?? null;
  if (rawDate) {
    const datePart = String(rawDate).slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(datePart) && datePart < toLocalDateString()) {
      return true;
    }
  }

  return false;
}

// Parse used/total seat counts from numeric fields or a "used/total seats" label.
function parseLicenseSeatCounts(lic) {
  if (!lic) return { used: null, total: null };

  const rawTotal =
    lic.total_seats ??
    lic.seats_total ??
    lic.seats ??
    lic.max_seats ??
    lic.seat_limit ??
    null;
  const rawUsed =
    lic.used_seats ??
    lic.seats_used ??
    lic.assigned_seats ??
    lic.active_seats ??
    null;

  let total = rawTotal !== null && rawTotal !== undefined && rawTotal !== '' ? Number(rawTotal) : null;
  let used = rawUsed !== null && rawUsed !== undefined && rawUsed !== '' ? Number(rawUsed) : null;

  if ((total === null || !Number.isFinite(total) || total <= 0) && lic?.seats_label) {
    const match = String(lic.seats_label).match(/(\d+)\s*\/\s*(\d+)/);
    if (match) {
      used = Number(match[1]);
      total = Number(match[2]);
    }
  }

  if (total === null || !Number.isFinite(total) || total <= 0) {
    return { used: null, total: null };
  }

  return {
    used: used !== null && Number.isFinite(used) ? Math.max(0, used) : 0,
    total,
  };
}

// Check if all seats on a license key are already occupied (e.g. 2/2 seats), even when Active or Expiring Soon.
function isLicenseSeatsFull(lic) {
  const { used, total } = parseLicenseSeatCounts(lic);
  if (total === null || total <= 0) return false;
  return (used ?? 0) >= total;
}

// Check if a license is in a non-selectable state (expired, full seats, or inactive/deployed).
function isUnavailableLicense(lic) {
  if (!lic) return true;
  if (isExpiredLicense(lic)) return true;
  if (isLicenseSeatsFull(lic)) return true;

  const normalized = String(lic?.status ?? '').trim().toLowerCase();
  return [
    'disposed',
    'lost',
    'revoked',
    'cancelled',
    'canceled',
    'suspended',
    'deployed',
  ].includes(normalized);
}

function getLicenseStatusTone(status) {
  const normalized = String(status ?? '').trim().toLowerCase();
  if (normalized === 'active' || normalized === 'available') return 'active';
  if (normalized.includes('expiring soon') || normalized.startsWith('suspend')) return 'suspend';
  if (normalized.startsWith('expir') || normalized === 'revoked') return 'expired';
  return 'default';
}

function formatLicenseSeatsText(lic) {
  if (lic?.seats_label) return String(lic.seats_label);

  const { used, total } = parseLicenseSeatCounts(lic);
  if (used !== null && total !== null) {
    return `${used}/${total} seats`;
  }
  return '';
}

function isBorrowedUnitStatus(unit) {
  const status = String(unit?.status ?? '').trim().toLowerCase();
  const displayState = String(unit?.display_state ?? '').trim().toLowerCase();
  return (
    status.startsWith('borrowed') ||
    status.includes('borrowed') ||
    displayState.startsWith('borrowed') ||
    displayState.includes('borrowed')
  );
}

function isUnavailableOrDamagedUnit(unit) {
  if (isBorrowedUnitStatus(unit)) return false;
  const status = String(unit?.status ?? '').trim().toLowerCase();
  const displayState = String(unit?.display_state ?? '').trim().toLowerCase();
  const combined = `${status} ${displayState}`;
  return (
    status === 'disposed' ||
    status === 'lost' ||
    status === 'deployed' ||
    combined.includes('defect') ||
    combined.includes('damag')
  );
}

function isActiveBorrowRecord(rec) {
  const recType = String(rec?.record_type ?? rec?.type ?? '').trim().toLowerCase();
  const refNo = String(rec?.reference_no ?? '').trim().toUpperCase();
  const isBorrow = recType === 'borrowing' || recType === 'borrow' || refNo.startsWith('BRW-');
  if (!isBorrow) return false;

  const status = String(rec?.status ?? '').trim().toLowerCase();
  if (
    status.includes('return') ||
    status.includes('cancel') ||
    status.includes('reject') ||
    status.includes('declin') ||
    status.includes('pending')
  ) {
    return false;
  }
  return true;
}

function extractBorrowingPropertyIdFromRemarks(remarks, properties = []) {
  if (typeof remarks !== 'string' || !remarks.trim()) return '';
  const idMatch = remarks.match(/Borrowing Property ID:\s*(\d+)/i);
  if (idMatch?.[1]) return String(idMatch[1]);

  const nameMatch = remarks.match(/\[From\s+(.+?)\s+to\s+([^\]]+)\]/i);
  if (nameMatch?.[2]) {
    const toName = nameMatch[2]
      .replace(/\(Borrowing Property ID:\s*\d+\)/i, '')
      .trim()
      .toLowerCase();
    const matched = (Array.isArray(properties) ? properties : []).find(
      (p) => String(p.name ?? '').trim().toLowerCase() === toName
    );
    if (matched) return String(matched.id);
  }
  return '';
}

function SearchableSelect({
  options = [],
  value = '',
  onChange,
  placeholder = 'Select an option...',
  searchPlaceholder = 'Type to search...',
  emptyText = 'No matching options found.',
  mono = false,
  disabled = false,
  accent = 'indigo',
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [menuStyle, setMenuStyle] = useState(null);
  const triggerRef = useRef(null);
  const menuRef = useRef(null);
  const searchInputRef = useRef(null);

  const isSky = accent === 'sky';
  const focusClasses = isSky
    ? 'border-sky-500 ring-2 ring-sky-500/15'
    : 'border-indigo-500 ring-2 ring-indigo-500/15';
  const selectedRowClasses = isSky
    ? 'bg-sky-50/90 text-sky-900'
    : 'bg-indigo-50/90 text-indigo-900';
  const checkIconClasses = isSky ? 'text-sky-600' : 'text-indigo-600';

  const selectedOption = useMemo(
    () => options.find((opt) => String(opt.value) === String(value)) || null,
    [options, value]
  );

  const filteredOptions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter((opt) => {
      const label = String(opt.label ?? '').toLowerCase();
      const sublabel = String(opt.sublabel ?? '').toLowerCase();
      const availabilityText = String(opt.availabilityText ?? '').toLowerCase();
      return label.includes(q) || sublabel.includes(q) || availabilityText.includes(q);
    });
  }, [options, query]);

  const updatePosition = () => {
    if (!triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    const viewportHeight = window.innerHeight || 800;
    const viewportWidth = window.innerWidth || 1024;
    const desiredMaxHeight = 250;
    const spaceBelow = viewportHeight - rect.bottom - 12;
    const spaceAbove = rect.top - 12;
    const openUpward = spaceBelow < 180 && spaceAbove > spaceBelow;
    const maxHeight = Math.max(
      120,
      Math.min(desiredMaxHeight, openUpward ? spaceAbove - 52 : spaceBelow - 52)
    );

    const width = Math.min(rect.width, viewportWidth - 24);
    const left = Math.min(Math.max(12, rect.left), Math.max(12, viewportWidth - width - 12));

    setMenuStyle({
      position: 'fixed',
      left: `${left}px`,
      width: `${width}px`,
      ...(openUpward
        ? { bottom: `${viewportHeight - rect.top + 6}px` }
        : { top: `${rect.bottom + 6}px` }),
      maxHeight: `${maxHeight}px`,
      zIndex: 70,
    });
  };

  useEffect(() => {
    if (!open) {
      setQuery('');
      setMenuStyle(null);
      return;
    }

    updatePosition();
    const focusTimer = setTimeout(() => {
      searchInputRef.current?.focus();
    }, 10);

    const handleReposition = () => updatePosition();
    const handleClickOutside = (event) => {
      const clickedTrigger = triggerRef.current?.contains(event.target);
      const clickedMenu = menuRef.current?.contains(event.target);
      if (!clickedTrigger && !clickedMenu) {
        setOpen(false);
      }
    };
    const handleEscape = (event) => {
      if (event.key === 'Escape') setOpen(false);
    };

    window.addEventListener('resize', handleReposition);
    window.addEventListener('scroll', handleReposition, true);
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleEscape);

    return () => {
      clearTimeout(focusTimer);
      window.removeEventListener('resize', handleReposition);
      window.removeEventListener('scroll', handleReposition, true);
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [open]);

  return (
    <div ref={triggerRef} className="relative">
      <button
        type="button"
        disabled={disabled}
        onClick={() => !disabled && setOpen((prev) => !prev)}
        className={`w-full px-3 py-2 text-sm border rounded-lg bg-white text-left flex items-center justify-between gap-2 transition outline-none ${
          open ? focusClasses : 'border-slate-200 hover:border-slate-300'
        } ${disabled ? 'bg-slate-100/90 text-slate-500 cursor-not-allowed' : 'cursor-pointer'}`}
      >
        <span
          className={`truncate ${
            selectedOption
              ? `text-slate-900 ${mono ? 'font-mono text-xs sm:text-sm' : ''}`
              : 'text-slate-400'
          }`}
        >
          {selectedOption ? selectedOption.label : placeholder}
        </span>

        <div className="flex items-center gap-1 shrink-0">
          {selectedOption && !disabled && (
            <span
              role="button"
              tabIndex={-1}
              onClick={(e) => {
                e.stopPropagation();
                onChange('');
              }}
              className="p-0.5 text-slate-400 hover:text-slate-700 rounded"
              title="Clear selection"
            >
              <X className="w-3.5 h-3.5" />
            </span>
          )}
          <ChevronDown
            className={`w-4 h-4 text-slate-400 transition-transform ${open ? 'rotate-180' : ''}`}
          />
        </div>
      </button>

      {open && menuStyle && (
        <div
          ref={menuRef}
          style={menuStyle}
          className="bg-white border border-slate-200 rounded-xl shadow-2xl flex flex-col overflow-hidden"
        >
          <div className="p-2 border-b border-slate-100 bg-slate-50/90 shrink-0">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                ref={searchInputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={searchPlaceholder}
                className={`w-full pl-8 pr-2.5 py-1.5 text-xs sm:text-sm bg-white border border-slate-200 rounded-lg text-slate-900 outline-none ${
                  isSky ? 'focus:border-sky-500' : 'focus:border-indigo-500'
                }`}
              />
            </div>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
            {filteredOptions.length > 0 ? (
              filteredOptions.map((opt) => {
                const isSelected = String(opt.value) === String(value);
                const availCount = Number(opt.availableCount ?? opt.availableQty ?? 0);
                const borrowedCount = Number(opt.borrowedCount ?? 0);
                const isBorrowedTone = opt.tone === 'borrowed';
                const statusColorClass =
                  opt.statusTone === 'active'
                    ? 'text-emerald-700 font-semibold'
                    : opt.statusTone === 'suspend'
                    ? 'text-amber-700 font-semibold'
                    : opt.statusTone === 'expired'
                    ? 'text-rose-700 font-semibold'
                    : isBorrowedTone
                    ? 'text-sky-600 font-medium'
                    : 'text-slate-500';

                return (
                  <button
                    key={String(opt.value)}
                    type="button"
                    onClick={() => {
                      onChange(String(opt.value));
                      setOpen(false);
                    }}
                    className={`w-full px-3 py-2 text-left text-xs sm:text-sm flex items-center justify-between gap-2 transition cursor-pointer ${
                      isSelected ? selectedRowClasses : 'text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className={`truncate text-slate-900 ${mono ? 'font-mono' : ''}`}>
                        {opt.label}
                      </div>

                      {(opt.sublabel || availCount > 0 || borrowedCount > 0) && (
                        <div className="text-[11px] text-slate-400 truncate mt-0.5 flex flex-wrap items-center gap-x-1.5">
                          {opt.sublabel && (
                            <span className={statusColorClass}>
                              {opt.sublabel}
                            </span>
                          )}
                          {opt.sublabel && (availCount > 0 || borrowedCount > 0) && <span>•</span>}
                          {availCount > 0 && (
                            <span className="text-emerald-600 font-medium">
                              {opt.availableLabel || `Available: ${availCount}`}
                            </span>
                          )}
                          {availCount > 0 && borrowedCount > 0 && <span>•</span>}
                          {borrowedCount > 0 && (
                            <span className="text-sky-600 font-medium">
                              {opt.borrowedLabel || `Borrowed: ${borrowedCount}`}
                            </span>
                          )}
                        </div>
                      )}
                    </div>

                    {isSelected && <Check className={`w-4 h-4 shrink-0 ${checkIconClasses}`} />}
                  </button>
                );
              })
            ) : (
              <div className="px-3 py-4 text-center text-xs text-slate-400">{emptyText}</div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export function ItemDeploymentBorrowingModal({
  isOpen,
  onClose,
  items = [],
  propertyInventory = [],
  serializedUnitsByItem = {},
  licenseKeysByItem = {},
  pendingAssetUnitIds = [],
  locations = [],
  properties = [],
  records = [],
  borrowings = [],
  borrowedItems = [],
  userPropertyId = '',
  canSelectAnyProperty = true,
  onPermissionDenied,
}) {
  const { auth } = usePage().props;

  const currentUserFullName = useMemo(
    () => formatUserFullName(auth?.user),
    [auth?.user]
  );

  const defaultPropertyId = useMemo(
    () => (userPropertyId !== '' && userPropertyId !== null ? String(userPropertyId) : ''),
    [userPropertyId]
  );

  const pendingUnitSet = useMemo(
    () =>
      new Set(
        (Array.isArray(pendingAssetUnitIds) ? pendingAssetUnitIds : []).map((id) => String(id))
      ),
    [pendingAssetUnitIds]
  );

  const [recordType, setRecordType] = useState('Deployment');
  const [submitMode, setSubmitMode] = useState('deploy_now');
  const [assignedTo, setAssignedTo] = useState('');
  const [propertyId, setPropertyId] = useState(defaultPropertyId);
  const [targetBorrowPropertyId, setTargetBorrowPropertyId] = useState('');
  const [locationId, setLocationId] = useState('');
  const [expectedReturnDate, setExpectedReturnDate] = useState('');
  const [remarks, setRemarks] = useState('');
  const [lines, setLines] = useState([createEmptyLine()]);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setRecordType('Deployment');
    setSubmitMode('deploy_now');
    setAssignedTo(currentUserFullName);
    setPropertyId(defaultPropertyId);
    setTargetBorrowPropertyId('');
    setLocationId('');
    setExpectedReturnDate('');
    setRemarks('');
    setLines([createEmptyLine()]);
    setSubmitting(false);
  }, [isOpen, defaultPropertyId, currentUserFullName]);

  const isBorrowing = recordType === 'Borrowing';
  const accent = isBorrowing ? 'sky' : 'indigo';
  const activeStockPropertyId = isBorrowing ? targetBorrowPropertyId : propertyId;

  const sourcePropertyOptions = useMemo(
    () =>
      (Array.isArray(properties) ? properties : []).map((prop) => ({
        value: String(prop.id),
        label: prop.name,
      })),
    [properties]
  );

  const targetBorrowPropertyOptions = useMemo(
    () =>
      (Array.isArray(properties) ? properties : [])
        .filter((prop) => !propertyId || String(prop.id) !== String(propertyId))
        .map((prop) => ({
          value: String(prop.id),
          label: prop.name,
        })),
    [properties, propertyId]
  );

  const scopedLocations = useMemo(() => {
    const list = Array.isArray(locations) ? locations : [];
    if (!propertyId) {
      return list.filter((loc) => loc.property_id === null || loc.property_id === undefined);
    }
    const filtered = list.filter((loc) => String(loc.property_id) === String(propertyId));
    return filtered.length > 0 ? filtered : list;
  }, [locations, propertyId]);

  const scopedLocationIdSet = useMemo(
    () => new Set(scopedLocations.map((loc) => String(loc.id))),
    [scopedLocations]
  );

  const locationOptions = useMemo(
    () =>
      scopedLocations.map((loc) => ({
        value: String(loc.id),
        label: loc.name,
      })),
    [scopedLocations]
  );

  const activePropertyName = useMemo(() => {
    if (!activeStockPropertyId) return 'Main Warehouse';
    return (
      (Array.isArray(properties) ? properties : []).find(
        (p) => String(p.id) === String(activeStockPropertyId)
      )?.name || 'Selected Property'
    );
  }, [activeStockPropertyId, properties]);

  const allSerializedUnits = useMemo(() => {
    if (Array.isArray(serializedUnitsByItem)) {
      return serializedUnitsByItem;
    }
    if (serializedUnitsByItem && typeof serializedUnitsByItem === 'object') {
      return Object.entries(serializedUnitsByItem).flatMap(([key, list]) =>
        (Array.isArray(list) ? list : []).map((unit) => ({
          ...unit,
          item_id: unit.item_id ?? unit.item?.id ?? key,
        }))
      );
    }
    return [];
  }, [serializedUnitsByItem]);

  // Flatten license keys grouped by item_id or provided as an array.
  const allLicenseKeys = useMemo(() => {
    if (Array.isArray(licenseKeysByItem)) {
      return licenseKeysByItem;
    }
    if (licenseKeysByItem && typeof licenseKeysByItem === 'object') {
      return Object.entries(licenseKeysByItem).flatMap(([key, list]) =>
        (Array.isArray(list) ? list : []).map((lic) => ({
          ...lic,
          item_id: lic.item_id ?? lic.item?.id ?? key,
        }))
      );
    }
    return [];
  }, [licenseKeysByItem]);

  const borrowedContext = useMemo(() => {
    const borrowedUnitIdSet = new Set();
    const borrowedSerialSet = new Set();
    const borrowedNonSerializedByItem = new Map();

    if (!activeStockPropertyId) {
      return { borrowedUnitIdSet, borrowedSerialSet, borrowedNonSerializedByItem };
    }

    const addBorrowedQty = (itemId, qty) => {
      if (!itemId || qty <= 0) return;
      const key = String(itemId);
      borrowedNonSerializedByItem.set(key, (borrowedNonSerializedByItem.get(key) ?? 0) + qty);
    };

    if (Array.isArray(borrowedItems)) {
      for (const row of borrowedItems) {
        const bPropId = String(
          row.borrowing_property_id ??
            row.requestor_property_id ??
            row.source_property_id ??
            row.property_id ??
            ''
        );
        const locMatches = row.location_id && scopedLocationIdSet.has(String(row.location_id));
        if (bPropId === String(activeStockPropertyId) || locMatches) {
          if (row.asset_unit_id) borrowedUnitIdSet.add(String(row.asset_unit_id));
          if (row.serial_number) {
            borrowedSerialSet.add(String(row.serial_number).trim().toLowerCase());
          }
          const remaining = Math.max(
            0,
            Number(row.remaining_qty ?? row.qty ?? row.quantity ?? 0) -
              Number(row.returned_qty ?? 0)
          );
          if (!row.asset_unit_id && remaining > 0) {
            addBorrowedQty(row.item_id ?? row.item?.id, remaining);
          }
        }
      }
    }

    const combinedRecords = [
      ...(Array.isArray(records) ? records : []),
      ...(Array.isArray(borrowings) ? borrowings : []),
    ];

    for (const rec of combinedRecords) {
      if (!isActiveBorrowRecord(rec)) continue;

      const bPropId = String(
        rec?.borrowing_property_id ??
          rec?.requestor_property_id ??
          extractBorrowingPropertyIdFromRemarks(rec?.remarks, properties) ??
          rec?.property_id ??
          ''
      );
      const locMatches = rec?.location_id && scopedLocationIdSet.has(String(rec.location_id));
      if (bPropId !== String(activeStockPropertyId) && !locMatches) continue;

      const lineList = Array.isArray(rec?.items)
        ? rec.items
        : rec?.item_id || rec?.asset_unit_id
        ? [rec]
        : [];

      for (const line of lineList) {
        if (line?.asset_unit_id) borrowedUnitIdSet.add(String(line.asset_unit_id));
        if (line?.asset_unit?.id) borrowedUnitIdSet.add(String(line.asset_unit.id));
        const serial = line?.serial_number ?? line?.asset_unit?.serial_number;
        if (serial) borrowedSerialSet.add(String(serial).trim().toLowerCase());

        if (!line?.asset_unit_id && !line?.asset_unit?.id) {
          const remaining = Math.max(
            0,
            Number(line?.quantity ?? line?.qty ?? 0) - Number(line?.returned_qty ?? 0)
          );
          if (remaining > 0) {
            addBorrowedQty(line?.item_id ?? line?.item?.id ?? rec?.item_id, remaining);
          }
        }
      }
    }

    return { borrowedUnitIdSet, borrowedSerialSet, borrowedNonSerializedByItem };
  }, [activeStockPropertyId, borrowedItems, records, borrowings, properties, scopedLocationIdSet]);

  const isUnitBorrowedForProperty = (unit) => {
    if (isBorrowedUnitStatus(unit)) return true;
    if (unit?.id && borrowedContext.borrowedUnitIdSet.has(String(unit.id))) return true;
    const serial = String(unit?.serial_number ?? '').trim().toLowerCase();
    return Boolean(serial && borrowedContext.borrowedSerialSet.has(serial));
  };

  const propertyItemSummaryById = useMemo(() => {
    const map = new Map();
    if (!activeStockPropertyId) return map;

    const ensureEntry = (itemId) => {
      const key = String(itemId);
      if (!map.has(key)) {
        map.set(key, {
          inventoryQty: 0,
          availableUnitCount: 0,
          availableLicenseCount: 0,
          borrowedUnitCount: 0,
          borrowedNonSerializedQty: 0,
          totalCount: 0,
        });
      }
      return map.get(key);
    };

    if (Array.isArray(propertyInventory)) {
      for (const row of propertyInventory) {
        if (String(row.property_id) === String(activeStockPropertyId)) {
          const key = String(row.item_id ?? row.item?.id ?? '');
          if (!key) continue;
          const qty = Math.max(0, Number(row.qty ?? row.quantity ?? 0));
          ensureEntry(key).inventoryQty += qty;
        }
      }
    }

    for (const unit of allSerializedUnits) {
      if (pendingUnitSet.has(String(unit.id))) continue;
      const key = String(unit.item_id ?? unit.item?.id ?? '');
      if (!key) continue;

      const status = String(unit.status ?? '').trim().toLowerCase();
      if (status === 'disposed' || status === 'lost') continue;

      const borrowed = isUnitBorrowedForProperty(unit);
      const damagedOrUnavailable = isUnavailableOrDamagedUnit(unit);
      const unitPropId = String(getUnitPropertyId(unit));
      const sameProp = unitPropId === String(activeStockPropertyId);
      const inPropertyLocation =
        borrowed && unit.location_id && scopedLocationIdSet.has(String(unit.location_id));

      if (!sameProp && !inPropertyLocation) continue;

      const entry = ensureEntry(key);
      if (borrowed) {
        entry.borrowedUnitCount += 1;
      } else if (sameProp && !damagedOrUnavailable) {
        entry.availableUnitCount += 1;
      }
    }

    // Count available license keys for deployments, but never for borrowing.
    if (!isBorrowing) {
      for (const lic of allLicenseKeys) {
        const key = String(lic.item_id ?? lic.item?.id ?? '');
        if (!key) continue;

        const statusLower = String(lic.status ?? '').trim().toLowerCase();
        if (isUnavailableLicense(lic) || statusLower.includes('borrowed')) {
          continue;
        }

        const licPropId = String(getUnitPropertyId(lic));
        if ((!licPropId || licPropId === String(activeStockPropertyId)) && !lic.location_id) {
          ensureEntry(key).availableLicenseCount += 1;
        }
      }
    }

    for (const [key, bQty] of borrowedContext.borrowedNonSerializedByItem.entries()) {
      ensureEntry(key).borrowedNonSerializedQty += bQty;
    }

    for (const entry of map.values()) {
      entry.totalCount =
        entry.inventoryQty +
        entry.availableUnitCount +
        entry.availableLicenseCount +
        entry.borrowedUnitCount +
        entry.borrowedNonSerializedQty;
    }

    return map;
  }, [
    propertyInventory,
    allSerializedUnits,
    allLicenseKeys,
    borrowedContext,
    activeStockPropertyId,
    pendingUnitSet,
    scopedLocationIdSet,
    isBorrowing,
  ]);

  const itemOptions = useMemo(() => {
    const list = Array.isArray(items) ? items : [];

    if (isBorrowing) {
      if (!targetBorrowPropertyId) return [];
      return list
        .filter((item) => {
          if (isLicenseKeyItem(item)) return false;
          const summary = propertyItemSummaryById.get(String(item.id));
          return (
            Number(summary?.inventoryQty ?? 0) > 0 ||
            Number(summary?.availableUnitCount ?? 0) > 0
          );
        })
        .map((item) => {
          const summary = propertyItemSummaryById.get(String(item.id)) || {
            inventoryQty: 0,
            availableUnitCount: 0,
          };
          const availQty = item.is_serialized
            ? summary.availableUnitCount
            : summary.inventoryQty;
          return {
            value: String(item.id),
            label: item.item_name,
            sublabel: item.is_serialized ? 'Serialized' : 'Non-Serialized',
            availableCount: availQty,
            borrowedCount: 0,
            availableLabel: `Available in ${activePropertyName}: ${availQty}`,
          };
        });
    }

    if (!propertyId) {
      return list.map((item) => ({
        value: String(item.id),
        label: item.item_name,
        sublabel: item.is_serialized
          ? 'Serialized'
          : isLicenseKeyItem(item)
          ? 'License Key'
          : 'Non-Serialized',
        availableCount: 0,
        borrowedCount: 0,
      }));
    }

    return list
      .filter((item) => Number(propertyItemSummaryById.get(String(item.id))?.totalCount ?? 0) > 0)
      .map((item) => {
        const summary = propertyItemSummaryById.get(String(item.id)) || {
          inventoryQty: 0,
          availableUnitCount: 0,
          availableLicenseCount: 0,
          borrowedUnitCount: 0,
          borrowedNonSerializedQty: 0,
        };

        const usesLicense = isLicenseKeyItem(item);
        const availCount = item.is_serialized
          ? summary.availableUnitCount
          : usesLicense
          ? summary.availableLicenseCount || summary.inventoryQty
          : summary.inventoryQty;
        const borrowedCount = item.is_serialized
          ? summary.borrowedUnitCount
          : summary.borrowedNonSerializedQty;

        return {
          value: String(item.id),
          label: item.item_name,
          sublabel: item.is_serialized
            ? 'Serialized'
            : usesLicense
            ? 'License Key'
            : 'Non-Serialized',
          availableCount: availCount,
          borrowedCount,
          availableLabel: `Available: ${availCount}`,
          borrowedLabel: `Borrowed: ${borrowedCount}`,
        };
      });
  }, [items, isBorrowing, targetBorrowPropertyId, propertyId, propertyItemSummaryById, activePropertyName]);

  if (!isOpen) return null;

  const getItemById = (itemId) =>
    (Array.isArray(items) ? items : []).find((it) => String(it.id) === String(itemId)) || null;

  const getUnitsForItem = (itemId) => {
    if (!itemId) return [];
    const list = allSerializedUnits.filter(
      (unit) => String(unit.item_id ?? unit.item?.id ?? '') === String(itemId)
    );

    if (!activeStockPropertyId) {
      return list.filter((unit) => !pendingUnitSet.has(String(unit.id)));
    }

    return list.filter((unit) => {
      if (pendingUnitSet.has(String(unit.id))) return false;
      const status = String(unit.status ?? '').trim().toLowerCase();
      if (status === 'disposed' || status === 'lost' || status === 'deployed') return false;

      const borrowed = isUnitBorrowedForProperty(unit);
      const damagedOrUnavailable = isUnavailableOrDamagedUnit(unit);
      const unitPropId = String(getUnitPropertyId(unit));
      const sameProp = unitPropId === String(activeStockPropertyId);
      const inPropertyLocation =
        borrowed && unit.location_id && scopedLocationIdSet.has(String(unit.location_id));

      if (isBorrowing) {
        return sameProp && !borrowed && !damagedOrUnavailable;
      }

      return (sameProp && !damagedOrUnavailable) || inPropertyLocation;
    });
  };

  // License keys are never selectable during borrowing.
  const getLicenseKeysForItem = (itemId) => {
    if (isBorrowing || !itemId) return [];
    const list = allLicenseKeys.filter(
      (lic) => String(lic.item_id ?? lic.item?.id ?? '') === String(itemId)
    );

    if (!activeStockPropertyId) {
      return list.filter((lic) => !isUnavailableLicense(lic));
    }

    return list.filter((lic) => {
      if (isUnavailableLicense(lic)) {
        return false;
      }

      const licPropId = String(getUnitPropertyId(lic));
      const sameProp = !licPropId || licPropId === String(activeStockPropertyId);
      const hasLocation = Boolean(lic.location_id);

      return sameProp && !hasLocation;
    });
  };

  const getLicenseRemainingSeats = (lic) => {
    const { used, total } = parseLicenseSeatCounts(lic);
    if (total === null || total <= 0) return null;
    return Math.max(0, total - (used ?? 0));
  };

  const handleAddLine = () => {
    setLines((prev) => [...prev, createEmptyLine()]);
  };

  const handleRemoveLine = (lineId) => {
    setLines((prev) => (prev.length > 1 ? prev.filter((l) => l.id !== lineId) : prev));
  };

  const handleLineChange = (lineId, patch) => {
    setLines((prev) =>
      prev.map((line) => {
        if (line.id !== lineId) return line;
        const updated = { ...line, ...patch };
        const selectedItem = getItemById(updated.item_id);
        const units = getUnitsForItem(updated.item_id);
        const licenses = getLicenseKeysForItem(updated.item_id);
        const isSerialized = Boolean(selectedItem?.is_serialized || units.length > 0);
        const usesLicenseKey =
          !isBorrowing &&
          !isSerialized &&
          Boolean(isLicenseKeyItem(selectedItem) || licenses.length > 0);

        if (isSerialized) {
          updated.qty = 1;
          updated.license_key_id = '';
        } else if (usesLicenseKey && updated.license_key_id) {
          const selectedLic = licenses.find(
            (lic) => String(lic.id) === String(updated.license_key_id)
          );
          const remaining = getLicenseRemainingSeats(selectedLic);
          const currentQty = Math.max(1, Number(updated.qty) || 1);
          if (remaining !== null && remaining > 0 && currentQty > remaining) {
            updated.qty = remaining;
          }
        } else {
          updated.license_key_id = '';
        }
        return updated;
      })
    );
  };

  const handleSelectRecordType = (nextType) => {
    setRecordType(nextType);
    setLines([createEmptyLine()]);
    if (nextType === 'Borrowing') {
      setLocationId('');
      setAssignedTo((prev) => prev || currentUserFullName);
      if (defaultPropertyId) {
        setPropertyId(defaultPropertyId);
      }
    } else {
      setTargetBorrowPropertyId('');
      setExpectedReturnDate('');
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    if (submitting) return;

    if (!isBorrowing && !locationId) {
      toast.error('Please select a target location for deployment.');
      return;
    }

    if (isBorrowing && !targetBorrowPropertyId) {
      toast.error('Please select the target property to borrow from.');
      return;
    }

    if (isBorrowing && !propertyId && properties.length > 0) {
      toast.error('Please select your source/borrowing property.');
      return;
    }

    if (isBorrowing && propertyId && String(propertyId) === String(targetBorrowPropertyId)) {
      toast.error('Target property must be different from your source property.');
      return;
    }

    let missingLicenseItemName = null;
    const validLines = lines
      .filter((l) => l.item_id)
      .map((l) => {
        const item = getItemById(l.item_id);
        if (isBorrowing && isLicenseKeyItem(item)) {
          return null;
        }
        const units = getUnitsForItem(l.item_id);
        const licenses = getLicenseKeysForItem(l.item_id);
        const isSerialized = Boolean(selectedItemOrItemIsSerialized(item, units));
        const usesLicenseKey =
          !isBorrowing &&
          !isSerialized &&
          Boolean(isLicenseKeyItem(item) || licenses.length > 0);

        if (usesLicenseKey && licenses.length > 0 && !l.license_key_id && !missingLicenseItemName) {
          missingLicenseItemName = item?.item_name || 'licensed item';
        }

        const qty = isSerialized ? 1 : Math.max(1, Number(l.qty) || 1);
        return {
          item_id: Number(l.item_id),
          asset_unit_id: isSerialized && l.asset_unit_id ? Number(l.asset_unit_id) : null,
          license_key_id: usesLicenseKey && l.license_key_id ? Number(l.license_key_id) : null,
          quantity: qty,
          qty,
        };
      })
      .filter(Boolean);

    if (isBorrowing && lines.some((l) => l.item_id && isLicenseKeyItem(getItemById(l.item_id)))) {
      toast.error('Licensed items cannot be borrowed.');
      return;
    }

    if (missingLicenseItemName) {
      toast.error(`Please select a license key for ${missingLicenseItemName}.`);
      return;
    }

    if (validLines.length === 0) {
      toast.error('Add at least one item before saving.');
      return;
    }

    const effectiveSubmitMode = isBorrowing ? 'request' : submitMode;

    setSubmitting(true);
    const url = isBorrowing
      ? resolveRouteUrl('borrowings.store', '/borrowings')
      : resolveRouteUrl('deployments.store', '/deployments');

    router.post(
      url,
      {
        reference_no: generateReferenceNo(recordType),
        record_type: recordType,
        submit_mode: effectiveSubmitMode,
        assigned_to: isBorrowing ? (assignedTo.trim() || currentUserFullName || null) : null,
        property_id: propertyId ? Number(propertyId) : null,
        source_property_id: isBorrowing && targetBorrowPropertyId ? Number(targetBorrowPropertyId) : null,
        target_property_id: isBorrowing && propertyId ? Number(propertyId) : null,
        location_id: isBorrowing ? null : locationId ? Number(locationId) : null,
        expected_return_date: isBorrowing ? expectedReturnDate || null : null,
        remarks: remarks.trim() || null,
        items: validLines,
      },
      {
        preserveScroll: true,
        onSuccess: () => {
          setSubmitting(false);
          onClose();
        },
        onError: (errs) => {
          setSubmitting(false);
          const firstError = errs ? Object.values(errs).flat()[0] : null;
          if (firstError) {
            toast.error(firstError);
          }
          if (errs?.permission || errs?.authorization) {
            onPermissionDenied?.(errs?.permission || errs?.authorization);
          }
        },
      }
    );
  };

  function selectedItemOrItemIsSerialized(item, units) {
    return Boolean(item?.is_serialized || (Array.isArray(units) && units.length > 0));
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-xs p-3 sm:p-5">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden">
        <div
          className={`px-5 py-3.5 border-b flex items-center justify-between ${
            isBorrowing
              ? 'bg-sky-50/80 border-sky-200/70'
              : 'bg-indigo-50/75 border-indigo-200/70'
          }`}
        >
          <h2 className="font-bold text-slate-900 flex items-center gap-2 text-base">
            <span
              className={`p-1.5 rounded-lg ${
                isBorrowing ? 'bg-sky-100 text-sky-700' : 'bg-indigo-100 text-indigo-700'
              }`}
            >
              <ArrowLeftRight className="w-4 h-4" />
            </span>
            <span>{isBorrowing ? 'New Item Borrow Request' : 'New Item Deployment'}</span>
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-1.5 text-slate-500 hover:text-slate-800 hover:bg-white/80 rounded-lg transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-5 space-y-4 text-sm bg-white">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-semibold text-slate-600 uppercase tracking-wide mb-1">
                Transaction Type
              </label>
              <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-slate-100/90 border border-slate-200/70">
                <button
                  type="button"
                  onClick={() => handleSelectRecordType('Deployment')}
                  className={`py-1.5 px-3 rounded-lg text-xs font-semibold transition cursor-pointer ${
                    !isBorrowing
                      ? 'bg-indigo-600 text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Deployment
                </button>
                <button
                  type="button"
                  onClick={() => handleSelectRecordType('Borrowing')}
                  className={`py-1.5 px-3 rounded-lg text-xs font-semibold transition cursor-pointer ${
                    isBorrowing
                      ? 'bg-sky-600 text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Borrowing
                </button>
              </div>
            </div>

            {!isBorrowing ? (
              <div>
                <label className="block text-xs font-semibold text-slate-600 uppercase tracking-wide mb-1">
                  Action Mode
                </label>
                <select
                  value={submitMode}
                  onChange={(e) => setSubmitMode(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg text-slate-900 bg-indigo-50/30 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/15"
                >
                  <option value="deploy_now">Deploy Now (Update Location / Stock)</option>
                  <option value="request">Submit Request (Pending Deployment)</option>
                </select>
              </div>
            ) : (
              <div className="rounded-xl bg-amber-50/85 border border-amber-200/90 px-3.5 py-2 flex flex-col justify-center">
                <span className="text-[11px] font-semibold uppercase tracking-wide text-amber-800">
                  Approval Status
                </span>
                <span className="text-xs font-medium text-amber-700 mt-0.5">
                  Pending target property approval on save
                </span>
              </div>
            )}
          </div>

          {isBorrowing ? (
            <div className="rounded-xl bg-sky-50/45 border border-sky-200/70 p-3.5 space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wide mb-1">
                    Source (Your Property) <span className="text-rose-500">*</span>
                  </label>
                  <SearchableSelect
                    options={sourcePropertyOptions}
                    value={propertyId}
                    onChange={(val) => {
                      setPropertyId(val);
                      if (val && String(val) === String(targetBorrowPropertyId)) {
                        setTargetBorrowPropertyId('');
                      }
                    }}
                    placeholder="Select your property..."
                    searchPlaceholder="Search your property..."
                    disabled={!canSelectAnyProperty && Boolean(defaultPropertyId)}
                    accent="sky"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wide mb-1">
                    Target Property (To Borrow) <span className="text-rose-500">*</span>
                  </label>
                  <SearchableSelect
                    options={targetBorrowPropertyOptions}
                    value={targetBorrowPropertyId}
                    onChange={(val) => {
                      setTargetBorrowPropertyId(val);
                      setLines([createEmptyLine()]);
                    }}
                    placeholder="Select property to borrow from..."
                    searchPlaceholder="Search target property..."
                    accent="sky"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wide mb-1">
                    Borrower Name <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={assignedTo}
                    onChange={(e) => setAssignedTo(e.target.value)}
                    placeholder="Borrower full name"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white text-slate-900 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/15"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wide mb-1">
                    Expected Return Date
                  </label>
                  <input
                    type="date"
                    value={expectedReturnDate}
                    onChange={(e) => setExpectedReturnDate(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white text-slate-900 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/15"
                  />
                </div>
              </div>
            </div>
          ) : (
            <div className="rounded-xl bg-indigo-50/40 border border-indigo-200/70 p-3.5 grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              {properties.length > 0 && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wide mb-1">
                    Property / Source Stock
                  </label>
                  <select
                    disabled={!canSelectAnyProperty && Boolean(defaultPropertyId)}
                    value={propertyId}
                    onChange={(e) => {
                      setPropertyId(e.target.value);
                      setLocationId('');
                      setLines([createEmptyLine()]);
                    }}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg text-slate-900 bg-white disabled:bg-slate-100 disabled:text-slate-600 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/15"
                  >
                    <option value="">Main Warehouse (No Property)</option>
                    {properties.map((prop) => (
                      <option key={prop.id} value={String(prop.id)}>
                        {prop.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wide mb-1">
                  Target Location <span className="text-rose-500">*</span>
                </label>
                <SearchableSelect
                  options={locationOptions}
                  value={locationId}
                  onChange={setLocationId}
                  placeholder="Select target location..."
                  searchPlaceholder="Search location..."
                  accent="indigo"
                />
              </div>
            </div>
          )}

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wide">
                Items <span className="text-rose-500">*</span>
              </label>
              <button
                type="button"
                onClick={handleAddLine}
                className={`inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1 rounded-lg transition cursor-pointer ${
                  isBorrowing
                    ? 'text-sky-700 bg-sky-50 hover:bg-sky-100'
                    : 'text-indigo-700 bg-indigo-50 hover:bg-indigo-100'
                }`}
              >
                <Plus className="w-3.5 h-3.5" />
                Add Item
              </button>
            </div>

            {lines.map((line) => {
              const selectedItem = getItemById(line.item_id);
              const units = getUnitsForItem(line.item_id);
              const licenses = getLicenseKeysForItem(line.item_id);
              const isSerialized = Boolean(selectedItem?.is_serialized || units.length > 0);
              const usesLicenseKey =
                !isBorrowing &&
                !isSerialized &&
                Boolean(isLicenseKeyItem(selectedItem) || licenses.length > 0);

              const unitOptions = units.map((unit) => {
                const borrowed = isUnitBorrowedForProperty(unit);
                const stateLabel = unit.display_state || unit.status || 'Available';
                return {
                  value: String(unit.id),
                  label: unit.serial_number,
                  sublabel: stateLabel,
                  tone: borrowed ? 'borrowed' : 'available',
                };
              });

              const licenseOptions = licenses.map((lic) => {
                const statusLabel = lic.status || lic.seat_type || 'Active';
                const seatsText = formatLicenseSeatsText(lic);
                return {
                  value: String(lic.id),
                  label: lic.license_key || lic.key || lic.serial_number || `License #${lic.id}`,
                  sublabel: seatsText ? `${statusLabel} • ${seatsText}` : statusLabel,
                  statusTone: getLicenseStatusTone(statusLabel),
                  tone: 'available',
                };
              });

              const selectedLicenseObj = usesLicenseKey
                ? licenses.find((lic) => String(lic.id) === String(line.license_key_id)) || null
                : null;
              const remainingLicenseSeats = getLicenseRemainingSeats(selectedLicenseObj);
              const maxLicenseQty =
                remainingLicenseSeats !== null && remainingLicenseSeats > 0
                  ? remainingLicenseSeats
                  : undefined;

              return (
                <div
                  key={line.id}
                  className={`p-2.5 rounded-xl border grid grid-cols-1 sm:grid-cols-12 gap-2 items-center ${
                    isBorrowing
                      ? 'bg-sky-50/30 border-sky-200/60'
                      : 'bg-slate-50/90 border-slate-200/80'
                  }`}
                >
                  <div className={isSerialized ? 'sm:col-span-5' : usesLicenseKey ? 'sm:col-span-4' : 'sm:col-span-7'}>
                    <SearchableSelect
                      options={itemOptions}
                      value={line.item_id}
                      onChange={(val) =>
                        handleLineChange(line.id, {
                          item_id: val,
                          asset_unit_id: '',
                          license_key_id: '',
                        })
                      }
                      placeholder={
                        isBorrowing && !targetBorrowPropertyId
                          ? 'Select target property first...'
                          : 'Select item...'
                      }
                      searchPlaceholder="Search item..."
                      disabled={isBorrowing && !targetBorrowPropertyId}
                      accent={accent}
                    />
                  </div>

                  {isSerialized ? (
                    <div className="sm:col-span-5">
                      <SearchableSelect
                        options={unitOptions}
                        value={line.asset_unit_id}
                        onChange={(val) => handleLineChange(line.id, { asset_unit_id: val })}
                        placeholder="Select serial number..."
                        searchPlaceholder="Search serial..."
                        mono
                        accent={accent}
                      />
                    </div>
                  ) : usesLicenseKey ? (
                    <>
                      <div className="sm:col-span-4">
                        <SearchableSelect
                          options={licenseOptions}
                          value={line.license_key_id}
                          onChange={(val) => handleLineChange(line.id, { license_key_id: val })}
                          placeholder="Select license key..."
                          searchPlaceholder="Search license key..."
                          mono
                          accent={accent}
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <input
                          type="number"
                          min="1"
                          max={maxLicenseQty}
                          value={line.qty}
                          title={
                            maxLicenseQty !== undefined
                              ? `Seats to deploy (Max available: ${maxLicenseQty})`
                              : 'Seats to deploy'
                          }
                          onChange={(e) => {
                            const raw = Math.max(1, Number(e.target.value) || 1);
                            const clamped =
                              maxLicenseQty !== undefined ? Math.min(raw, maxLicenseQty) : raw;
                            handleLineChange(line.id, { qty: clamped });
                          }}
                          className={`w-full px-2.5 py-2 text-sm border border-slate-200 rounded-lg bg-white text-slate-900 font-mono outline-none ${
                            isBorrowing
                              ? 'focus:border-sky-500 focus:ring-2 focus:ring-sky-500/15'
                              : 'focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/15'
                          }`}
                        />
                      </div>
                    </>
                  ) : (
                    <div className="sm:col-span-3">
                      <input
                        type="number"
                        min="1"
                        value={line.qty}
                        onChange={(e) =>
                          handleLineChange(line.id, {
                            qty: Math.max(1, Number(e.target.value) || 1),
                          })
                        }
                        className={`w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white text-slate-900 font-mono outline-none ${
                          isBorrowing
                            ? 'focus:border-sky-500 focus:ring-2 focus:ring-sky-500/15'
                            : 'focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/15'
                        }`}
                      />
                    </div>
                  )}

                  <div className="sm:col-span-2 flex justify-end">
                    <button
                      type="button"
                      disabled={lines.length === 1}
                      onClick={() => handleRemoveLine(line.id)}
                      className="px-2.5 py-1.5 text-xs font-medium text-rose-600 hover:bg-rose-50 rounded-lg disabled:opacity-35 transition cursor-pointer"
                    >
                      Remove
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wide mb-1">
              Remarks
            </label>
            <textarea
              rows="2"
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
              placeholder="Optional notes..."
              className={`w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-slate-50/50 text-slate-900 outline-none ${
                isBorrowing
                  ? 'focus:bg-white focus:border-sky-500 focus:ring-2 focus:ring-sky-500/15'
                  : 'focus:bg-white focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/15'
              }`}
            />
          </div>

          <div className="pt-3 flex justify-end gap-2 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-slate-100/80 hover:bg-slate-200/70 rounded-lg transition cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className={`px-4 py-2 text-sm font-medium text-white rounded-lg shadow-xs transition disabled:opacity-50 cursor-pointer ${
                isBorrowing
                  ? 'bg-sky-600 hover:bg-sky-700'
                  : 'bg-indigo-600 hover:bg-indigo-700'
              }`}
            >
              {submitting
                ? 'Saving...'
                : isBorrowing
                ? 'Save & Borrow'
                : submitMode === 'request'
                ? 'Submit Request'
                : 'Save & Deploy'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}