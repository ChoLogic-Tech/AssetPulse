import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, CheckCircle2, ChevronDown, KeyRound, RefreshCcw, Search, X } from 'lucide-react';
import { router, useForm } from '@inertiajs/react';
import { toast } from 'sonner';

const LICENSE_TYPES = ['Subscription', 'Perpetual', 'Volume'];
const BILLING_CYCLES = ['Monthly', 'Quarterly', 'Annual', 'One-Time'];
const LICENSE_STATUSES = ['Active', 'Expiring Soon', 'Expired', 'Suspended', 'Cancelled'];

// Initial empty state when creating a new software license or subscription
const DEFAULT_VALUES = {
  software_name: '',
  license_key: '',
  license_type: 'Subscription',
  billing_cycle: 'Annual',
  seats_total: 1,
  seats_used: 0,
  start_date: '',
  renewal_date: '',
  status: 'Active',
  item_id: '',
  property_id: '',
  supplier_id: '',
  notes: '',
};

// Checks common SKU property names on a catalog item (including nested attributes/item)
const getItemSku = (item) => {
  if (!item || typeof item !== 'object') return null;
  const candidates = [
    item.sku,
    item.sku_code,
    item.item_sku,
    item.skuCode,
    item.itemSku,
    item.code,
    item.part_number,
    item.catalog_sku,
    item.attributes?.sku,
    item.attributes?.sku_code,
    item.item?.sku,
    item.item?.sku_code,
  ];
  const found = candidates.find(
    (val) => val !== null && val !== undefined && String(val).trim() !== ''
  );
  return found ? String(found).trim() : null;
};

