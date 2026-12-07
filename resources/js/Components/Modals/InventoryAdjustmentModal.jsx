import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  SlidersHorizontal,
  CheckCircle2,
  ChevronDown,
  Check,
  Search,
  X,
  Cpu,
  AlertCircle,
  Info,
} from 'lucide-react';
import { useForm } from '@inertiajs/react';
import { toast } from 'sonner';

// Report-friendly reason codes when none are passed from the server
const DEFAULT_REASON_CODES = [
  'Physical Count Variance',
  'System / Data Correction',
  'Damage',
  'Defective',
  'Lost / Missing',
  'Decommissioned',
];

// Unit statuses treated as available when not deployed to a location
const AVAILABLE_UNIT_STATUSES = [
  'available',
  'in property',
  'in property (available)',
];

// Report-specific reason codes that represent stock loss, damage, or decommissioning
const WRITE_OFF_REASONS = new Set([
  'Damage',
  'Defective',
  'Lost / Missing',
  'Decommissioned',
]);

// Full-access roles that can adjust Main Inventory and choose any property
const FULL_ACCESS_ROLES = new Set([
  'super admin',
  'administrator',
]);

// Roles allowed to adjust Main Inventory or Property, but locked to their own assigned property
const WAREHOUSE_AND_OWN_PROPERTY_ROLES = new Set([
  'system administrator',
]);

// Resolve the store route via Ziggy if available, falling back to '/inventory-adjustments'
function getAdjustmentStoreUrl() {
  if (typeof window !== 'undefined' && typeof window.route === 'function') {
    try {
      return window.route('inventory-adjustments.store');
    } catch {
      return '/inventory-adjustments';
    }
  }
  return '/inventory-adjustments';
}

// Determine whether a serialized unit is currently In Use or Available
function isUnitInUse(unit) {
  if (!unit) return false;
  if (typeof unit.is_in_use === 'boolean') {
    return unit.is_in_use;
  }
  if (unit.location_id !== null && unit.location_id !== undefined && String(unit.location_id) !== '') {
    return true;
  }
  const normalized = String(unit.status || 'Available').trim().toLowerCase();
  return !AVAILABLE_UNIT_STATUSES.includes(normalized);
}

// Normalize role entries (strings or objects with .name) into lowercase role names
function normalizeRoleNames(userRoles = []) {
  if (!Array.isArray(userRoles)) return [];
  return userRoles
    .map((role) => (typeof role === 'string' ? role : role?.name ?? ''))
    .map((name) => String(name).trim().toLowerCase())
    .filter(Boolean);
}

