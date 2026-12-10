import React, { useEffect, useRef, useState } from 'react';
import {
  X,
  MapPin,
  Building2,
  Edit3,
  CheckCircle2,
  ChevronDown,
  Check,
  Search,
} from 'lucide-react';
import { router, useForm, usePage } from '@inertiajs/react';
import { toast } from 'sonner';

// Property prefix codes for location names
const PROPERTY_CODES = {
  'henann palm': 'HPM',
  'henann regency': 'HRB',
  'henann lagoon': 'HLB',
  'henann garden': 'HGB',
  'henann park': 'HPK',
  'henann crystal': 'HCS',
  'henann prime': 'HPB',
};

const KNOWN_CODES = Object.values(PROPERTY_CODES);

// Resolves a property's short code from its fields or name
function getPropertyCode(property) {
  if (!property) return '';
  if (property.code || property.abbreviation) {
    return String(property.code || property.abbreviation)
      .trim()
      .toUpperCase()
      .replace(/\s*-\s*$/, '');
  }
  const sourceName = String(property.name || '').trim().toLowerCase();
  const matchedKey = Object.keys(PROPERTY_CODES).find((key) =>
    sourceName.includes(key)
  );
  return matchedKey ? PROPERTY_CODES[matchedKey] : '';
}

// Strips any known property prefix from a stored location name so only the room name is edited
function stripPropertyPrefix(rawName, extraCodes = []) {
  const codesToStrip = Array.from(
    new Set([...extraCodes, ...KNOWN_CODES].filter(Boolean))
  );

  let cleaned = String(rawName ?? '').trimStart();

  for (const code of codesToStrip) {
    const escaped = code.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const prefixRegex = new RegExp(`^${escaped}(\\s*[-–:]\\s*|\\s+)`, 'i');
    if (prefixRegex.test(cleaned)) {
      cleaned = cleaned.replace(prefixRegex, '').trimStart();
      break;
    }
  }

  return cleaned;
}

// Combines a property code and room/location name into the final stored name
function buildLocationName(prefixCode, roomName) {
  const trimmedRoom = String(roomName ?? '').trim();
  const cleanRoom = stripPropertyPrefix(trimmedRoom, prefixCode ? [prefixCode] : []);

  if (!prefixCode) {
    return cleanRoom;
  }

  return cleanRoom ? `${prefixCode} - ${cleanRoom}` : `${prefixCode} -`;
}