// Portal-backed searchable, scrollable dropdown that avoids scroll clipping inside modals
function SearchableSelect({
  value,
  onChange,
  options = [],
  getOptionValue = (opt) => opt.id,
  getOptionLabel = (opt) => opt.name,
  getOptionSubLabel = null,
  placeholder = 'Select option...',
  emptyOptionLabel = null,
  searchPlaceholder = 'Search...',
  disabled = false,
  hasError = false,
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [menuStyle, setMenuStyle] = useState(null);

  const triggerRef = useRef(null);
  const menuRef = useRef(null);
  const searchInputRef = useRef(null);

  const safeOptions = Array.isArray(options) ? options : [];

  const selectedOption = safeOptions.find(
    (opt) =>
      String(getOptionValue(opt) ?? '') === String(value ?? '') &&
      String(value ?? '') !== ''
  );

  const selectedSubLabel =
    selectedOption && getOptionSubLabel ? getOptionSubLabel(selectedOption) : null;

  const filteredOptions = safeOptions.filter((opt) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    const mainText = String(getOptionLabel(opt) ?? '').toLowerCase();
    const subText = getOptionSubLabel ? String(getOptionSubLabel(opt) ?? '').toLowerCase() : '';
    return mainText.includes(q) || subText.includes(q);
  });

  const updateMenuPosition = () => {
    if (!triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    const viewportPadding = 12;
    const gap = 6;
    const maxMenuHeight = 280;
    const spaceBelow = window.innerHeight - rect.bottom - viewportPadding;
    const spaceAbove = rect.top - viewportPadding;

    const openAbove = spaceBelow < 210 && spaceAbove > spaceBelow;
    const availableHeight = Math.max(
      140,
      Math.min(maxMenuHeight, openAbove ? spaceAbove - gap : spaceBelow - gap)
    );

    const width = Math.min(rect.width, window.innerWidth - viewportPadding * 2);
    const left = Math.max(
      viewportPadding,
      Math.min(rect.left, window.innerWidth - width - viewportPadding)
    );

    if (openAbove) {
      setMenuStyle({
        position: 'fixed',
        left: `${left}px`,
        width: `${width}px`,
        bottom: `${window.innerHeight - rect.top + gap}px`,
        maxHeight: `${availableHeight}px`,
      });
    } else {
      setMenuStyle({
        position: 'fixed',
        left: `${left}px`,
        width: `${width}px`,
        top: `${rect.bottom + gap}px`,
        maxHeight: `${availableHeight}px`,
      });
    }
  };

  useEffect(() => {
    if (!isOpen) return;

    updateMenuPosition();

    const handleOutsideClick = (e) => {
      const target = e.target;
      const clickedTrigger = triggerRef.current?.contains(target);
      const clickedMenu = menuRef.current?.contains(target);
      if (!clickedTrigger && !clickedMenu) {
        setIsOpen(false);
        setQuery('');
      }
    };

    const handleEscape = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setIsOpen(false);
        setQuery('');
      }
    };

    const handleViewportChange = () => {
      updateMenuPosition();
    };

    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleEscape);
    window.addEventListener('resize', handleViewportChange);
    window.addEventListener('scroll', handleViewportChange, true);

    const timer = setTimeout(() => {
      searchInputRef.current?.focus();
    }, 10);

    return () => {
      clearTimeout(timer);
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleEscape);
      window.removeEventListener('resize', handleViewportChange);
      window.removeEventListener('scroll', handleViewportChange, true);
    };
  }, [isOpen]);

  const handleToggle = () => {
    if (disabled) return;
    setIsOpen((prev) => {
      const next = !prev;
      if (!next) {
        setQuery('');
      } else {
        updateMenuPosition();
      }
      return next;
    });
  };

  const handleSelect = (nextValue) => {
    onChange(nextValue);
    setIsOpen(false);
    setQuery('');
  };

  const dropdownMenu =
    isOpen && !disabled && typeof document !== 'undefined'
      ? createPortal(
          <div
            ref={menuRef}
            style={menuStyle || undefined}
            className="z-[70] bg-white border border-slate-200 rounded-xl shadow-xl flex flex-col overflow-hidden"
          >
            <div className="p-2 border-b border-slate-100 bg-slate-50/80 shrink-0">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onMouseDown={(e) => e.stopPropagation()}
                  placeholder={searchPlaceholder}
                  className="w-full pl-8 pr-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-800 outline-none focus:border-indigo-600 focus:ring-2 focus:ring-indigo-500/20"
                />
              </div>
            </div>

            <div className="overflow-y-auto overscroll-contain divide-y divide-slate-50 flex-1">
              {emptyOptionLabel && (
                <button
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    handleSelect('');
                  }}
                  className={`w-full px-3 py-2 text-xs text-left flex items-center justify-between gap-2 hover:bg-slate-50 transition ${
                    String(value ?? '') === ''
                      ? 'bg-indigo-50/60 text-indigo-700 font-semibold'
                      : 'text-slate-500'
                  }`}
                >
                  <span className="truncate">{emptyOptionLabel}</span>
                  {String(value ?? '') === '' && (
                    <Check className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                  )}
                </button>
              )}

              {filteredOptions.length > 0 ? (
                filteredOptions.map((opt, idx) => {
                  const rawVal = getOptionValue(opt);
                  const strVal = String(rawVal ?? '');
                  const isSelected = strVal !== '' && strVal === String(value ?? '');
                  const subLabel = getOptionSubLabel ? getOptionSubLabel(opt) : null;

                  return (
                    <button
                      key={strVal !== '' ? strVal : `opt-${idx}`}
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        handleSelect(rawVal);
                      }}
                      className={`w-full px-3 py-2 text-sm text-left flex items-center justify-between gap-2 hover:bg-slate-50 transition ${
                        isSelected
                          ? 'bg-indigo-50/60 text-indigo-700 font-medium'
                          : 'text-slate-700'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="truncate">{getOptionLabel(opt)}</div>
                        {subLabel && (
                          <div className="text-[11px] font-mono text-slate-400 truncate mt-0.5">
                            {subLabel}
                          </div>
                        )}
                      </div>
                      {isSelected && <Check className="w-4 h-4 text-indigo-600 shrink-0" />}
                    </button>
                  );
                })
              ) : (
                <div className="px-3 py-4 text-xs text-slate-400 text-center">
                  No matching options found.
                </div>
              )}
            </div>
          </div>,
          document.body
        )
      : null;

  return (
    <div className="relative w-full min-w-0">
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        onClick={handleToggle}
        className={`w-full px-3 py-2 text-sm text-left border rounded-lg flex items-center justify-between gap-2 outline-none transition ${
          disabled
            ? 'bg-slate-50/80 text-slate-500 border-slate-200 cursor-not-allowed'
            : hasError
            ? 'bg-white text-slate-800 border-red-500 focus:ring-2 focus:ring-red-500/20'
            : 'bg-white text-slate-800 border-slate-200 hover:border-slate-300 focus:border-indigo-600 focus:ring-2 focus:ring-indigo-500/20'
        }`}
      >
        <div className="min-w-0 flex-1">
          <div className={`truncate ${!selectedOption ? 'text-slate-400' : 'text-slate-800'}`}>
            {selectedOption ? getOptionLabel(selectedOption) : placeholder}
          </div>
          {selectedSubLabel && (
            <div className="text-[11px] font-mono text-slate-400 truncate mt-0.5">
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
      {dropdownMenu}
    </div>
  );
}

export function SoftwareLicenseModal({
  isOpen,
  onClose,
  mode = 'create',
  initialData = null,
  items = [],
  properties = [],
  suppliers = [],
}) {
  const isViewOnly = mode === 'view';
  const isEdit = mode === 'edit';

  const activeToastIdRef = useRef(null);
  const isMountedRef = useRef(true);

  const { data, setData, post, put, processing, errors, clearErrors } =
    useForm(DEFAULT_VALUES);

  // Clears any in-flight toast when a 403 response interrupts the request
  const dismissActiveToast = () => {
    if (activeToastIdRef.current !== null) {
      toast.dismiss(activeToastIdRef.current);
      activeToastIdRef.current = null;
    }
  };

  useEffect(() => {
    isMountedRef.current = true;

    const removeInvalidListener = router.on('invalid', (event) => {
      if (event.detail?.response?.status === 403) {
        dismissActiveToast();
      }
    });

    return () => {
      isMountedRef.current = false;
      removeInvalidListener();
      dismissActiveToast();
    };
  }, []);

  // Close modal with Escape when open
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  // Populates or resets form fields whenever the modal opens or switches records
  useEffect(() => {
    if (!isOpen) return;
    clearErrors();

    if (initialData && (isEdit || isViewOnly)) {
      setData({
        software_name: initialData.software_name ?? '',
        license_key: initialData.license_key ?? '',
        license_type: initialData.license_type ?? 'Subscription',
        billing_cycle: initialData.billing_cycle ?? 'Annual',
        seats_total: initialData.seats_total ?? 1,
        seats_used: initialData.seats_used ?? 0,
        start_date: initialData.start_date ? String(initialData.start_date).slice(0, 10) : '',
        renewal_date: initialData.renewal_date
          ? String(initialData.renewal_date).slice(0, 10)
          : '',
        status: initialData.status ?? 'Active',
        item_id: initialData.item_id ?? '',
        property_id: initialData.property_id ?? '',
        supplier_id: initialData.supplier_id ?? '',
        notes: initialData.notes ?? '',
      });
    } else {
      setData({ ...DEFAULT_VALUES });
    }
  }, [isOpen, mode, initialData]);

  if (!isOpen) return null;

  const safeItems = Array.isArray(items) ? items : [];
  const safeProperties = Array.isArray(properties) ? properties : [];
  const safeSuppliers = Array.isArray(suppliers) ? suppliers : [];

  const licenseTypeOptions = LICENSE_TYPES.map((type) => ({ id: type, name: type }));
  const billingCycleOptions = BILLING_CYCLES.map((cycle) => ({ id: cycle, name: cycle }));
  const statusOptions = LICENSE_STATUSES.map((st) => ({ id: st, name: st }));

  const seatsUsedNum = Math.max(0, Number(data.seats_used) || 0);
  const seatsTotalNum = Math.max(1, Number(data.seats_total) || 1);
  const seatsAvailable = Math.max(0, seatsTotalNum - seatsUsedNum);
  const seatsOverAllocated = seatsUsedNum > seatsTotalNum;

  // Updates a single form field and clears its previous validation error if present
  const handleFieldChange = (field, value) => {
    setData(field, value);
    if (errors[field]) {
      clearErrors(field);
    }
  };

  // Automatically sets status to Expired when a past renewal/expiration date is chosen
  const handleRenewalDateChange = (nextDate) => {
    const isPastDate =
      Boolean(nextDate) &&
      String(nextDate).slice(0, 10) < new Date().toISOString().slice(0, 10);
    const isManuallyStopped = ['Cancelled', 'Suspended'].includes(data.status);

    if (isPastDate && !isManuallyStopped && data.status !== 'Expired') {
      setData((prev) => ({
        ...prev,
        renewal_date: nextDate,
        status: 'Expired',
      }));
      if (errors.renewal_date) {
        clearErrors('renewal_date');
      }
      if (errors.status) {
        clearErrors('status');
      }
      return;
    }

    handleFieldChange('renewal_date', nextDate);
  };

  // Submits create or update requests with toast feedback
  const handleSubmit = (e) => {
    e.preventDefault();
    if (isViewOnly || processing) return;

    const label = data.software_name.trim() || 'Software subscription';
    dismissActiveToast();

    if (mode === 'create') {
      const toastId = toast.loading('Saving software subscription...');
      activeToastIdRef.current = toastId;

      post(route('softwarelicenses.store'), {
        preserveScroll: true,
        onSuccess: () => {
          if (!isMountedRef.current) return;
          setData({ ...DEFAULT_VALUES });
          onClose();
          toast.success(`"${label}" added to software subscriptions.`, { id: toastId });
          activeToastIdRef.current = null;
        },
        onError: () => {
          if (!isMountedRef.current) return;
          toast.error('Failed to save software subscription. Please check the fields.', {
            id: toastId,
          });
          activeToastIdRef.current = null;
        },
      });
    } else {
      const recordId = initialData?.id;
      if (!recordId) return;

      const toastId = toast.loading('Updating software subscription...');
      activeToastIdRef.current = toastId;

      put(route('softwarelicenses.update', recordId), {
        preserveScroll: true,
        onSuccess: () => {
          if (!isMountedRef.current) return;
          onClose();
          toast.success(`"${label}" updated.`, { id: toastId });
          activeToastIdRef.current = null;
        },
        onError: () => {
          if (!isMountedRef.current) return;
          toast.error('Failed to update software subscription. Please check the fields.', {
            id: toastId,
          });
          activeToastIdRef.current = null;
        },
      });
    }
  };

  return (
    <div
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 backdrop-blur-[2px] p-3 sm:p-4"
    >
      <div className="bg-white rounded-xl shadow-2xl border border-slate-200/90 w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden">
        <div className="px-6 py-3.5 bg-slate-50/90 border-b border-slate-200/80 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2">
            <span className="w-7 h-7 rounded-lg bg-indigo-50 border border-indigo-100 flex items-center justify-center shrink-0">
              <KeyRound className="w-4 h-4 text-indigo-600" />
            </span>
            <h3 className="text-sm font-semibold text-slate-800">
              {mode === 'create' && 'Add Software Subscription'}
              {isEdit && 'Edit Software Subscription'}
              {isViewOnly && 'Software Subscription Details'}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-1.5 text-slate-400 hover:text-slate-600 hover:bg-slate-200/60 rounded-lg transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form
          onSubmit={handleSubmit}
          className="px-6 py-5 space-y-5 text-sm overflow-y-auto overscroll-contain flex-1"
          noValidate
        >
          {/* Row 1: Plan & Status */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <div className="sm:col-span-2 lg:col-span-2">
              <label className="block text-xs font-semibold text-slate-600 uppercase tracking-wide mb-1.5">
                Software / Plan Name *
              </label>
              <input
                type="text"
                disabled={isViewOnly}
                value={data.software_name}
                onChange={(e) => handleFieldChange('software_name', e.target.value)}
                placeholder="e.g. Microsoft 365 Business Standard"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white text-slate-800 placeholder:text-slate-400 outline-none transition hover:border-slate-300 focus:border-indigo-600 focus:ring-2 focus:ring-indigo-500/20 disabled:bg-slate-50/80 disabled:text-slate-500"
              />
              {errors.software_name && (
                <p className="text-xs text-red-500 mt-1">{errors.software_name}</p>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 uppercase tracking-wide mb-1.5">
                Status *
              </label>
              <SearchableSelect
                value={data.status}
                onChange={(val) => handleFieldChange('status', val || 'Active')}
                options={statusOptions}
                placeholder="Select status..."
                searchPlaceholder="Search status..."
                disabled={isViewOnly}
                hasError={Boolean(errors.status)}
              />
              {errors.status && (
                <p className="text-xs text-red-500 mt-1">{errors.status}</p>
              )}
            </div>
          </div>

          {/* Row 2: License & Billing */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 pt-4 border-t border-slate-100">
            <div>
              <label className="block text-xs font-semibold text-slate-600 uppercase tracking-wide mb-1.5">
                License Type *
              </label>
              <SearchableSelect
                value={data.license_type}
                onChange={(val) => handleFieldChange('license_type', val || 'Subscription')}
                options={licenseTypeOptions}
                placeholder="Select license type..."
                searchPlaceholder="Search license type..."
                disabled={isViewOnly}
                hasError={Boolean(errors.license_type)}
              />
              {errors.license_type && (
                <p className="text-xs text-red-500 mt-1">{errors.license_type}</p>
              )}
            </div>

            <div>
              <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-600 uppercase tracking-wide mb-1.5">
                <span>Billing Cycle</span>
                <RefreshCcw className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              </label>
              <SearchableSelect
                value={data.billing_cycle}
                onChange={(val) => handleFieldChange('billing_cycle', val)}
                options={billingCycleOptions}
                placeholder="Select billing cycle..."
                emptyOptionLabel="None / Not Applicable"
                searchPlaceholder="Search billing cycle..."
                disabled={isViewOnly}
                hasError={Boolean(errors.billing_cycle)}
              />
              {errors.billing_cycle && (
                <p className="text-xs text-red-500 mt-1">{errors.billing_cycle}</p>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 uppercase tracking-wide mb-1.5">
                License Key / Account Ref
              </label>
              <input
                type="text"
                disabled={isViewOnly}
                value={data.license_key}
                onChange={(e) => handleFieldChange('license_key', e.target.value)}
                placeholder="Optional key or admin portal ID"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg font-mono bg-white text-slate-800 placeholder:font-sans placeholder:text-slate-400 outline-none transition hover:border-slate-300 focus:border-indigo-600 focus:ring-2 focus:ring-indigo-500/20 disabled:bg-slate-50/80 disabled:text-slate-500"
              />
            </div>
          </div>

          {/* Row 3: Seats & Start Date */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 pt-4 border-t border-slate-100">
            <div>
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <label className="text-xs font-semibold text-slate-600 uppercase tracking-wide">
                  Seats Used *
                </label>
                <span
                  className={`text-xs ${
                    seatsOverAllocated ? 'text-red-500' : 'text-slate-400'
                  }`}
                >
                  {seatsOverAllocated
                    ? 'Exceeds total seats'
                    : `${seatsAvailable} available`}
                </span>
              </div>
              <input
                type="number"
                min="0"
                disabled={isViewOnly}
                value={data.seats_used}
                onChange={(e) => handleFieldChange('seats_used', Number(e.target.value))}
                className={`w-full px-3 py-2 text-sm border rounded-lg bg-white text-slate-800 outline-none transition focus:ring-2 disabled:bg-slate-50/80 disabled:text-slate-500 ${
                  seatsOverAllocated || errors.seats_used
                    ? 'border-red-500 focus:ring-red-500/20'
                    : 'border-slate-200 hover:border-slate-300 focus:border-indigo-600 focus:ring-2 focus:ring-indigo-500/20'
                }`}
              />
              {errors.seats_used && (
                <p className="text-xs text-red-500 mt-1">{errors.seats_used}</p>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 uppercase tracking-wide mb-1.5">
                Total Seats *
              </label>
              <input
                type="number"
                min="1"
                disabled={isViewOnly}
                value={data.seats_total}
                onChange={(e) => handleFieldChange('seats_total', Number(e.target.value))}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white text-slate-800 outline-none transition hover:border-slate-300 focus:border-indigo-600 focus:ring-2 focus:ring-indigo-500/20 disabled:bg-slate-50/80 disabled:text-slate-500"
              />
              {errors.seats_total && (
                <p className="text-xs text-red-500 mt-1">{errors.seats_total}</p>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 uppercase tracking-wide mb-1.5">
                Start Date
              </label>
              <input
                type="date"
                disabled={isViewOnly}
                value={data.start_date}
                onChange={(e) => handleFieldChange('start_date', e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white text-slate-800 outline-none transition hover:border-slate-300 focus:border-indigo-600 focus:ring-2 focus:ring-indigo-500/20 disabled:bg-slate-50/80 disabled:text-slate-500"
              />
            </div>
          </div>

          {/* Row 4: Renewal & Scope */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 pt-4 border-t border-slate-100">
            <div>
              <label className="block text-xs font-semibold text-slate-600 uppercase tracking-wide mb-1.5">
                Renewal / Expiration Date
              </label>
              <input
                type="date"
                disabled={isViewOnly}
                value={data.renewal_date}
                onChange={(e) => handleRenewalDateChange(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white text-slate-800 outline-none transition hover:border-slate-300 focus:border-indigo-600 focus:ring-2 focus:ring-indigo-500/20 disabled:bg-slate-50/80 disabled:text-slate-500"
              />
              {errors.renewal_date && (
                <p className="text-xs text-red-500 mt-1">{errors.renewal_date}</p>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 uppercase tracking-wide mb-1.5">
                Property
              </label>
              <SearchableSelect
                value={data.property_id}
                onChange={(val) => handleFieldChange('property_id', val)}
                options={safeProperties}
                placeholder="All / Shared"
                emptyOptionLabel="All / Shared"
                searchPlaceholder="Search property..."
                disabled={isViewOnly}
                hasError={Boolean(errors.property_id)}
              />
              {errors.property_id && (
                <p className="text-xs text-red-500 mt-1">{errors.property_id}</p>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 uppercase tracking-wide mb-1.5">
                Supplier
              </label>
              <SearchableSelect
                value={data.supplier_id}
                onChange={(val) => handleFieldChange('supplier_id', val)}
                options={safeSuppliers}
                placeholder="Select Supplier..."
                emptyOptionLabel="Select Supplier..."
                searchPlaceholder="Search supplier..."
                disabled={isViewOnly}
                hasError={Boolean(errors.supplier_id)}
              />
              {errors.supplier_id && (
                <p className="text-xs text-red-500 mt-1">{errors.supplier_id}</p>
              )}
            </div>
          </div>

          {/* Row 5: Catalog & Notes */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 pt-4 border-t border-slate-100">
            <div className="sm:col-span-2 lg:col-span-3">
              <label className="block text-xs font-semibold text-slate-600 uppercase tracking-wide mb-1.5">
                Catalog Item Reference
              </label>
              <SearchableSelect
                value={data.item_id}
                onChange={(val) => handleFieldChange('item_id', val)}
                options={safeItems}
                getOptionLabel={(item) => item.item_name}
                getOptionSubLabel={(item) => getItemSku(item)}
                placeholder="None / Standalone Subscription"
                emptyOptionLabel="None / Standalone Subscription"
                searchPlaceholder="Search catalog item or SKU..."
                disabled={isViewOnly}
                hasError={Boolean(errors.item_id)}
              />
              {errors.item_id && (
                <p className="text-xs text-red-500 mt-1">{errors.item_id}</p>
              )}
            </div>

            <div className="sm:col-span-2 lg:col-span-3">
              <label className="block text-xs font-semibold text-slate-600 uppercase tracking-wide mb-1.5">
                Notes
              </label>
              <textarea
                rows={2}
                disabled={isViewOnly}
                value={data.notes}
                onChange={(e) => handleFieldChange('notes', e.target.value)}
                placeholder="Billing account details, renewal notes, or department notes..."
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white text-slate-800 placeholder:text-slate-400 outline-none transition hover:border-slate-300 focus:border-indigo-600 focus:ring-2 focus:ring-indigo-500/20 disabled:bg-slate-50/80 disabled:text-slate-500"
              />
            </div>
          </div>

          <div className="pt-4 border-t border-slate-200/80 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium text-slate-600 hover:text-slate-800 hover:bg-slate-100 rounded-lg transition border border-slate-200 bg-white"
            >
              {isViewOnly ? 'Close' : 'Cancel'}
            </button>
            {!isViewOnly && (
              <button
                type="submit"
                disabled={processing}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg shadow-sm transition disabled:opacity-50"
              >
                <CheckCircle2 className="w-4 h-4" />
                {processing
                  ? mode === 'create'
                    ? 'Saving...'
                    : 'Updating...'
                  : mode === 'create'
                  ? 'Save Subscription'
                  : 'Save Changes'}
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}