// Searchable, scrollable dropdown for catalog items, serial numbers, and reason codes
function SearchableSelect({
  value,
  onChange,
  options = [],
  getOptionValue = (opt) => opt.id,
  getOptionLabel = (opt) => opt.name,
  getOptionSubLabel = null,
  getOptionBadge = null,
  placeholder = 'Select option...',
  searchPlaceholder = 'Type to search...',
  hasError = false,
  openUpward = false,
}) {
  // Dropdown open state and live search query
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState('');
  const containerRef = useRef(null);
  const searchInputRef = useRef(null);

  // Locate the currently selected option object
  const safeOptions = Array.isArray(options) ? options : [];
  const selectedOption = safeOptions.find(
    (opt) => String(getOptionValue(opt) ?? '') === String(value ?? '') && String(value ?? '') !== ''
  );
  const selectedSubLabel =
    selectedOption && getOptionSubLabel ? getOptionSubLabel(selectedOption) : null;
  const selectedBadge =
    selectedOption && getOptionBadge ? getOptionBadge(selectedOption) : null;

  // Filter options by label, sub-label (such as SKU/serial), or status badge text
  const filteredOptions = safeOptions.filter((opt) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    const label = String(getOptionLabel(opt) ?? '').toLowerCase();
    const sub = getOptionSubLabel ? String(getOptionSubLabel(opt) ?? '').toLowerCase() : '';
    const badgeText = getOptionBadge ? String(getOptionBadge(opt)?.label ?? '').toLowerCase() : '';
    return label.includes(q) || sub.includes(q) || badgeText.includes(q);
  });

  // Close dropdown on outside click or Escape key, and focus search input when opened
  useEffect(() => {
    if (!isOpen) return;

    const handleOutsideClick = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setIsOpen(false);
        setQuery('');
      }
    };

    const handleEscape = (e) => {
      if (e.key === 'Escape') {
        setIsOpen(false);
        setQuery('');
      }
    };

    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleEscape);

    const focusTimer = setTimeout(() => {
      searchInputRef.current?.focus();
    }, 10);

    return () => {
      clearTimeout(focusTimer);
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [isOpen]);

  // Commit chosen value and reset search state
  const handleSelect = (nextVal) => {
    onChange(nextVal);
    setIsOpen(false);
    setQuery('');
  };

  return (
    <div ref={containerRef} className="relative">
      {/* Trigger button displaying selected value and optional badge/sub-label */}
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        className={`w-full px-3.5 py-2 text-sm text-left border rounded-lg flex items-center justify-between gap-2 outline-none transition bg-white cursor-pointer ${
          hasError
            ? 'border-rose-500 focus:ring-2 focus:ring-rose-500/20'
            : 'border-slate-200 hover:border-slate-300 focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600'
        }`}
      >
        {/* Stack SKU or unit status/location on a second line below the main label */}
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 min-w-0">
            <span className={`truncate ${!selectedOption ? 'text-slate-400' : 'text-slate-900 font-medium'}`}>
              {selectedOption ? getOptionLabel(selectedOption) : placeholder}
            </span>
            {selectedBadge?.label && (
              <span
                className={`shrink-0 px-2 py-0.5 text-[11px] font-semibold rounded-full ${
                  selectedBadge.variant === 'in_use'
                    ? 'bg-amber-100 text-amber-800'
                    : 'bg-emerald-100 text-emerald-800'
                }`}
              >
                {selectedBadge.label}
              </span>
            )}
          </div>
          {selectedSubLabel && (
            <div className="text-xs font-mono text-slate-500 truncate mt-0.5">
              {selectedSubLabel}
            </div>
          )}
        </div>
        <ChevronDown
          className={`w-4 h-4 text-slate-400 shrink-0 transition-transform duration-150 ${
            isOpen ? 'rotate-180' : ''
          }`}
        />
      </button>

      {/* Dropdown menu (opens upward when openUpward is true so lower fields stay in view) */}
      {isOpen && (
        <div
          className={`absolute left-0 right-0 z-[70] bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden ${
            openUpward ? 'bottom-full mb-1.5' : 'top-full mt-1.5'
          }`}
        >
          {/* Search box inside dropdown */}
          <div className="p-2 border-b border-slate-100 bg-slate-50">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={searchInputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onMouseDown={(e) => e.stopPropagation()}
                placeholder={searchPlaceholder}
                className="w-full pl-9 pr-3 py-1.5 text-sm bg-white border border-slate-200 rounded-lg text-slate-800 outline-none focus:border-indigo-600 focus:ring-2 focus:ring-indigo-500/20"
              />
            </div>
          </div>

          {/* Scrollable list of matching options */}
          <div className="max-h-44 overflow-y-auto divide-y divide-slate-100">
            {filteredOptions.length > 0 ? (
              filteredOptions.map((opt, idx) => {
                const rawVal = getOptionValue(opt);
                const optVal = String(rawVal ?? '');
                const isSelected = optVal !== '' && optVal === String(value ?? '');
                const subLabel = getOptionSubLabel ? getOptionSubLabel(opt) : null;
                const badge = getOptionBadge ? getOptionBadge(opt) : null;

                return (
                  <button
                    key={optVal !== '' ? optVal : `opt-${idx}`}
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      handleSelect(rawVal);
                    }}
                    className={`w-full px-3.5 py-2 text-sm text-left flex items-center justify-between gap-3 hover:bg-slate-50 transition cursor-pointer ${
                      isSelected ? 'bg-indigo-50/70 text-indigo-700 font-semibold' : 'text-slate-700'
                    }`}
                  >
                    {/* Keep secondary info below the primary label */}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate leading-snug">{getOptionLabel(opt)}</span>
                        {badge?.label && (
                          <span
                            className={`shrink-0 px-2 py-0.5 text-[11px] font-semibold rounded-full ${
                              badge.variant === 'in_use'
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-emerald-100 text-emerald-800'
                            }`}
                          >
                            {badge.label}
                          </span>
                        )}
                      </div>
                      {subLabel && (
                        <div className="text-xs font-mono text-slate-500 truncate mt-0.5">
                          {subLabel}
                        </div>
                      )}
                    </div>
                    {isSelected && <Check className="w-4 h-4 text-indigo-600 shrink-0" />}
                  </button>
                );
              })
            ) : (
              <div className="px-4 py-4 text-sm text-slate-400 text-center">
                No matching options found.
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export function InventoryAdjustmentModal({
  isOpen,
  onClose,
  items = [],
  serializedUnitsByItem = {},
  properties = [],
  reasonCodes = DEFAULT_REASON_CODES,
  mainInventoryStocks = {},
  propertyStocks = {},
  userPropertyId = '',
  userRoles = [],
  canSelectAnyProperty = false,
}) {
  const activeReasonCodes =
    Array.isArray(reasonCodes) && reasonCodes.length > 0 ? reasonCodes : DEFAULT_REASON_CODES;
  const defaultReason = activeReasonCodes[0] || 'Physical Count Variance';

  // Normalize assigned property ID and role permissions
  const normalizedUserPropertyId =
    userPropertyId !== null && userPropertyId !== undefined ? String(userPropertyId) : '';
  const roleNames = useMemo(() => normalizeRoleNames(userRoles), [userRoles]);

  const hasFullAccess =
    Boolean(canSelectAnyProperty) || roleNames.some((r) => FULL_ACCESS_ROLES.has(r));
  const isSystemAdmin =
    !hasFullAccess && roleNames.some((r) => WAREHOUSE_AND_OWN_PROPERTY_ROLES.has(r));

  // System Admin and Full Access roles can pick Main Inventory or Property; others are locked to Property
  const canChooseTargetScope = hasFullAccess || isSystemAdmin;
  const isTargetLocked = !canChooseTargetScope && normalizedUserPropertyId !== '';

  // Disable property selection for System Administrator and non-full-access users
  const isPropertyLocked = !hasFullAccess;

  // Non-privileged property users start on 'property'; warehouse-capable roles start on 'main_inventory'
  const initialScopeTarget = canChooseTargetScope ? 'main_inventory' : 'property';

  // Inertia form state for submitting the stock adjustment
  const { data, setData, post, processing, errors, setError, clearErrors } = useForm({
    scope_target: initialScopeTarget,
    property_id: normalizedUserPropertyId,
    item_id: '',
    asset_unit_id: '',
    new_qty: '',
    reason_code: defaultReason,
    remarks: '',
  });

  // Reset form fields and clear errors whenever the modal opens
  useEffect(() => {
    if (!isOpen) return;
    clearErrors();
    setData({
      scope_target: canChooseTargetScope ? 'main_inventory' : 'property',
      // Always pre-select assigned property so Property Inventory defaults to user's own property
      property_id: normalizedUserPropertyId,
      item_id: '',
      asset_unit_id: '',
      new_qty: '',
      reason_code: defaultReason,
      remarks: '',
    });
  }, [isOpen, canChooseTargetScope, normalizedUserPropertyId, defaultReason]);

  // Limit selectable properties to the user's assigned property when property-locked
  const selectableProperties = useMemo(() => {
    const list = Array.isArray(properties) ? properties : [];
    if (!isPropertyLocked) return list;
    return list.filter((p) => String(p.id) === normalizedUserPropertyId);
  }, [properties, isPropertyLocked, normalizedUserPropertyId]);

  // Only show items added to main_inventory (for warehouse) or property_inventory (for selected property)
  const filteredItems = useMemo(() => {
    const list = Array.isArray(items) ? items : [];

    if (data.scope_target === 'main_inventory') {
      return list.filter((item) => Boolean(item.in_main_inventory));
    }

    if (!data.property_id) {
      return [];
    }

    return list.filter(
      (item) =>
        Array.isArray(item.property_ids) &&
        item.property_ids.some((pid) => String(pid) === String(data.property_id))
    );
  }, [items, data.scope_target, data.property_id]);

  // Strictly scope serialized units to Central Warehouse (property_id IS NULL) or the selected property
  const itemSerializedUnits = useMemo(() => {
    if (!data.item_id) return [];
    const list =
      serializedUnitsByItem?.[data.item_id] ??
      serializedUnitsByItem?.[String(data.item_id)] ??
      [];

    if (!Array.isArray(list)) return [];

    if (data.scope_target === 'main_inventory') {
      return list.filter((u) => u.property_id === null || u.property_id === undefined);
    }

    if (!data.property_id) {
      return [];
    }

    return list.filter((u) => String(u.property_id ?? '') === String(data.property_id));
  }, [data.item_id, data.scope_target, data.property_id, serializedUnitsByItem]);

  const isSerializedItem = itemSerializedUnits.length > 0;

  // Look up current system stock balance from main_inventory or property_inventory
  const currentSystemQty = useMemo(() => {
    if (!data.item_id) return 0;

    if (data.scope_target === 'main_inventory') {
      return Number(
        mainInventoryStocks?.[data.item_id] ?? mainInventoryStocks?.[String(data.item_id)] ?? 0
      );
    }

    if (!data.property_id) return 0;
    return Number(propertyStocks?.[`${data.property_id}:${data.item_id}`] ?? 0);
  }, [data.item_id, data.scope_target, data.property_id, mainInventoryStocks, propertyStocks]);

  // Calculate preview delta between new counted quantity and current system quantity
  const parsedNewQty = data.new_qty === '' ? null : Number(data.new_qty);
  const previewDelta =
    parsedNewQty !== null && !Number.isNaN(parsedNewQty)
      ? parsedNewQty - currentSystemQty
      : null;

  const isWriteOffReason = WRITE_OFF_REASONS.has(data.reason_code);

  // Do not render modal DOM when closed
  if (!isOpen) return null;

  const reasonOptions = activeReasonCodes.map((reason) => ({ id: reason, name: reason }));
  const fieldErrorList = Object.entries(errors || {});

  // Switch between Main Inventory and Property Inventory while keeping user's assigned property when locked
  const handleTargetModeChange = (nextMode) => {
    if (!canChooseTargetScope && nextMode !== 'property') {
      return;
    }

    const nextPropertyId =
      nextMode === 'property'
        ? isPropertyLocked
          ? normalizedUserPropertyId
          : data.property_id || normalizedUserPropertyId || ''
        : isPropertyLocked
        ? normalizedUserPropertyId
        : '';

    setData({
      ...data,
      scope_target: nextMode,
      property_id: nextPropertyId,
      item_id: '',
      asset_unit_id: '',
    });
    if (errors.property_id) clearErrors('property_id');
    if (errors.item_id) clearErrors('item_id');
  };

  // Submit adjustment form to Laravel and display Sonner toast feedback
  const handleSubmit = (e) => {
    e.preventDefault();
    if (processing) return;

    clearErrors();

    const promise = new Promise((resolve, reject) => {
      try {
        const url = getAdjustmentStoreUrl();
        post(url, {
          preserveScroll: true,
          onSuccess: () => {
            onClose();
            resolve();
          },
          onError: (err) => {
            reject(err);
          },
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Unexpected error submitting form.';
        setError('general', message);
        reject(err);
      }
    });

    toast.promise(promise, {
      loading: 'Recording stock adjustment...',
      success: 'Inventory adjustment saved and stock updated.',
      error: 'Please check the adjustment form for errors.',
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 backdrop-blur-xs p-3 sm:p-5">
      {/* Landscape modal card with header, two-column body, and pinned footer */}
      <div className="bg-white rounded-xl sm:rounded-2xl shadow-2xl border border-slate-200 w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden">
        {/* Modal header */}
        <div className="px-4 sm:px-6 py-3.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-3 shrink-0">
          <h3 className="font-bold text-slate-900 flex items-center gap-2 text-base sm:text-lg">
            <SlidersHorizontal className="w-5 h-5 text-indigo-600 shrink-0" />
            <span>Record Stock Adjustment</span>
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-1.5 text-slate-500 hover:text-slate-800 hover:bg-slate-200/70 rounded-lg transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Two-column landscape body: left side guidance notes, right side adjustment form */}
        <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-12">
          {/* Left panel: pre-submit guidance notes */}
          <aside className="md:col-span-5 bg-slate-50/80 border-b md:border-b-0 md:border-r border-slate-200 p-4 sm:p-5 overflow-y-auto">
            <div className="space-y-3 text-xs text-slate-600">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-800">
                <div className="w-7 h-7 rounded-lg bg-indigo-50 border border-indigo-100 flex items-center justify-center text-indigo-600 shrink-0">
                  <Info className="w-4 h-4" />
                </div>
                <span>Before You Save</span>
              </div>

              <div className="p-3 rounded-xl bg-white border border-slate-200/90 space-y-2.5 leading-relaxed">
                <div>
                  <div className="font-semibold text-slate-800">Stock Count Sync</div>
                  <p className="mt-0.5">
                    Sets the selected target&apos;s balance directly to <strong>New Counted Qty</strong>.
                    Lower the count (for example, from 2 to 1) when recording <strong>Damage</strong>,{' '}
                    <strong>Defective</strong>, <strong>Lost / Missing</strong>, or{' '}
                    <strong>Decommissioned</strong> stock.
                  </p>
                </div>

                <div className="pt-2 border-t border-slate-100">
                  <div className="font-semibold text-slate-800">In Use vs. Available</div>
                  <p className="mt-0.5">
                    Units deployed to a room or location are marked <strong>In Use</strong>, but stay
                    counted in owned property stock until adjusted down.
                  </p>
                </div>

                <div className="pt-2 border-t border-slate-100">
                  <div className="font-semibold text-slate-800">Serialized Status &amp; Reports</div>
                  <p className="mt-0.5">
                    Selecting a serial with <strong>Damage</strong> or <strong>Defective</strong>{' '}
                    updates unit status to <strong>Damage</strong>, and <strong>Lost / Missing</strong>{' '}
                    or <strong>Decommissioned</strong> updates it to <strong>Decommissioned</strong>—keeping
                    report filters clean.
                  </p>
                </div>
              </div>
            </div>
          </aside>

          {/* Right panel: scrollable form fields */}
          <form
            id="inventory-adjustment-form"
            onSubmit={handleSubmit}
            className="md:col-span-7 overflow-y-auto px-4 sm:px-6 py-4 space-y-3.5 text-sm"
            noValidate
          >
            {/* Summary banner for validation or server errors */}
            {fieldErrorList.length > 0 && (
              <div className="px-3.5 py-2.5 rounded-lg bg-rose-50 border border-rose-200 text-xs font-medium text-rose-700 space-y-1">
                <div className="flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <div className="break-words space-y-0.5">
                    {fieldErrorList.map(([key, msg]) => (
                      <div key={key}>
                        {key !== 'general' ? `${key}: ${msg}` : msg}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* Adjust Target selector (System Admin & Full Access can pick Main or Property; others locked to Property) */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wide mb-1">
                Adjust Target <span className="text-rose-500">*</span>
              </label>
              <select
                value={isTargetLocked ? 'property' : data.scope_target}
                disabled={isTargetLocked}
                onChange={(e) => handleTargetModeChange(e.target.value)}
                className={`w-full px-3.5 py-2 text-sm border border-slate-200 rounded-lg font-medium outline-none focus:border-indigo-600 focus:ring-2 focus:ring-indigo-500/20 ${
                  isTargetLocked
                    ? 'bg-slate-100/80 text-slate-700 cursor-not-allowed'
                    : 'bg-white text-slate-900'
                }`}
              >
                {canChooseTargetScope && (
                  <option value="main_inventory">Main Inventory (Central Warehouse)</option>
                )}
                <option value="property">Property Inventory</option>
              </select>
            </div>

            {/* Property / Branch selector (disabled for System Admin & non-full-access users; enabled for Super Admin / Admin) */}
            {data.scope_target === 'property' && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wide mb-1">
                  Property / Branch <span className="text-rose-500">*</span>
                </label>
                <select
                  value={isPropertyLocked ? normalizedUserPropertyId : data.property_id}
                  disabled={isPropertyLocked}
                  onChange={(e) =>
                    setData({
                      ...data,
                      property_id: e.target.value,
                      item_id: '',
                      asset_unit_id: '',
                    })
                  }
                  className={`w-full px-3.5 py-2 text-sm border border-slate-200 rounded-lg outline-none focus:border-indigo-600 focus:ring-2 focus:ring-indigo-500/20 ${
                    isPropertyLocked
                      ? 'bg-slate-100/80 text-slate-700 cursor-not-allowed'
                      : 'bg-white text-slate-900'
                  }`}
                >
                  <option value="">Select property...</option>
                  {selectableProperties.map((p) => (
                    <option key={p.id} value={String(p.id)}>
                      {p.name}
                    </option>
                  ))}
                </select>
                {errors.property_id && (
                  <p className="text-xs font-medium text-rose-600 mt-1">{errors.property_id}</p>
                )}
              </div>
            )}

            {/* Catalog item selector scoped to target warehouse or property */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wide mb-1">
                Catalog Item <span className="text-rose-500">*</span>
              </label>
              <SearchableSelect
                value={data.item_id}
                onChange={(val) => {
                  setData({ ...data, item_id: val, asset_unit_id: '' });
                  if (errors.item_id) clearErrors('item_id');
                }}
                options={filteredItems}
                getOptionLabel={(item) => item.item_name}
                getOptionSubLabel={(item) => item.sku}
                placeholder={
                  data.scope_target === 'property' && !data.property_id
                    ? 'Select a property first...'
                    : 'Select catalog item...'
                }
                searchPlaceholder="Search item name or SKU..."
                hasError={Boolean(errors.item_id)}
              />
              {errors.item_id && (
                <p className="text-xs font-medium text-rose-600 mt-1">{errors.item_id}</p>
              )}
            </div>

            {/* Serial number selector shown only when the selected item has serialized units in scope */}
            {isSerializedItem && (
              <div>
                <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 uppercase tracking-wide mb-1">
                  <Cpu className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                  <span>Serialized Unit (Damage / Defective / Lost / Decommissioned)</span>
                </label>
                <SearchableSelect
                  value={data.asset_unit_id}
                  onChange={(val) => {
                    setData('asset_unit_id', val);
                    if (errors.asset_unit_id) clearErrors('asset_unit_id');
                  }}
                  options={itemSerializedUnits}
                  getOptionLabel={(unit) => unit.serial_number}
                  getOptionSubLabel={(unit) =>
                    `${unit.status} • ${unit.location_name || unit.property_name}`
                  }
                  getOptionBadge={(unit) => {
                    const inUse = isUnitInUse(unit);
                    return {
                      label: inUse ? 'In Use' : 'Available',
                      variant: inUse ? 'in_use' : 'available',
                    };
                  }}
                  placeholder="Select serial number..."
                  searchPlaceholder="Search serial number, status, or location..."
                  hasError={Boolean(errors.asset_unit_id)}
                />
                {errors.asset_unit_id && (
                  <p className="text-xs font-medium text-rose-600 mt-1">{errors.asset_unit_id}</p>
                )}
              </div>
            )}

            {/* Current system quantity vs. new counted quantity */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wide mb-1">
                  Current System Qty
                </label>
                <div className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-lg bg-slate-100/80 text-slate-800 font-mono font-semibold">
                  {currentSystemQty}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wide mb-1">
                  New Counted Qty <span className="text-rose-500">*</span>
                </label>
                <input
                  type="number"
                  min="0"
                  value={data.new_qty}
                  onChange={(e) => {
                    setData('new_qty', e.target.value);
                    if (errors.new_qty) clearErrors('new_qty');
                  }}
                  placeholder="0"
                  className={`w-full px-3.5 py-2 text-sm border rounded-lg text-slate-900 font-mono outline-none transition ${
                    errors.new_qty
                      ? 'border-rose-500 focus:ring-2 focus:ring-rose-500/20'
                      : 'border-slate-200 focus:border-indigo-600 focus:ring-2 focus:ring-indigo-500/20'
                  }`}
                />
                {errors.new_qty && (
                  <p className="text-xs font-medium text-rose-600 mt-1">{errors.new_qty}</p>
                )}
              </div>
            </div>

            {/* Net variance preview */}
            {previewDelta !== null && data.item_id && (
              <div className="px-3.5 py-2 rounded-lg bg-slate-50 border border-slate-200 text-xs sm:text-sm text-slate-700 flex items-center justify-between">
                <span>Net adjustment variance:</span>
                <span
                  className={`font-mono font-bold ${
                    previewDelta > 0
                      ? 'text-emerald-700'
                      : previewDelta < 0
                      ? 'text-rose-700'
                      : 'text-slate-600'
                  }`}
                >
                  {previewDelta > 0 ? `+${previewDelta}` : previewDelta}
                </span>
              </div>
            )}

            {/* Warning when a write-off reason and serial are chosen without lowering New Counted Qty */}
            {isWriteOffReason && data.asset_unit_id && previewDelta !== null && previewDelta >= 0 && (
              <div className="px-3 py-2 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-800">
                You selected a write-off reason and a serialized unit, but <strong>New Counted Qty</strong>{' '}
                will not reduce stock unless set below <strong>{currentSystemQty}</strong>.
              </div>
            )}

            {/* Reason code selector (opens upward to avoid clipping near bottom) */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wide mb-1">
                Reason Code <span className="text-rose-500">*</span>
              </label>
              <SearchableSelect
                value={data.reason_code}
                onChange={(val) => {
                  setData('reason_code', val || defaultReason);
                  if (errors.reason_code) clearErrors('reason_code');
                }}
                options={reasonOptions}
                placeholder="Select reason..."
                searchPlaceholder="Search adjustment reason..."
                hasError={Boolean(errors.reason_code)}
                openUpward
              />
              {errors.reason_code && (
                <p className="text-xs font-medium text-rose-600 mt-1">{errors.reason_code}</p>
              )}
            </div>

            {/* Optional remarks / notes */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wide mb-1">
                Remarks / Notes
              </label>
              <textarea
                rows="2"
                value={data.remarks}
                onChange={(e) => setData('remarks', e.target.value)}
                placeholder="Optional physical count notes or reference details..."
                className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-lg text-slate-900 outline-none focus:border-indigo-600 focus:ring-2 focus:ring-indigo-500/20"
              />
            </div>
          </form>
        </div>

        {/* Pinned modal footer */}
        <div className="px-4 sm:px-6 py-3.5 bg-slate-50 border-t border-slate-200 flex flex-col-reverse sm:flex-row justify-end gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="w-full sm:w-auto px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-200/70 rounded-lg transition cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            form="inventory-adjustment-form"
            disabled={processing}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg shadow-sm transition disabled:opacity-50 cursor-pointer"
          >
            <CheckCircle2 className="w-4 h-4" />
            <span>{processing ? 'Saving...' : 'Save Adjustment'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}