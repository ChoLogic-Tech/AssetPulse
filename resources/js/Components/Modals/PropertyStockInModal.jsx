// Import React hooks and portal helper for rendering floating dropdowns outside scroll containers
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
// Import icons for modal actions, serial tracking, software licenses, warranty, and dropdown controls
import {
  X,
  ArrowDownLeft,
  CheckCircle2,
  Cpu,
  KeyRound,
  ShieldCheck,
  PlusCircle,
  ChevronDown,
  Search,
  Check,
} from 'lucide-react';
// Import Inertia form helper and Sonner toast notifications
import { useForm } from '@inertiajs/react';
import { toast } from 'sonner';

// Return today's date in YYYY-MM-DD format for date input defaults
const getTodayDate = () => new Date().toISOString().split('T')[0];

// Normalize date values to YYYY-MM-DD for date inputs
const formatDateInput = (value) => {
  if (!value) return '';
  const match = String(value).trim().match(/^(\d{4}-\d{2}-\d{2})/);
  if (match) return match[1];
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return '';
  return parsed.toISOString().split('T')[0];
};

// Strip leading "RF" prefix so users only enter the number portion
const stripRfPrefix = (value) =>
  String(value ?? '').replace(/^RF\s*[-#]?\s*/i, '');

// Extract the base UOM text from an item object with sensible fallbacks
const getRawUom = (item) => item?.uom_name || item?.uom || item?.uom_code || 'Unit';

// Detect whether a catalog item or license belongs to a software category/type
const isSoftwareCatalogItem = (item, selectedLicenseId = '', licenses = []) => {
  if (selectedLicenseId) return true;
  if (!item) return false;

  const textFields = [
    item.category_name,
    item.category,
    item.item_type,
    item.type,
    item.sku,
    item.sku_code,
    item.item_name,
    item.name,
  ]
    .filter(Boolean)
    .map((v) => String(v).toLowerCase());

  if (textFields.some((txt) => txt.includes('software') || txt.includes('license'))) {
    return true;
  }

  return Array.isArray(licenses) && licenses.some((lic) => String(lic?.item_id) === String(item.id));
};

// Detect whether a catalog item or asset unit is an asset item
const isAssetCatalogItem = (item, itemId = '', assetUnits = [], existingWarrantyByItem = {}) => {
  if (!item && !itemId) return false;

  const textFields = [
    item?.category_name,
    item?.category,
    item?.item_type,
    item?.type,
    item?.sku,
    item?.sku_code,
    item?.item_name,
    item?.name,
  ]
    .filter(Boolean)
    .map((v) => String(v).toLowerCase());

  const assetKeywords = [
    'asset',
    'switch',
    'ups',
    'laptop',
    'server',
    'router',
    'firewall',
    'monitor',
    'printer',
    'camera',
    'access point',
  ];

  if (textFields.some((txt) => assetKeywords.some((kw) => txt.includes(kw)))) {
    return true;
  }

  const targetId = String(item?.id ?? itemId);
  const hasAssetUnit =
    Array.isArray(assetUnits) && assetUnits.some((u) => String(u?.item_id) === targetId);
  const hasWarrantyRecord = Boolean(
    existingWarrantyByItem &&
      (existingWarrantyByItem[targetId] ?? existingWarrantyByItem[Number(targetId)])
  );

  return hasAssetUnit || hasWarrantyRecord;
};

// Convert a UOM label to singular or plural based on count while keeping uppercase style if needed
const pluralizeUom = (label, count) => {
  const clean = String(label || 'Unit').trim();
  if (!clean) return 'Units';
  if (Math.abs(Number(count)) === 1) return clean;

  const isAllUpper = clean === clean.toUpperCase() && /[A-Z]/.test(clean);
  const lower = clean.toLowerCase();

  if (
    lower.endsWith('s') &&
    !lower.endsWith('ss') &&
    !['box', 'pcs'].includes(lower)
  ) {
    return clean;
  }

  if (
    lower.endsWith('x') ||
    lower.endsWith('z') ||
    lower.endsWith('ch') ||
    lower.endsWith('sh') ||
    lower.endsWith('ss')
  ) {
    return isAllUpper ? `${clean}ES` : `${clean}es`;
  }

  if (lower.endsWith('ce')) {
    return isAllUpper ? `${clean}S` : `${clean}s`;
  }

  return isAllUpper ? `${clean}S` : `${clean}s`;
};

// Custom searchable dropdown component that renders its menu in document.body via portal
function SearchableSelect({
  value,
  onChange,
  options = [],
  placeholder = 'Select...',
  searchPlaceholder = 'Search...',
  disabled = false,
  required = false,
  getOptionValue = (opt) => opt.id,
  getOptionLabel = (opt) => opt.name,
  getOptionSubLabel = null,
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [menuStyle, setMenuStyle] = useState({});

  const containerRef = useRef(null);
  const triggerRef = useRef(null);
  const dropdownRef = useRef(null);
  const searchInputRef = useRef(null);

  const updateMenuPosition = useCallback(() => {
    if (!triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    const menuHeight = 248;
    const spaceBelow = window.innerHeight - rect.bottom;
    const maxDropdownHeight = Math.max(120, Math.min(menuHeight, spaceBelow - 12));

    setMenuStyle({
      position: 'fixed',
      left: `${Math.max(8, rect.left)}px`,
      width: `${rect.width}px`,
      top: `${rect.bottom + 4}px`,
      bottom: 'auto',
      maxHeight: `${maxDropdownHeight}px`,
      zIndex: 9999,
    });
  }, []);

  useEffect(() => {
    if (!open) return;

    const handleClickOutside = (e) => {
      const clickedInsideTrigger = containerRef.current?.contains(e.target);
      const clickedInsideMenu = dropdownRef.current?.contains(e.target);
      if (!clickedInsideTrigger && !clickedInsideMenu) {
        setOpen(false);
        setQuery('');
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    updateMenuPosition();
    if (searchInputRef.current) {
      searchInputRef.current.focus();
    }

    const handleViewportChange = () => updateMenuPosition();
    window.addEventListener('resize', handleViewportChange);
    window.addEventListener('scroll', handleViewportChange, true);

    return () => {
      window.removeEventListener('resize', handleViewportChange);
      window.removeEventListener('scroll', handleViewportChange, true);
    };
  }, [open, updateMenuPosition]);

  const filteredOptions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter((opt) => {
      const label = String(getOptionLabel(opt) ?? '').toLowerCase();
      const sub = getOptionSubLabel ? String(getOptionSubLabel(opt) ?? '').toLowerCase() : '';
      return label.includes(q) || sub.includes(q);
    });
  }, [options, query, getOptionLabel, getOptionSubLabel]);

  const selectedOption = options.find((opt) => String(getOptionValue(opt)) === String(value));

  const handleSelect = (nextValue) => {
    onChange(nextValue);
    setOpen(false);
    setQuery('');
  };

  return (
    <div ref={containerRef} className="relative">
      {required && (
        <input
          type="text"
          tabIndex={-1}
          value={value ?? ''}
          onChange={() => {}}
          required
          aria-hidden="true"
          className="sr-only"
        />
      )}

      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        onClick={() => {
          if (disabled) return;
          if (!open) updateMenuPosition();
          setOpen((prev) => !prev);
        }}
        className={`w-full px-3 py-1.5 sm:py-2 text-sm border rounded-lg outline-none flex items-center justify-between gap-2 text-left transition ${
          disabled
            ? 'bg-slate-100 border-slate-200 text-slate-500 cursor-not-allowed'
            : open
            ? 'bg-white border-indigo-600 ring-2 ring-indigo-500/15 cursor-pointer'
            : 'bg-white border-slate-200 hover:border-slate-300 text-slate-800 cursor-pointer'
        }`}
      >
        <span className={`truncate ${selectedOption ? 'text-slate-800' : 'text-slate-400'}`}>
          {selectedOption ? getOptionLabel(selectedOption) : placeholder}
        </span>
        <ChevronDown
          className={`w-4 h-4 text-slate-400 shrink-0 transition-transform ${
            open ? 'rotate-180 text-indigo-600' : ''
          }`}
        />
      </button>

      {open &&
        !disabled &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={dropdownRef}
            style={menuStyle}
            onMouseDown={(e) => e.stopPropagation()}
            className="bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden flex flex-col"
          >
            <div className="p-2 border-b border-slate-100 bg-slate-50/70 shrink-0">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={searchPlaceholder}
                  className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg outline-none focus:border-indigo-600"
                />
              </div>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto divide-y divide-slate-50">
              {filteredOptions.length > 0 ? (
                filteredOptions.map((opt) => {
                  const optVal = getOptionValue(opt);
                  const isSelected = String(optVal) === String(value);
                  const subLabel = getOptionSubLabel ? getOptionSubLabel(opt) : null;

                  return (
                    <button
                      key={String(optVal)}
                      type="button"
                      onClick={() => handleSelect(optVal)}
                      className={`w-full px-3 py-2 text-left text-xs flex items-center justify-between gap-2 transition cursor-pointer ${
                        isSelected
                          ? 'bg-indigo-50/80 text-indigo-900 font-semibold'
                          : 'text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="truncate">{getOptionLabel(opt)}</div>
                        {subLabel && (
                          <div className="text-[11px] text-slate-400 font-mono truncate">
                            {subLabel}
                          </div>
                        )}
                      </div>
                      {isSelected && <Check className="w-3.5 h-3.5 text-indigo-600 shrink-0" />}
                    </button>
                  );
                })
              ) : (
                <div className="px-3 py-4 text-center text-xs text-slate-400">
                  No matching options found.
                </div>
              )}
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}

// Modal for creating or editing a property stock-in entry in a landscape layout
export function PropertyStockInModal({
  isOpen,
  onClose,
  mode = 'create',
  initialData = null,
  isViewOnly = false,
  defaultPropertyId = '',
  items = [],
  suppliers = [],
  properties = [],
  locations = [],
  softwareLicenses = [],
  stockedLicenseIds = [],
  stockedLicenseKeys = [],
  assetUnits = [],
  existingWarrantyByItem = {},
  lastSuppliers = {},
}) {
  const [serialMode, setSerialMode] = useState('existing');
  const [newSerialsText, setNewSerialsText] = useState('');
  const [includeSoftwareLicense, setIncludeSoftwareLicense] = useState(false);
  const [clientErrors, setClientErrors] = useState({});

  const rfInputRef = useRef(null);
  const quantityInputRef = useRef(null);
  const receivedDateInputRef = useRef(null);
  const newSoftwareNameInputRef = useRef(null);

  const { data, setData, post, put, processing, reset, errors, clearErrors } = useForm({
    item_id: '',
    supplier_id: '',
    property_id: '',
    location_id: '',
    quantity: '',
    rf_number: '',
    invoice_number: '',
    received_date: getTodayDate(),
    remarks: '',
    warranty_expiration: '',
    software_license_id: '',
    new_software_name: '',
    license_key: '',
    license_type: 'Subscription',
    billing_cycle: 'Annual',
    license_seats: '',
    license_renewal_date: '',
    selected_asset_unit_ids: [],
    new_serial_numbers: [],
  });

  const matchedUserProperty = useMemo(() => {
    if (defaultPropertyId === null || defaultPropertyId === undefined || defaultPropertyId === '') {
      return null;
    }
    return properties.find((p) => String(p.id) === String(defaultPropertyId)) ?? null;
  }, [defaultPropertyId, properties]);

  const isPropertyLocked = mode !== 'edit' && Boolean(matchedUserProperty);

  const resolvedDefaultPropertyId = useMemo(() => {
    if (matchedUserProperty) return matchedUserProperty.id;
    return properties[0]?.id ?? '';
  }, [matchedUserProperty, properties]);

  useEffect(() => {
    if (!isOpen) return;
    clearErrors();
    setClientErrors({});
    setSerialMode('existing');
    setNewSerialsText('');
    setIncludeSoftwareLicense(false);

    if (mode === 'edit' && initialData) {
      setData({
        item_id: initialData.item_id ?? '',
        supplier_id: initialData.supplier_id ?? '',
        property_id: initialData.property_id ?? '',
        location_id: initialData.location_id ?? '',
        quantity: initialData.quantity ?? '',
        rf_number: stripRfPrefix(initialData.rf_number ?? ''),
        invoice_number: initialData.invoice_number ?? '',
        received_date: initialData.received_date
          ? String(initialData.received_date).split('T')[0]
          : getTodayDate(),
        remarks: initialData.remarks ?? '',
        warranty_expiration: formatDateInput(initialData.warranty_expiration),
        software_license_id: '',
        new_software_name: '',
        license_key: '',
        license_type: 'Subscription',
        billing_cycle: 'Annual',
        license_seats: '',
        license_renewal_date: '',
        selected_asset_unit_ids: [],
        new_serial_numbers: [],
      });
    } else {
      reset();
      setData('property_id', resolvedDefaultPropertyId);
      setData('location_id', '');
      setData('received_date', getTodayDate());
    }
  }, [isOpen, mode, initialData, resolvedDefaultPropertyId]);

  const propertyLocations = useMemo(() => {
    if (!data.property_id) return locations;
    return locations.filter((loc) => String(loc.property_id) === String(data.property_id));
  }, [locations, data.property_id]);

  const stockedIdSet = useMemo(
    () => new Set((stockedLicenseIds ?? []).map((id) => String(id))),
    [stockedLicenseIds]
  );

  const stockedKeySet = useMemo(
    () =>
      new Set(
        (stockedLicenseKeys ?? [])
          .map((k) => String(k ?? '').trim().toLowerCase())
          .filter(Boolean)
      ),
    [stockedLicenseKeys]
  );

  const matchingLicenses = useMemo(() => {
    if (!Array.isArray(softwareLicenses)) return [];
    const byItem = data.item_id
      ? softwareLicenses.filter((lic) => String(lic.item_id) === String(data.item_id))
      : softwareLicenses;

    return byItem.filter((lic) => {
      if (!lic) return false;
      const isStockedById = stockedIdSet.has(String(lic.id));
      const normalizedKey = String(lic.license_key ?? '').trim().toLowerCase();
      const isStockedByKey = normalizedKey !== '' && stockedKeySet.has(normalizedKey);
      return !isStockedById && !isStockedByKey;
    });
  }, [softwareLicenses, data.item_id, stockedIdSet, stockedKeySet]);

  const licenseOptions = useMemo(
    () => [{ id: '', software_name: 'Create New Software License...' }, ...matchingLicenses],
    [matchingLicenses]
  );

  // Filter available, unlinked serialized units that match the selected item and active property
  const matchingSerials = useMemo(() => {
    if (!data.item_id || !Array.isArray(assetUnits)) return [];
    const activePropId = data.property_id || resolvedDefaultPropertyId;

    return assetUnits.filter((unit) => {
      if (
        !unit ||
        String(unit.item_id) !== String(data.item_id) ||
        (unit.status ?? 'Available') !== 'Available' ||
        Boolean(unit.stock_in_log_id)
      ) {
        return false;
      }

      if (activePropId !== '' && activePropId !== null && activePropId !== undefined) {
        return String(unit.property_id) === String(activePropId);
      }

      return true;
    });
  }, [assetUnits, data.item_id, data.property_id, resolvedDefaultPropertyId]);

  // Get full unit objects for currently checked existing serial numbers
  const selectedExistingUnits = useMemo(() => {
    if (serialMode !== 'existing' || data.selected_asset_unit_ids.length === 0) {
      return [];
    }
    return matchingSerials.filter((u) =>
      data.selected_asset_unit_ids.some((id) => String(id) === String(u.id))
    );
  }, [serialMode, data.selected_asset_unit_ids, matchingSerials]);

  // Summarize warranty state across selected units (preserves existing warranties and detects partial coverage)
  const selectedWarrantySummary = useMemo(() => {
    if (selectedExistingUnits.length === 0) {
      return { withWarrantyCount: 0, withoutWarrantyCount: 0, singleDate: '' };
    }

    const dates = selectedExistingUnits
      .map((u) => formatDateInput(u.warranty_expiration))
      .filter(Boolean);
    const uniqueDates = Array.from(new Set(dates));

    return {
      withWarrantyCount: dates.length,
      withoutWarrantyCount: selectedExistingUnits.length - dates.length,
      singleDate: uniqueDates.length === 1 ? uniqueDates[0] : '',
    };
  }, [selectedExistingUnits]);

  // Resolve warranty date from selected units or item/property defaults
  const existingItemWarranty = useMemo(() => {
    if (!data.item_id) return '';

    if (selectedWarrantySummary.singleDate) {
      return selectedWarrantySummary.singleDate;
    }

    const unitWithWarranty = matchingSerials.find((u) => u.warranty_expiration);
    if (unitWithWarranty?.warranty_expiration) {
      return formatDateInput(unitWithWarranty.warranty_expiration);
    }

    const activePropId = data.property_id || resolvedDefaultPropertyId;
    const scopedKey = activePropId ? `${data.item_id}:${activePropId}` : '';
    const fromMap =
      (scopedKey ? existingWarrantyByItem?.[scopedKey] : '') ??
      existingWarrantyByItem?.[data.item_id] ??
      existingWarrantyByItem?.[String(data.item_id)] ??
      '';
    return formatDateInput(fromMap);
  }, [
    data.item_id,
    data.property_id,
    resolvedDefaultPropertyId,
    selectedWarrantySummary,
    matchingSerials,
    existingWarrantyByItem,
  ]);

  const distinctSelectedSupplierIds = useMemo(() => {
    const ids = selectedExistingUnits
      .map((u) => u.supplier_id)
      .filter((id) => id !== null && id !== undefined && id !== '')
      .map((id) => String(id));
    return Array.from(new Set(ids));
  }, [selectedExistingUnits]);

  const hasMixedUnitSuppliers = distinctSelectedSupplierIds.length > 1;
  const lockedSupplierId =
    distinctSelectedSupplierIds.length === 1 ? distinctSelectedSupplierIds[0] : '';

  useEffect(() => {
    if (serialMode !== 'existing' || data.selected_asset_unit_ids.length === 0) {
      return;
    }

    if (lockedSupplierId !== '' && String(data.supplier_id ?? '') !== lockedSupplierId) {
      setData('supplier_id', lockedSupplierId);
    } else if (hasMixedUnitSuppliers) {
      setData('supplier_id', '');
    }
  }, [
    serialMode,
    data.selected_asset_unit_ids,
    lockedSupplierId,
    hasMixedUnitSuppliers,
    data.supplier_id,
    setData,
  ]);

  const parsedNewSerials = useMemo(() => {
    return Array.from(
      new Set(
        newSerialsText
          .split(/[\n,]+/)
          .map((s) => s.trim())
          .filter(Boolean)
      )
    );
  }, [newSerialsText]);

  const supplierOptions = useMemo(
    () => [{ id: '', name: 'Select Supplier (Optional)...' }, ...suppliers],
    [suppliers]
  );

  const locationOptions = useMemo(
    () => [{ id: '', name: 'Select Location / Room (Optional)...' }, ...propertyLocations],
    [propertyLocations]
  );

  const supplierNameMap = useMemo(() => {
    const map = new Map();
    suppliers.forEach((s) => map.set(String(s.id), s.name));
    return map;
  }, [suppliers]);

  const suggestedSupplier = useMemo(() => {
    if (!data.item_id || !lastSuppliers) return null;
    const entry =
      lastSuppliers[data.item_id] ?? lastSuppliers[String(data.item_id)];
    if (!entry?.supplier_id) return null;

    const foundName = supplierNameMap.get(String(entry.supplier_id));
    return {
      id: entry.supplier_id,
      name: entry.supplier_name || foundName || 'Previous Supplier',
    };
  }, [data.item_id, lastSuppliers, supplierNameMap]);

  const selectedItem = items.find((i) => String(i.id) === String(data.item_id));
  const isSoftwareItem =
    Boolean(data.item_id) &&
    isSoftwareCatalogItem(selectedItem, data.software_license_id, softwareLicenses);
  const isAssetItem =
    Boolean(data.item_id) &&
    !isSoftwareItem &&
    isAssetCatalogItem(selectedItem, data.item_id, assetUnits, existingWarrantyByItem);

  const activeSoftwareLicense = useMemo(() => {
    if (!includeSoftwareLicense || !data.software_license_id) return null;
    return (
      matchingLicenses.find((lic) => String(lic.id) === String(data.software_license_id)) ?? null
    );
  }, [includeSoftwareLicense, data.software_license_id, matchingLicenses]);

  const isLicenseSupplierLocked = Boolean(
    includeSoftwareLicense &&
      activeSoftwareLicense &&
      activeSoftwareLicense.supplier_id !== null &&
      activeSoftwareLicense.supplier_id !== undefined &&
      activeSoftwareLicense.supplier_id !== ''
  );

  const isSupplierLocked = lockedSupplierId !== '' || isLicenseSupplierLocked;

  const maxSoftwareSeats = useMemo(() => {
    if (!includeSoftwareLicense) return null;
    if (activeSoftwareLicense) {
      return Number(activeSoftwareLicense.seats_total ?? 0);
    }
    if (!data.software_license_id && data.license_seats !== '') {
      const parsedSeats = Number(data.license_seats);
      return Number.isFinite(parsedSeats) && parsedSeats > 0 ? parsedSeats : null;
    }
    return null;
  }, [includeSoftwareLicense, activeSoftwareLicense, data.software_license_id, data.license_seats]);

  const showSerializedSection = Boolean(data.item_id) && !isViewOnly && !isSoftwareItem;
  const showExistingSerials =
    showSerializedSection && serialMode === 'existing' && matchingSerials.length > 0;
  const hasSelectedExisting =
    showSerializedSection && serialMode === 'existing' && data.selected_asset_unit_ids.length > 0;
  const hasNewSerials =
    showSerializedSection && serialMode === 'new' && parsedNewSerials.length > 0;
  const isQuantityAutoSynced = hasSelectedExisting || hasNewSerials;

  if (!isOpen) return null;

  const baseUom = getRawUom(selectedItem);
  const qtyCount = Number(data.quantity === '' ? 2 : data.quantity);
  const displayQtyUom = pluralizeUom(baseUom, qtyCount);
  const selectedCount = data.selected_asset_unit_ids.length;
  const newSerialCount = parsedNewSerials.length;

  const itemLabel = selectedItem
    ? `${selectedItem.item_name}${selectedItem.sku ? ` (${selectedItem.sku})` : ''}`
    : data.rf_number ? `RF - ${stripRfPrefix(data.rf_number)}` : 'Property Stock-In';

  const handlePropertyChange = (nextPropertyId) => {
    if (isPropertyLocked) return;
    setData((prev) => ({
      ...prev,
      property_id: nextPropertyId,
      location_id: '',
      selected_asset_unit_ids: [],
    }));
  };

  // Reset serial/license fields and pre-fill renewal date, supplier, and license seat cap without mutating seats_total
  const handleItemChange = (nextItemId) => {
    setNewSerialsText('');
    const nextItem = items.find((i) => String(i.id) === String(nextItemId));
    const nextIsSoftware =
      Boolean(nextItemId) && isSoftwareCatalogItem(nextItem, '', softwareLicenses);
    const matchingForItem = Array.isArray(softwareLicenses)
      ? softwareLicenses.filter((lic) => {
          if (String(lic.item_id) !== String(nextItemId)) return false;
          const isStockedById = stockedIdSet.has(String(lic.id));
          const normalizedKey = String(lic.license_key ?? '').trim().toLowerCase();
          const isStockedByKey = normalizedKey !== '' && stockedKeySet.has(normalizedKey);
          return !isStockedById && !isStockedByKey;
        })
      : [];
    const defaultLicense = matchingForItem[0] ?? null;
    const defaultLicenseSeats =
      defaultLicense && Number(defaultLicense.seats_total) > 0
        ? Number(defaultLicense.seats_total)
        : '';
    const lastSupplierForItem =
      nextItemId && lastSuppliers
        ? (lastSuppliers[nextItemId] ?? lastSuppliers[String(nextItemId)])?.supplier_id ?? ''
        : '';
    const nextSupplierId =
      nextIsSoftware && defaultLicense?.supplier_id
        ? defaultLicense.supplier_id
        : lastSupplierForItem;
    const activePropId = data.property_id || resolvedDefaultPropertyId;
    const scopedKey = activePropId ? `${nextItemId}:${activePropId}` : '';
    const nextWarranty = formatDateInput(
      (scopedKey ? existingWarrantyByItem?.[scopedKey] : '') ??
        existingWarrantyByItem?.[nextItemId] ??
        existingWarrantyByItem?.[String(nextItemId)] ??
        assetUnits.find(
          (u) =>
            String(u?.item_id) === String(nextItemId) &&
            u?.warranty_expiration &&
            (!activePropId || String(u?.property_id) === String(activePropId))
        )?.warranty_expiration ??
        ''
    );

    setIncludeSoftwareLicense(nextIsSoftware);
    setData((prev) => ({
      ...prev,
      item_id: nextItemId,
      supplier_id: nextSupplierId,
      warranty_expiration: nextWarranty,
      software_license_id: nextIsSoftware ? (defaultLicense?.id ?? '') : '',
      new_software_name: nextIsSoftware ? prev.new_software_name : '',
      license_key: nextIsSoftware ? prev.license_key : '',
      license_seats: nextIsSoftware ? '' : '',
      license_renewal_date: nextIsSoftware
        ? formatDateInput(defaultLicense?.renewal_date)
        : '',
      selected_asset_unit_ids: [],
      new_serial_numbers: [],
      quantity: nextIsSoftware && defaultLicenseSeats !== '' ? defaultLicenseSeats : prev.quantity,
    }));
  };

  const handleSwitchSerialMode = (nextMode) => {
    setSerialMode(nextMode);
    setNewSerialsText('');
    setData((prev) => ({
      ...prev,
      supplier_id: '',
      selected_asset_unit_ids: [],
      new_serial_numbers: [],
      quantity: '',
    }));
  };

  // Toggle a single existing serial unit while keeping existing unit warranties and allowing additions
  const handleToggleSerial = (unitId) => {
    setData((prev) => {
      const exists = prev.selected_asset_unit_ids.includes(unitId);
      const nextIds = exists
        ? prev.selected_asset_unit_ids.filter((id) => id !== unitId)
        : [...prev.selected_asset_unit_ids, unitId];

      const nextUnits = matchingSerials.filter((u) =>
        nextIds.some((id) => String(id) === String(u.id))
      );
      const nextDates = Array.from(
        new Set(nextUnits.map((u) => formatDateInput(u.warranty_expiration)).filter(Boolean))
      );

      const nextWarranty =
        nextDates.length === 1
          ? nextDates[0]
          : nextDates.length > 1
          ? ''
          : prev.warranty_expiration || existingItemWarranty;

      return {
        ...prev,
        selected_asset_unit_ids: nextIds,
        new_serial_numbers: [],
        warranty_expiration: nextWarranty,
        quantity: nextIds.length > 0 ? nextIds.length : '',
      };
    });
  };

  // Select or clear all available serial units for the active property
  const handleSelectAllSerials = () => {
    const allIds = matchingSerials.map((u) => u.id);
    const allSelected =
      allIds.length > 0 && allIds.every((id) => data.selected_asset_unit_ids.includes(id));

    const nextDates = allSelected
      ? []
      : Array.from(
          new Set(matchingSerials.map((u) => formatDateInput(u.warranty_expiration)).filter(Boolean))
        );

    setData((prev) => ({
      ...prev,
      selected_asset_unit_ids: allSelected ? [] : allIds,
      new_serial_numbers: [],
      warranty_expiration: allSelected
        ? existingItemWarranty
        : nextDates.length === 1
        ? nextDates[0]
        : nextDates.length > 1
        ? ''
        : prev.warranty_expiration || existingItemWarranty,
      quantity: allSelected ? '' : allIds.length,
    }));
  };

  const handleNewSerialsChange = (value) => {
    setNewSerialsText(value);
    const cleaned = Array.from(
      new Set(
        value
          .split(/[\n,]+/)
          .map((s) => s.trim())
          .filter(Boolean)
      )
    );

    setData((prev) => ({
      ...prev,
      selected_asset_unit_ids: [],
      new_serial_numbers: cleaned,
      quantity: cleaned.length > 0 ? cleaned.length : '',
    }));
  };

  const handleToggleSoftwareLicense = () => {
    setIncludeSoftwareLicense((prev) => {
      const next = !prev;
      if (!next) {
        setData((formPrev) => ({
          ...formPrev,
          software_license_id: '',
          new_software_name: '',
          license_key: '',
          license_seats: '',
          license_renewal_date: '',
        }));
      } else {
        const activeLicense =
          matchingLicenses.find((lic) => String(lic.id) === String(data.software_license_id)) ??
          matchingLicenses[0];
        if (activeLicense) {
          const seatQty =
            Number(activeLicense.seats_total) > 0 ? Number(activeLicense.seats_total) : '';
          setData((formPrev) => ({
            ...formPrev,
            software_license_id: formPrev.software_license_id || activeLicense.id,
            supplier_id: activeLicense.supplier_id || formPrev.supplier_id,
            license_renewal_date: formatDateInput(activeLicense.renewal_date),
            quantity: seatQty !== '' ? seatQty : formPrev.quantity,
          }));
        }
      }
      return next;
    });
  };

  const validateForm = () => {
    const nextErrors = {};

    if (!data.property_id) {
      nextErrors.property_id = 'Please select a target property.';
    }

    if (!data.item_id) {
      nextErrors.item_id = 'Please select a catalog item.';
    }

    const qtyNum = Number(data.quantity);
    if (data.quantity === '' || data.quantity === null || data.quantity === undefined || !Number.isFinite(qtyNum) || qtyNum < 1) {
      nextErrors.quantity = 'Please enter a valid quantity (at least 1).';
    } else if (maxSoftwareSeats && maxSoftwareSeats > 0 && qtyNum > maxSoftwareSeats) {
      nextErrors.quantity = `Quantity cannot exceed ${maxSoftwareSeats} ${maxSoftwareSeats === 1 ? 'seat' : 'seats'}.`;
    }

    const cleanRf = stripRfPrefix(data.rf_number).trim();
    if (!cleanRf) {
      nextErrors.rf_number = 'Please enter an RF number.';
    }

    if (!data.received_date) {
      nextErrors.received_date = 'Please select a received date.';
    }

    if (includeSoftwareLicense && !data.software_license_id && !String(data.new_software_name ?? '').trim()) {
      nextErrors.new_software_name = 'Please enter a software name.';
    }

    return nextErrors;
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    if (isViewOnly || processing) return;

    const validationErrors = validateForm();
    if (Object.keys(validationErrors).length > 0) {
      setClientErrors(validationErrors);
      toast.error(Object.values(validationErrors)[0]);

      if (validationErrors.rf_number && rfInputRef.current) {
        rfInputRef.current.focus();
      } else if (validationErrors.quantity && quantityInputRef.current) {
        quantityInputRef.current.focus();
      } else if (validationErrors.received_date && receivedDateInputRef.current) {
        receivedDateInputRef.current.focus();
      } else if (validationErrors.new_software_name && newSoftwareNameInputRef.current) {
        newSoftwareNameInputRef.current.focus();
      }
      return;
    }

    setClientErrors({});

    if (mode === 'create') {
      const createPromise = new Promise((resolve, reject) => {
        post(route('propertystockins.store'), {
          preserveScroll: true,
          onSuccess: () => {
            reset();
            setNewSerialsText('');
            setIncludeSoftwareLicense(false);
            onClose();
            resolve({ name: itemLabel });
          },
          onError: (err) => {
            reject(err);
          },
        });
      });

      toast.promise(createPromise, {
        loading: 'Recording property stock-in...',
        success: (res) => `Property stock-in for "${res.name}" recorded.`,
        error: 'Failed to record property stock-in. Please check the form for errors.',
      });
    } else {
      if (!initialData?.id) return;

      const updatePromise = new Promise((resolve, reject) => {
        put(route('propertystockins.update', initialData.id), {
          preserveScroll: true,
          onSuccess: () => {
            onClose();
            resolve({ name: itemLabel });
          },
          onError: (err) => {
            reject(err);
          },
        });
      });

      toast.promise(updatePromise, {
        loading: 'Updating property stock-in...',
        success: (res) => `Property stock-in for "${res.name}" updated.`,
        error: 'Failed to update property stock-in. Please check the form for errors.',
      });
    }
  };

  return (
    <>
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-sm p-2 sm:p-4">
      <div className="bg-white rounded-2xl shadow-xl border border-slate-200 w-full max-w-4xl max-h-[92dvh] flex flex-col overflow-hidden animate-in fade-in zoom-in duration-200">
        <div className="flex items-center justify-between px-5 sm:px-6 py-3 sm:py-3.5 border-b border-slate-100 bg-slate-50/50 rounded-t-2xl shrink-0">
          <h3 className="font-bold text-slate-800 text-sm sm:text-base flex items-center gap-2">
            <ArrowDownLeft className="w-4 h-4 sm:w-5 sm:h-5 text-emerald-600 shrink-0" />
            <span>{mode === 'edit' ? 'Edit Property Stock-In' : 'Manual Property Stock-In'}</span>
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-lg transition cursor-pointer"
          >
            <X className="w-4 h-4 sm:w-5 sm:h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} noValidate className="flex flex-col flex-1 min-h-0 text-sm">
          <div className="p-4 sm:px-6 sm:py-4 overflow-y-auto flex-1 grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5 items-start">
            <div className="lg:col-span-7 space-y-3 sm:space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 uppercase mb-1">
                    Target Property *
                  </label>
                  <SearchableSelect
                    value={data.property_id}
                    disabled={isViewOnly || isPropertyLocked}
                    required
                    options={properties}
                    placeholder="Select Property..."
                    searchPlaceholder="Search property..."
                    onChange={handlePropertyChange}
                  />
                  {isPropertyLocked && !isViewOnly && (
                    <span className="text-[11px] text-slate-500 mt-0.5 block">
                      Locked to your assigned property.
                    </span>
                  )}
                  {(clientErrors.property_id || errors.property_id) && (
                    <span className="text-xs text-rose-500 mt-1 block">
                      {clientErrors.property_id || errors.property_id}
                    </span>
                  )}
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 uppercase mb-1">
                    Room / Location (Optional)
                  </label>
                  <SearchableSelect
                    value={data.location_id}
                    disabled={isViewOnly || !data.property_id}
                    options={locationOptions}
                    placeholder="Select Location / Room..."
                    searchPlaceholder="Search room or location..."
                    onChange={(val) => setData('location_id', val)}
                  />
                  {errors.location_id && (
                    <span className="text-xs text-rose-500 mt-1 block">{errors.location_id}</span>
                  )}
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-600 uppercase mb-1">
                  Catalog Item (Name / SKU / UOM) *
                </label>
                <SearchableSelect
                  value={data.item_id}
                  disabled={isViewOnly}
                  required
                  options={items}
                  placeholder="Select Catalog Item..."
                  searchPlaceholder="Search by item name, SKU, or UOM..."
                  onChange={handleItemChange}
                  getOptionValue={(i) => i.id}
                  getOptionLabel={(i) => i.item_name}
                  getOptionSubLabel={(i) => {
                    const uomLabel = getRawUom(i);
                    const codeTag = i.uom_code ? ` (${i.uom_code})` : '';
                    return `${i.sku} • ${uomLabel}${codeTag}`;
                  }}
                />
                {(clientErrors.item_id || errors.item_id) && (
                  <span className="text-xs text-rose-500 mt-1 block">
                    {clientErrors.item_id || errors.item_id}
                  </span>
                )}
              </div>

              {Boolean(data.item_id) && !isViewOnly && isAssetItem && (
                <div className="bg-amber-50/50 border border-amber-200/80 rounded-xl p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-amber-900 uppercase flex items-center gap-1.5">
                      <ShieldCheck className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                      <span>Warranty</span>
                    </span>
                    {selectedExistingUnits.length > 1 ? (
                      <span className="text-[11px] font-medium text-amber-700">
                        {selectedWarrantySummary.withWarrantyCount} with warranty,{' '}
                        {selectedWarrantySummary.withoutWarrantyCount} without
                      </span>
                    ) : (
                      existingItemWarranty && (
                        <span className="text-[11px] font-medium text-amber-700">
                          Loaded from existing asset unit
                        </span>
                      )
                    )}
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 uppercase mb-1">
                      Warranty Expiration
                    </label>
                    <input
                      type="date"
                      value={data.warranty_expiration}
                      onChange={(e) => setData('warranty_expiration', e.target.value)}
                      className="w-full px-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-white outline-none focus:border-indigo-600"
                    />
                    {selectedExistingUnits.length > 1 && (
                      <span className="text-[11px] text-amber-800 mt-0.5 block">
                        Existing unit warranties are kept; setting a date applies to units without one.
                      </span>
                    )}
                    {errors.warranty_expiration && (
                      <span className="text-xs text-rose-500 mt-0.5 block">
                        {errors.warranty_expiration}
                      </span>
                    )}
                  </div>
                </div>
              )}

              {Boolean(data.item_id) && !isViewOnly && !isAssetItem && (
                <div className="bg-indigo-50/40 border border-indigo-200/80 rounded-xl p-3 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-indigo-900 uppercase flex items-center gap-1.5">
                      <KeyRound className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                      <span>Software License Seats</span>
                    </span>
                    <button
                      type="button"
                      onClick={handleToggleSoftwareLicense}
                      className={`px-2 py-0.5 rounded font-medium text-xs transition cursor-pointer ${
                        includeSoftwareLicense
                          ? 'bg-indigo-600 text-white'
                          : 'text-indigo-700 hover:bg-indigo-100'
                      }`}
                    >
                      {includeSoftwareLicense ? 'Enabled' : 'Add Software Seats'}
                    </button>
                  </div>

                  {includeSoftwareLicense && (
                    <div className="space-y-2.5 pt-1">
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 uppercase mb-1">
                          Existing Software License (Optional)
                        </label>
                        <SearchableSelect
                          value={data.software_license_id}
                          options={licenseOptions}
                          placeholder="Create New Software License..."
                          searchPlaceholder="Search software license..."
                          onChange={(val) => {
                            const pickedLicense = matchingLicenses.find(
                              (lic) => String(lic.id) === String(val)
                            );
                            const seatQty =
                              pickedLicense && Number(pickedLicense.seats_total) > 0
                                ? Number(pickedLicense.seats_total)
                                : '';
                            setData((prev) => ({
                              ...prev,
                              software_license_id: val,
                              supplier_id: pickedLicense?.supplier_id || prev.supplier_id,
                              license_seats: val ? '' : prev.license_seats,
                              license_renewal_date: pickedLicense
                                ? formatDateInput(pickedLicense.renewal_date)
                                : '',
                              quantity: seatQty !== '' ? seatQty : prev.quantity,
                            }));
                          }}
                          getOptionValue={(lic) => lic.id}
                          getOptionLabel={(lic) => lic.software_name}
                          getOptionSubLabel={(lic) => {
                            if (!lic.id) {
                              return 'Creates a separate software_licenses row for this catalog item';
                            }
                            const keyPart = lic.license_key
                              ? `Key: ${lic.license_key}`
                              : 'No key';
                            return `ID #${lic.id} • ${keyPart} • ${lic.seats_used ?? 0}/${lic.seats_total ?? 0} seats • ${lic.status || 'Active'}`;
                          }}
                        />
                      </div>

                      {!data.software_license_id ? (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-600 uppercase mb-1">
                              Software Name *
                            </label>
                            <input
                              ref={newSoftwareNameInputRef}
                              type="text"
                              maxLength={150}
                              value={data.new_software_name}
                              onChange={(e) => {
                                setData('new_software_name', e.target.value);
                                if (clientErrors.new_software_name) {
                                  setClientErrors((prev) => ({ ...prev, new_software_name: '' }));
                                }
                              }}
                              placeholder="e.g. Microsoft 365 Business"
                              className={`w-full px-3 py-1.5 text-xs border rounded-lg bg-white outline-none focus:border-indigo-600 ${
                                clientErrors.new_software_name || errors.new_software_name
                                  ? 'border-rose-400 ring-2 ring-rose-500/15'
                                  : 'border-slate-200'
                              }`}
                            />
                            {(clientErrors.new_software_name || errors.new_software_name) && (
                              <span className="text-xs text-rose-500 mt-0.5 block">
                                {clientErrors.new_software_name || errors.new_software_name}
                              </span>
                            )}
                          </div>

                          <div>
                            <label className="block text-[11px] font-semibold text-slate-600 uppercase mb-1">
                              License Key
                            </label>
                            <input
                              type="text"
                              maxLength={255}
                              value={data.license_key}
                              onChange={(e) => setData('license_key', e.target.value)}
                              placeholder="Optional license key"
                              className="w-full px-3 py-1.5 text-xs font-mono border border-slate-200 rounded-lg bg-white outline-none focus:border-indigo-600"
                            />
                            {errors.license_key && (
                              <span className="text-xs text-rose-500 mt-0.5 block">
                                {errors.license_key}
                              </span>
                            )}
                          </div>

                          <div>
                            <label className="block text-[11px] font-semibold text-slate-600 uppercase mb-1">
                              License Seats (Optional)
                            </label>
                            <input
                              type="number"
                              min="1"
                              value={data.license_seats}
                              onChange={(e) => {
                                const val = e.target.value;
                                const parsed = Number(val);
                                setData((prev) => ({
                                  ...prev,
                                  license_seats: val,
                                  quantity:
                                    val !== '' &&
                                    Number.isFinite(parsed) &&
                                    parsed > 0 &&
                                    (prev.quantity === '' || Number(prev.quantity) > parsed)
                                      ? parsed
                                      : prev.quantity,
                                }));
                              }}
                              placeholder={data.quantity ? `Default: ${data.quantity}` : 'e.g. 10'}
                              className="w-full px-3 py-1.5 text-xs font-mono border border-slate-200 rounded-lg bg-white outline-none focus:border-indigo-600"
                            />
                          </div>

                          <div>
                            <label className="block text-[11px] font-semibold text-slate-600 uppercase mb-1">
                              Renewal Date
                            </label>
                            <input
                              type="date"
                              value={data.license_renewal_date}
                              onChange={(e) => setData('license_renewal_date', e.target.value)}
                              className="w-full px-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-white outline-none focus:border-indigo-600"
                            />
                          </div>

                          <div className="sm:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                            <div>
                              <label className="block text-[11px] font-semibold text-slate-600 uppercase mb-1">
                                License Type
                              </label>
                              <SearchableSelect
                                value={data.license_type}
                                options={[
                                  { value: 'Subscription', label: 'Subscription' },
                                  { value: 'Perpetual', label: 'Perpetual' },
                                  { value: 'Volume', label: 'Volume' },
                                ]}
                                placeholder="Select license type..."
                                searchPlaceholder="Search license type..."
                                getOptionValue={(opt) => opt.value}
                                getOptionLabel={(opt) => opt.label}
                                onChange={(val) => setData('license_type', val)}
                              />
                            </div>

                            <div>
                              <label className="block text-[11px] font-semibold text-slate-600 uppercase mb-1">
                                Billing Cycle
                              </label>
                              <SearchableSelect
                                value={data.billing_cycle}
                                options={[
                                  { value: 'None / Not Applicable', label: 'None / Not Applicable' },
                                  { value: 'Monthly', label: 'Monthly' },
                                  { value: 'Quarterly', label: 'Quarterly' },
                                  { value: 'Annual', label: 'Annual' },
                                  { value: 'One-Time', label: 'One-Time' },
                                ]}
                                placeholder="Select billing cycle..."
                                searchPlaceholder="Search billing cycle..."
                                getOptionValue={(opt) => opt.value}
                                getOptionLabel={(opt) => opt.label}
                                onChange={(val) => setData('billing_cycle', val)}
                              />
                            </div>
                          </div>
                        </div>
                      ) : (
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 uppercase mb-1">
                            Renewal Date
                          </label>
                          <input
                            type="date"
                            value={data.license_renewal_date}
                            onChange={(e) => setData('license_renewal_date', e.target.value)}
                            className="w-full px-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-white outline-none focus:border-indigo-600"
                          />
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {showSerializedSection && (
                <div className="bg-emerald-50/50 border border-emerald-200/80 rounded-xl p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-emerald-900 uppercase flex items-center gap-1.5 min-w-0 truncate">
                      <Cpu className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      <span className="truncate">
                        Serialized Units ({matchingSerials.length} Available)
                      </span>
                    </span>
                    <div className="flex items-center gap-1.5 text-xs shrink-0">
                      {matchingSerials.length > 0 && (
                        <button
                          type="button"
                          onClick={() => handleSwitchSerialMode('existing')}
                          className={`px-2 py-0.5 rounded font-medium whitespace-nowrap cursor-pointer ${
                            serialMode === 'existing'
                              ? 'bg-emerald-600 text-white'
                              : 'text-emerald-700 hover:bg-emerald-100'
                          }`}
                        >
                          Existing
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleSwitchSerialMode('new')}
                        className={`px-2 py-0.5 rounded font-medium inline-flex items-center gap-1 whitespace-nowrap cursor-pointer ${
                          serialMode === 'new' || matchingSerials.length === 0
                            ? 'bg-emerald-600 text-white'
                            : 'text-emerald-700 hover:bg-emerald-100'
                        }`}
                      >
                        <PlusCircle className="w-3 h-3 shrink-0" />
                        New Serials
                      </button>
                    </div>
                  </div>

                  {showExistingSerials ? (
                    <>
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-emerald-800">{selectedCount} selected</span>
                        <button
                          type="button"
                          onClick={handleSelectAllSerials}
                          className="font-medium text-emerald-700 hover:text-emerald-900 whitespace-nowrap cursor-pointer"
                        >
                          {matchingSerials.every((u) => data.selected_asset_unit_ids.includes(u.id))
                            ? 'Clear selection'
                            : 'Select all'}
                        </button>
                      </div>
                      <div className="max-h-24 sm:max-h-28 overflow-y-auto divide-y divide-emerald-100 bg-white rounded-lg border border-emerald-100">
                        {matchingSerials.map((unit) => {
                          const checked = data.selected_asset_unit_ids.includes(unit.id);
                          const unitSupplierName = unit.supplier_id
                            ? supplierNameMap.get(String(unit.supplier_id)) ?? 'Supplier'
                            : 'No Supplier';

                          return (
                            <label
                              key={unit.id}
                              className="flex items-center justify-between px-3 py-1.5 text-xs cursor-pointer hover:bg-slate-50 gap-2"
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => handleToggleSerial(unit.id)}
                                  className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                                />
                                <span className="font-mono font-semibold text-slate-800 truncate">
                                  {unit.serial_number}
                                </span>
                              </div>
                              <span className="text-[11px] text-slate-500 truncate">
                                {unitSupplierName}
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    </>
                  ) : (
                    <div>
                      <textarea
                        rows="2"
                        value={newSerialsText}
                        onChange={(e) => handleNewSerialsChange(e.target.value)}
                        placeholder="Enter new serial numbers (one per line or comma-separated)..."
                        className="w-full px-3 py-1.5 text-xs font-mono border border-emerald-200 rounded-lg bg-white outline-none focus:border-emerald-600"
                      />
                      <span className="text-[11px] text-emerald-800 mt-1 block">
                        {newSerialCount} {pluralizeUom(baseUom, newSerialCount)} ready to add to asset_units
                      </span>
                    </div>
                  )}
                  {errors.new_serial_numbers && (
                    <span className="text-xs text-rose-500 block">{errors.new_serial_numbers}</span>
                  )}
                </div>
              )}
            </div>

            <div className="lg:col-span-5 space-y-3 sm:space-y-3.5">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 uppercase mb-1">
                  Supplier / Vendor
                </label>
                <SearchableSelect
                  value={data.supplier_id}
                  disabled={isViewOnly || isSupplierLocked}
                  options={supplierOptions}
                  placeholder={
                    hasMixedUnitSuppliers
                      ? 'Mixed suppliers — optional override...'
                      : 'Select Supplier (Optional)...'
                  }
                  searchPlaceholder="Search supplier..."
                  onChange={(val) => setData('supplier_id', val)}
                  getOptionValue={(s) => s.id}
                  getOptionLabel={(s) => s.name}
                />
                {isLicenseSupplierLocked && !isViewOnly && (
                  <span className="text-[11px] text-slate-500 mt-0.5 block">
                    Locked to selected software license&apos;s supplier.
                  </span>
                )}
                {!isLicenseSupplierLocked && lockedSupplierId !== '' && !isViewOnly && (
                  <span className="text-[11px] text-slate-500 mt-0.5 block">
                    Locked to selected unit(s)&apos; supplier.
                  </span>
                )}
                {hasMixedUnitSuppliers && !isViewOnly && (
                  <span className="text-[11px] text-amber-700 leading-tight mt-0.5 block">
                    Mixed suppliers on selected units; each keeps its own supplier unless overridden.
                  </span>
                )}
                {!isSupplierLocked && suggestedSupplier && !isViewOnly && (
                  <span className="text-[11px] text-slate-500 mt-0.5 block">
                    Last used:{' '}
                    <button
                      type="button"
                      onClick={() => setData('supplier_id', suggestedSupplier.id)}
                      className="font-semibold text-indigo-600 hover:underline cursor-pointer"
                    >
                      {suggestedSupplier.name}
                    </button>
                  </span>
                )}
                {errors.supplier_id && (
                  <span className="text-xs text-rose-500 mt-0.5 block">{errors.supplier_id}</span>
                )}
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-600 uppercase mb-1">
                  Quantity ({displayQtyUom}) *
                </label>
                <input
                  ref={quantityInputRef}
                  type="number"
                  min="1"
                  max={maxSoftwareSeats && maxSoftwareSeats > 0 ? maxSoftwareSeats : undefined}
                  value={data.quantity}
                  readOnly={isQuantityAutoSynced || isViewOnly}
                  onChange={(e) => {
                    const rawVal = e.target.value;
                    if (clientErrors.quantity) {
                      setClientErrors((prev) => ({ ...prev, quantity: '' }));
                    }
                    if (rawVal === '') {
                      setData('quantity', '');
                      return;
                    }
                    let numVal = Number(rawVal);
                    if (maxSoftwareSeats && maxSoftwareSeats > 0 && numVal > maxSoftwareSeats) {
                      numVal = maxSoftwareSeats;
                    }
                    setData('quantity', numVal);
                  }}
                  placeholder="e.g. 10"
                  className={`w-full px-3 py-1.5 sm:py-2 text-sm border rounded-lg outline-none focus:border-indigo-600 font-mono ${
                    clientErrors.quantity || errors.quantity
                      ? 'border-rose-400 ring-2 ring-rose-500/15'
                      : 'border-slate-200'
                  } ${
                    isQuantityAutoSynced || isViewOnly ? 'bg-slate-100 cursor-not-allowed' : ''
                  }`}
                />
                {maxSoftwareSeats && maxSoftwareSeats > 0 && !isQuantityAutoSynced && !isViewOnly && (
                  <span className="text-[11px] text-indigo-700 mt-0.5 block">
                    Populated &amp; capped at {maxSoftwareSeats} {maxSoftwareSeats === 1 ? 'seat' : 'seats'} (saves to property quantity only).
                  </span>
                )}
                {hasSelectedExisting && (
                  <span className="text-[11px] text-emerald-700 mt-0.5 block">
                    Synced ({selectedCount} {pluralizeUom(baseUom, selectedCount)})
                  </span>
                )}
                {hasNewSerials && (
                  <span className="text-[11px] text-emerald-700 mt-0.5 block">
                    Synced ({newSerialCount} {pluralizeUom(baseUom, newSerialCount)})
                  </span>
                )}
                {(clientErrors.quantity || errors.quantity) && (
                  <span className="text-xs text-rose-500 mt-0.5 block">
                    {clientErrors.quantity || errors.quantity}
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 uppercase mb-1">
                    RF Number *
                  </label>
                  <div
                    className={`flex items-center border rounded-lg overflow-hidden ${
                      clientErrors.rf_number || errors.rf_number
                        ? 'border-rose-400 ring-2 ring-rose-500/15 focus-within:border-rose-500'
                        : 'border-slate-200 focus-within:border-indigo-600'
                    } ${
                      isViewOnly ? 'bg-slate-100' : 'bg-white'
                    }`}
                  >
                    <span className="px-2.5 py-1.5 sm:py-2 text-xs font-mono font-semibold text-slate-500 bg-slate-50 border-r border-slate-200 select-none shrink-0">
                      RF -
                    </span>
                    <input
                      ref={rfInputRef}
                      type="text"
                      maxLength={100}
                      value={data.rf_number}
                      readOnly={isViewOnly}
                      onChange={(e) => {
                        setData('rf_number', stripRfPrefix(e.target.value));
                        if (clientErrors.rf_number) {
                          setClientErrors((prev) => ({ ...prev, rf_number: '' }));
                        }
                      }}
                      placeholder="205"
                      className="w-full px-2.5 py-1.5 sm:py-2 text-sm outline-none font-mono text-xs bg-transparent read-only:bg-slate-100"
                    />
                  </div>
                  {(clientErrors.rf_number || errors.rf_number) && (
                    <span className="text-xs text-rose-500 mt-0.5 block">
                      {clientErrors.rf_number || errors.rf_number}
                    </span>
                  )}
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 uppercase mb-1">
                    Invoice No.
                  </label>
                  <input
                    type="text"
                    maxLength={100}
                    value={data.invoice_number}
                    readOnly={isViewOnly}
                    onChange={(e) => setData('invoice_number', e.target.value)}
                    placeholder="INV-992"
                    className="w-full px-3 py-1.5 sm:py-2 text-sm border border-slate-200 rounded-lg outline-none focus:border-indigo-600 font-mono text-xs read-only:bg-slate-100"
                  />
                  {errors.invoice_number && (
                    <span className="text-xs text-rose-500 mt-0.5 block">{errors.invoice_number}</span>
                  )}
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-600 uppercase mb-1">
                  Received Date *
                </label>
                <input
                  ref={receivedDateInputRef}
                  type="date"
                  value={data.received_date}
                  disabled={isViewOnly}
                  onChange={(e) => {
                    setData('received_date', e.target.value);
                    if (clientErrors.received_date) {
                      setClientErrors((prev) => ({ ...prev, received_date: '' }));
                    }
                  }}
                  className={`w-full px-3 py-1.5 sm:py-2 text-sm border rounded-lg outline-none focus:border-indigo-600 disabled:bg-slate-100 ${
                    clientErrors.received_date || errors.received_date
                      ? 'border-rose-400 ring-2 ring-rose-500/15'
                      : 'border-slate-200'
                  }`}
                />
                {(clientErrors.received_date || errors.received_date) && (
                  <span className="text-xs text-rose-500 mt-0.5 block">
                    {clientErrors.received_date || errors.received_date}
                  </span>
                )}
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-600 uppercase mb-1">
                  Remarks / Delivery Notes
                </label>
                <textarea
                  rows="2"
                  value={data.remarks}
                  readOnly={isViewOnly}
                  onChange={(e) => setData('remarks', e.target.value)}
                  placeholder="Property delivery notes or room placement details..."
                  className="w-full px-3 py-1.5 text-sm border border-slate-200 rounded-lg outline-none focus:border-indigo-600 resize-none read-only:bg-slate-100"
                />
                {errors.remarks && (
                  <span className="text-xs text-rose-500 mt-0.5 block">{errors.remarks}</span>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2.5 px-5 sm:px-6 py-3 border-t border-slate-100 bg-white rounded-b-2xl shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100 rounded-lg transition cursor-pointer"
            >
              {isViewOnly ? 'Close' : 'Cancel'}
            </button>
            {!isViewOnly && (
              <button
                type="submit"
                disabled={processing}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg shadow-sm transition disabled:opacity-50 cursor-pointer"
              >
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                {processing
                  ? mode === 'edit'
                    ? 'Updating...'
                    : 'Saving Stock-In...'
                  : mode === 'edit'
                  ? 'Update Stock-In'
                  : 'Record Stock-In'}
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
    </>
  );
}