// Searchable dropdown for selecting a property or branch
function ScrollablePropertyDropdown({
  value,
  onChange,
  options = [],
  disabled = false,
  hasError = false,
  allowUnassigned = true,
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState('');
  const dropdownRef = useRef(null);
  const searchInputRef = useRef(null);

  const propertyList = Array.isArray(options) ? options : [];
  const selectedProperty = propertyList.find((p) => String(p.id) === String(value));

  const filteredProperties = propertyList.filter((p) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return String(p.name ?? '').toLowerCase().includes(q);
  });

  useEffect(() => {
    if (!isOpen) return;

    const handleOutsideClick = (e) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target)) {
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

  const handleSelect = (nextVal) => {
    onChange(nextVal);
    setIsOpen(false);
    setQuery('');
  };

  if (disabled) {
    return (
      <div className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-slate-100 text-slate-600 cursor-not-allowed">
        {selectedProperty?.name || 'Assigned Property'}
      </div>
    );
  }

  return (
    <div ref={dropdownRef} className="relative">
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        className={`w-full px-3 py-2 text-sm text-left border rounded-lg flex items-center justify-between gap-2 outline-none transition bg-white ${
          hasError
            ? 'border-red-500 focus:ring-2 focus:ring-red-500/20'
            : 'border-slate-200 hover:border-slate-300 focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600'
        }`}
      >
        <span
          className={`truncate ${
            !selectedProperty ? 'text-slate-600 font-medium' : 'text-slate-800 font-medium'
          }`}
        >
          {selectedProperty ? selectedProperty.name : 'Central / Unassigned'}
        </span>
        <ChevronDown
          className={`w-4 h-4 text-slate-400 shrink-0 transition-transform duration-150 ${
            isOpen ? 'rotate-180' : ''
          }`}
        />
      </button>

      {isOpen && (
        <div className="absolute left-0 right-0 mt-1.5 z-30 bg-white border border-slate-200 rounded-xl shadow-lg overflow-hidden">
          <div className="p-2 border-b border-slate-100 bg-slate-50/70">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={searchInputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search property or branch..."
                className="w-full pl-8 pr-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-800 outline-none focus:border-indigo-600 focus:ring-2 focus:ring-indigo-500/20"
              />
            </div>
          </div>

          <div className="max-h-48 overflow-y-auto divide-y divide-slate-50">
            {allowUnassigned && (
              <button
                type="button"
                onClick={() => handleSelect('')}
                className={`w-full px-3 py-2 text-xs text-left flex items-center justify-between hover:bg-slate-50 transition ${
                  String(value ?? '') === ''
                    ? 'text-indigo-600 font-semibold bg-indigo-50/50'
                    : 'text-slate-500'
                }`}
              >
                <span>Central / Unassigned</span>
                {String(value ?? '') === '' && <Check className="w-3.5 h-3.5 text-indigo-600" />}
              </button>
            )}

            {filteredProperties.length > 0 ? (
              filteredProperties.map((prop) => {
                const isSelected = String(prop.id) === String(value);
                return (
                  <button
                    key={prop.id}
                    type="button"
                    onClick={() => handleSelect(prop.id)}
                    className={`w-full px-3 py-2 text-sm text-left flex items-center justify-between gap-2 hover:bg-slate-50 transition ${
                      isSelected ? 'bg-indigo-50/60 text-indigo-700 font-medium' : 'text-slate-700'
                    }`}
                  >
                    <span className="truncate">{prop.name}</span>
                    {isSelected && <Check className="w-4 h-4 text-indigo-600 shrink-0" />}
                  </button>
                );
              })
            ) : (
              <div className="px-3 py-4 text-xs text-slate-400 text-center">
                No matching properties found.
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export function LocationModal({
  isOpen,
  onClose,
  mode = 'create',
  initialData = null,
  properties = [],
  canSelectAnyProperty = false,
  userPropertyId = '',
}) {
  const { auth } = usePage().props;
  const isEdit = mode === 'edit';
  const isView = mode === 'view';
  const activeToastIdRef = useRef(null);
  const isMountedRef = useRef(true);
  const [roomName, setRoomName] = useState('');

  const resolvedUserPropertyId =
    userPropertyId !== '' && userPropertyId !== null && userPropertyId !== undefined
      ? String(userPropertyId)
      : auth?.user?.property_id !== undefined && auth?.user?.property_id !== null
      ? String(auth.user.property_id)
      : '';

  const { data, setData, post, put, processing, errors, reset, clearErrors, transform } =
    useForm({
      name: '',
      property_id: '',
    });

  const propertyList = Array.isArray(properties) ? properties : [];
  const selectedProperty = propertyList.find(
    (p) => String(p.id) === String(data.property_id)
  );
  const propertyPrefix = getPropertyCode(selectedProperty);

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

  useEffect(() => {
    if (!isOpen) return;
    clearErrors();

    if ((isEdit || isView) && initialData) {
      const initialPropId =
        initialData.property_id !== undefined && initialData.property_id !== null
          ? String(initialData.property_id)
          : isEdit && resolvedUserPropertyId
          ? resolvedUserPropertyId
          : '';
      const matchedProperty = propertyList.find((p) => String(p.id) === initialPropId);
      const matchedCode = getPropertyCode(matchedProperty);
      const cleanedRoom = stripPropertyPrefix(
        initialData.name ?? '',
        matchedCode ? [matchedCode] : []
      );

      setRoomName(cleanedRoom);
      setData({
        name: buildLocationName(matchedCode, cleanedRoom),
        property_id: initialPropId,
      });
    } else {
      const defaultPropertyId = resolvedUserPropertyId;
      const defaultProperty = propertyList.find(
        (p) => String(p.id) === String(defaultPropertyId)
      );
      const defaultCode = getPropertyCode(defaultProperty);

      setRoomName('');
      setData({
        name: buildLocationName(defaultCode, ''),
        property_id: defaultPropertyId,
      });
    }
  }, [isOpen, mode, initialData, resolvedUserPropertyId, properties]);

  if (!isOpen) return null;

  const handleFieldChange = (field, value) => {
    setData(field, value);
    if (errors[field]) {
      clearErrors(field);
    }
  };

  const handlePropertySelect = (nextPropertyId) => {
    const nextProperty = propertyList.find(
      (p) => String(p.id) === String(nextPropertyId)
    );
    const nextCode = getPropertyCode(nextProperty);
    const cleanedRoom = stripPropertyPrefix(
      roomName,
      propertyPrefix ? [propertyPrefix] : []
    );

    setRoomName(cleanedRoom);
    setData({
      property_id: nextPropertyId,
      name: buildLocationName(nextCode, cleanedRoom),
    });

    if (errors.property_id) {
      clearErrors('property_id');
    }
    if (errors.name) {
      clearErrors('name');
    }
  };

  const handleRoomNameChange = (e) => {
    const nextRoomValue = e.target.value;
    setRoomName(nextRoomValue);
    setData('name', buildLocationName(propertyPrefix, nextRoomValue));

    if (errors.name) {
      clearErrors('name');
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    if (isView || processing) return;

    const finalLocationName = buildLocationName(propertyPrefix, roomName);
    dismissActiveToast();

    transform((currentData) => ({
      ...currentData,
      name: finalLocationName,
    }));

    if (mode === 'create') {
      const toastId = toast.loading('Adding location...');
      activeToastIdRef.current = toastId;

      post(route('locations.store'), {
        preserveScroll: true,
        onSuccess: () => {
          if (!isMountedRef.current) return;
          setRoomName('');
          reset();
          onClose();
          toast.success(`Location "${finalLocationName}" successfully created.`, {
            id: toastId,
          });
          activeToastIdRef.current = null;
        },
        onError: () => {
          if (!isMountedRef.current) return;
          toast.error('Failed to create location. Please check the form for errors.', {
            id: toastId,
          });
          activeToastIdRef.current = null;
        },
      });
    } else {
      if (!initialData?.id) return;

      const toastId = toast.loading('Updating location...');
      activeToastIdRef.current = toastId;

      put(route('locations.update', initialData.id), {
        preserveScroll: true,
        onSuccess: () => {
          if (!isMountedRef.current) return;
          onClose();
          toast.success(`Location "${finalLocationName}" successfully updated.`, {
            id: toastId,
          });
          activeToastIdRef.current = null;
        },
        onError: () => {
          if (!isMountedRef.current) return;
          toast.error('Failed to update location. Please check the form for errors.', {
            id: toastId,
          });
          activeToastIdRef.current = null;
        },
      });
    }
  };

  const viewPropertyLabel =
    initialData?.property?.name ?? initialData?.property_name ?? 'Central / Unassigned';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-sm p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl shadow-xl border border-slate-200 w-full max-w-md overflow-visible my-8 animate-in fade-in zoom-in duration-200">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 bg-slate-50/50 rounded-t-2xl">
          <h3 className="font-bold text-slate-800 text-base flex items-center gap-2">
            {isEdit ? (
              <Edit3 className="w-5 h-5 text-indigo-600" />
            ) : (
              <MapPin className="w-5 h-5 text-indigo-600" />
            )}
            {isView
              ? 'Location Details'
              : isEdit
              ? 'Update Location'
              : 'Add New Location'}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-lg transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {isView ? (
          <div className="p-6 space-y-4 text-sm text-slate-600">
            <div className="p-4 rounded-xl bg-slate-50/90 border border-slate-200/80 space-y-1">
              <span className="flex items-center gap-1.5 text-[11px] text-slate-400 uppercase font-semibold tracking-wider">
                <MapPin className="w-3.5 h-3.5 text-indigo-500" />
                Location / Storage Room
              </span>
              <div className="font-bold text-slate-900 text-base">
                {initialData?.name || '—'}
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-white border border-slate-200/70 space-y-1">
              <span className="flex items-center gap-1.5 text-[11px] text-slate-400 uppercase font-semibold tracking-wider">
                <Building2 className="w-3.5 h-3.5 text-slate-400" />
                Property / Branch
              </span>
              <div className="font-semibold text-slate-800">
                {viewPropertyLabel}
              </div>
            </div>

            <div className="pt-3 border-t border-slate-100 flex justify-end">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition cursor-pointer border border-slate-200 disabled:opacity-50 inline-flex items-center gap-1.5"
              >
                Close
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="p-6 space-y-4 text-sm" noValidate>
            <div>
              <label className="block text-xs font-semibold text-slate-600 uppercase mb-1">
                Property / Branch
              </label>
              <ScrollablePropertyDropdown
                value={data.property_id}
                onChange={handlePropertySelect}
                options={properties}
                disabled={!canSelectAnyProperty}
                hasError={Boolean(errors.property_id)}
                allowUnassigned={canSelectAnyProperty}
              />
              {errors.property_id && (
                <span className="text-xs text-rose-500 mt-1 block">{errors.property_id}</span>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 uppercase mb-1">
                Location / Storage Room Name *
              </label>
              <div
                className={`flex items-stretch w-full border rounded-lg overflow-hidden transition bg-white ${
                  errors.name
                    ? 'border-red-500 focus-within:ring-2 focus-within:ring-red-500/20'
                    : 'border-slate-200 focus-within:ring-2 focus-within:ring-indigo-500/20 focus-within:border-indigo-600'
                }`}
              >
                {propertyPrefix && (
                  <span
                    aria-hidden="true"
                    className="px-3 py-2 text-sm font-medium text-slate-500 bg-slate-50 border-r border-slate-200 select-none shrink-0 flex items-center"
                  >
                    {propertyPrefix} -
                  </span>
                )}
                <input
                  type="text"
                  value={roomName}
                  onChange={handleRoomNameChange}
                  placeholder="e.g. Server Room, North Perimeter Gate, Housekeeping Closet"
                  className="w-full px-3 py-2 text-sm text-slate-800 bg-white outline-none"
                  required
                />
              </div>
              {errors.name && (
                <span className="text-xs text-rose-500 mt-1 block">{errors.name}</span>
              )}
            </div>

            <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-100">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100 rounded-lg transition border border-slate-200 disabled:opacity-50 inline-flex items-center gap-1.5"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={processing}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg shadow-sm transition disabled:opacity-50"
              >
                <CheckCircle2 className="w-4 h-4" />
                {processing ? 'Saving...' : isEdit ? 'Update Location' : 'Save Location'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}