import React, { useEffect, useState } from 'react';
import {
  Plus,
  Search,
  Tag,
  Building2,
  Eye,
  Pencil,
  Cpu,
  MapPin,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import AuthenticatedLayout from '@/Layouts/AuthenticatedLayout';
import { Head, usePage } from '@inertiajs/react';
import { AssetUnitModal } from '@/Components/Modals/AssetUnitModal';
import Can from '@/Components/Can';

// Filter options without duplicate 'In Use' / 'Deployed' entries
const STATUS_OPTIONS = [
  'In Warehouse',
  'In Property',
  'Available',
  'Deployed',
  'Under Repair',
  'Damage',
  'Back Load (Iloilo)',
  'Decommissioned',
];

const EXPIRING_SOON_DAYS = 30;

// Distinct badge and dot colors so every status stands out clearly in the table
const STATUS_STYLES = {
  'In Warehouse': {
    badge: 'bg-sky-50 text-sky-700 border-sky-200',
    dot: 'bg-sky-500',
  },
  'In Property (Available)': {
    badge: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    dot: 'bg-emerald-500',
  },
  'In Property (In Use)': {
    badge: 'bg-indigo-50 text-indigo-700 border-indigo-200',
    dot: 'bg-indigo-500',
  },
  'In Property': {
    badge: 'bg-indigo-50 text-indigo-700 border-indigo-200',
    dot: 'bg-indigo-500',
  },
  Available: {
    badge: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    dot: 'bg-emerald-500',
  },
  Deployed: {
    badge: 'bg-cyan-50 text-cyan-700 border-cyan-200',
    dot: 'bg-cyan-500',
  },
  'Under Repair': {
    badge: 'bg-amber-50 text-amber-700 border-amber-200',
    dot: 'bg-amber-500',
  },
  Damage: {
    badge: 'bg-rose-50 text-rose-700 border-rose-200',
    dot: 'bg-rose-500',
  },
  'Back Load (Iloilo)': {
    badge: 'bg-violet-50 text-violet-700 border-violet-200',
    dot: 'bg-violet-500',
  },
  Decommissioned: {
    badge: 'bg-slate-100 text-slate-600 border-slate-300',
    dot: 'bg-slate-400',
  },
};

const DEFAULT_STATUS_STYLE = {
  badge: 'bg-slate-50 text-slate-700 border-slate-200',
  dot: 'bg-slate-400',
};

// Parses a date value into a local midnight Date object to avoid timezone drift
function parseLocalDate(rawDate) {
  if (!rawDate) return null;
  const str = String(rawDate).trim();
  const dateOnlyMatch = str.match(/^(\d{4}-\d{2}-\d{2})/);
  if (dateOnlyMatch) {
    const [y, m, d] = dateOnlyMatch[1].split('-').map(Number);
    return new Date(y, m - 1, d);
  }
  const parsed = new Date(str);
  if (Number.isNaN(parsed.getTime())) return null;
  return new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate());
}

// Formats a date string cleanly for display
function formatDisplayDate(rawDate) {
  const localDate = parseLocalDate(rawDate);
  if (!localDate) return '—';
  return localDate.toLocaleDateString();
}

// Computes warranty state ('expired' | 'expiring_soon' | 'active' | 'none') and tag metadata
function getWarrantyMeta(rawDate) {
  const expDate = parseLocalDate(rawDate);
  if (!expDate) {
    return { state: 'none', label: null, dateClass: 'text-slate-400', badgeClass: '' };
  }

  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const msPerDay = 1000 * 60 * 60 * 24;
  const diffDays = Math.round((expDate.getTime() - today.getTime()) / msPerDay);

  // Expired for 1 day or more
  if (diffDays < 0) {
    return {
      state: 'expired',
      label: 'Out of Warranty',
      dateClass: 'text-rose-700 font-semibold',
      badgeClass: 'bg-rose-50 text-rose-700 border-rose-200',
    };
  }

  if (diffDays === 0) {
    return {
      state: 'expiring_soon',
      label: 'Expiring Today',
      dateClass: 'text-amber-700 font-semibold',
      badgeClass: 'bg-amber-50 text-amber-700 border-amber-200',
    };
  }

  if (diffDays <= EXPIRING_SOON_DAYS) {
    return {
      state: 'expiring_soon',
      label: `Expiring in ${diffDays}d`,
      dateClass: 'text-amber-700 font-semibold',
      badgeClass: 'bg-amber-50 text-amber-700 border-amber-200',
    };
  }

  return {
    state: 'active',
    label: null,
    dateClass: 'text-slate-700 font-medium',
    badgeClass: '',
  };
}

// Normalize raw status and resolve property/room usage context for display
function getDisplayStatus(asset) {
  const raw = String(asset?.status ?? asset?.asset_status ?? 'Available').trim() || 'Available';
  const normalizedRaw = raw === 'In Use' ? 'Deployed' : raw;
  const hasProperty =
    asset?.property_id !== null &&
    asset?.property_id !== undefined &&
    String(asset.property_id) !== '';
  const hasLocation =
    asset?.location_id !== null &&
    asset?.location_id !== undefined &&
    String(asset.location_id) !== '';

  if (normalizedRaw === 'Deployed') {
    return hasProperty ? 'In Property (In Use)' : 'Deployed';
  }

  if (normalizedRaw === 'In Property' || (hasProperty && normalizedRaw === 'Available')) {
    return hasLocation ? 'In Property (In Use)' : 'In Property (Available)';
  }

  return normalizedRaw;
}

// Match badge styling by exact label or fallback keyword
function getStatusStyle(label) {
  if (STATUS_STYLES[label]) {
    return STATUS_STYLES[label];
  }

  const lower = String(label || '').toLowerCase();
  if (lower.includes('available')) return STATUS_STYLES.Available;
  if (lower.includes('in use') || lower.includes('deployed')) return STATUS_STYLES.Deployed;
  if (lower.includes('in property')) return STATUS_STYLES['In Property'];
  if (lower.includes('warehouse')) return STATUS_STYLES['In Warehouse'];
  if (lower.includes('repair')) return STATUS_STYLES['Under Repair'];
  if (lower.includes('damage')) return STATUS_STYLES.Damage;
  if (lower.includes('back load')) return STATUS_STYLES['Back Load (Iloilo)'];
  if (lower.includes('decommission')) return STATUS_STYLES.Decommissioned;

  return DEFAULT_STATUS_STYLE;
}

// Resolve SKU code directly from the unit row, item row, or SKU lookup list
function resolveAssetSku(record, skuList = [], itemList = []) {
  if (!record || typeof record !== 'object') return '';

  if (typeof record.sku_code === 'string' && record.sku_code.trim()) {
    return record.sku_code.trim();
  }
  if (typeof record.sku === 'string' && record.sku.trim()) {
    return record.sku.trim();
  }

  const matchedItem = Array.isArray(itemList)
    ? itemList.find((item) => item && String(item.id) === String(record.item_id))
    : null;

  if (matchedItem) {
    if (typeof matchedItem.sku_code === 'string' && matchedItem.sku_code.trim()) {
      return matchedItem.sku_code.trim();
    }
    if (typeof matchedItem.sku === 'string' && matchedItem.sku.trim()) {
      return matchedItem.sku.trim();
    }
  }

  const matchedSku = Array.isArray(skuList)
    ? skuList.find(
        (s) =>
          s &&
          ((record.item_id != null &&
            ((s.item_id != null && String(s.item_id) === String(record.item_id)) ||
              (s.item_masterlist_id != null &&
                String(s.item_masterlist_id) === String(record.item_id)))) ||
            (matchedItem?.sku_id != null &&
              s.id != null &&
              String(s.id) === String(matchedItem.sku_id)) ||
            (record.sku_id != null && s.id != null && String(s.id) === String(record.sku_id)))
      )
    : null;

  return matchedSku?.sku_code ? String(matchedSku.sku_code).trim() : '';
}

// Build pagination page numbers with ellipsis for large lists
function getPageNumbers(currentPage, totalPages) {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, i) => i + 1);
  }

  if (currentPage <= 4) {
    return [1, 2, 3, 4, 5, '...', totalPages];
  }

  if (currentPage >= totalPages - 3) {
    return [1, '...', totalPages - 4, totalPages - 3, totalPages - 2, totalPages - 1, totalPages];
  }

  return [1, '...', currentPage - 1, currentPage, currentPage + 1, '...', totalPages];
}

export default function AssetUnits({
  assetUnits = [],
  properties = [],
  items = [],
  skus = [],
  locations = [],
  suppliers = [],
}) {
  const { auth } = usePage().props;
  const user = auth?.user;

  // Default property filter to the logged-in user's property_id so their property is selected first
  const defaultUserPropertyId =
    user?.property_id !== undefined && user?.property_id !== null
      ? String(user.property_id)
      : '';

  // Search, filter, and pagination state
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedPropertyFilter, setSelectedPropertyFilter] = useState(defaultUserPropertyId);
  const [selectedStatusFilter, setSelectedStatusFilter] = useState('');
  const [selectedWarrantyFilter, setSelectedWarrantyFilter] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [perPage, setPerPage] = useState(10);

  // Sync default property once if user property_id arrives after initial mount
  useEffect(() => {
    if (defaultUserPropertyId && selectedPropertyFilter === '') {
      setSelectedPropertyFilter(defaultUserPropertyId);
    }
  }, [defaultUserPropertyId]);

  // Modal state for registering, viewing, or editing an asset unit
  const [selectedAsset, setSelectedAsset] = useState(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [modalMode, setModalMode] = useState('create');

  const safeAssetUnits = Array.isArray(assetUnits) ? assetUnits : [];
  const safeProperties = Array.isArray(properties) ? properties : [];
  const safeSkus = Array.isArray(skus) ? skus : [];
  const safeItems = Array.isArray(items) ? items : [];
  const safeLocations = Array.isArray(locations) ? locations : [];
  const safeSuppliers = Array.isArray(suppliers) ? suppliers : [];

  // Reset pagination to page 1 when filters or page size change
  const handleSearchChange = (e) => {
    setSearchQuery(e.target.value);
    setCurrentPage(1);
  };

  const handlePropertyFilterChange = (e) => {
    setSelectedPropertyFilter(e.target.value);
    setCurrentPage(1);
  };

  const handleStatusFilterChange = (e) => {
    setSelectedStatusFilter(e.target.value);
    setCurrentPage(1);
  };

  const handleWarrantyFilterChange = (e) => {
    setSelectedWarrantyFilter(e.target.value);
    setCurrentPage(1);
  };

  const handlePerPageChange = (e) => {
    setPerPage(Number(e.target.value));
    setCurrentPage(1);
  };

  // Modal open/close handlers
  const handleOpenCreate = () => {
    setSelectedAsset(null);
    setModalMode('create');
    setIsModalOpen(true);
  };

  const handleOpenView = (asset) => {
    setSelectedAsset(asset);
    setModalMode('view');
    setIsModalOpen(true);
  };

  const handleOpenEdit = (asset) => {
    setSelectedAsset(asset);
    setModalMode('edit');
    setIsModalOpen(true);
  };

  const handleCloseModal = () => {
    setIsModalOpen(false);
  };

  // Filter records by search query, selected property dropdown, status selection, and warranty state
  const normalizedQuery = searchQuery.trim().toLowerCase();
  const filteredAssets = safeAssetUnits.filter((record) => {
    const skuValue = resolveAssetSku(record, safeSkus, safeItems);
    const matchesSearch =
      !normalizedQuery ||
      record.serial_number?.toLowerCase().includes(normalizedQuery) ||
      record.item_name?.toLowerCase().includes(normalizedQuery) ||
      skuValue.toLowerCase().includes(normalizedQuery);

    const matchesProperty = selectedPropertyFilter
      ? selectedPropertyFilter === 'warehouse'
        ? record.property_id == null
        : String(record.property_id) === String(selectedPropertyFilter)
      : true;

    const rawStatus = String(record.status ?? record.asset_status ?? '').trim();
    const canonicalStatus = rawStatus === 'In Use' ? 'Deployed' : rawStatus;
    const matchesStatus = selectedStatusFilter
      ? canonicalStatus === selectedStatusFilter
      : true;

    const warrantyState = getWarrantyMeta(record.warranty_expiration).state;
    const matchesWarranty = selectedWarrantyFilter
      ? warrantyState === selectedWarrantyFilter
      : true;

    return matchesSearch && matchesProperty && matchesStatus && matchesWarranty;
  });

  // Pagination slice calculation
  const totalItems = filteredAssets.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / perPage));

  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(totalPages);
    }
  }, [currentPage, totalPages]);

  const startIndex = (currentPage - 1) * perPage;
  const endIndex = Math.min(startIndex + perPage, totalItems);
  const paginatedAssets = filteredAssets.slice(startIndex, endIndex);
  const pageNumbers = getPageNumbers(currentPage, totalPages);

  return (
    <AuthenticatedLayout pageTitle={['Master Data', 'Serialized Asset Units']}>
      <Head title="Asset Units Directory" />
      <div className="p-6 space-y-6 bg-slate-50 min-h-screen">
        {/* Page header and register button */}
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div>
            <h1 className="text-xl font-bold text-slate-800 flex items-center gap-2">
              <Cpu className="w-6 h-6 text-indigo-600" />
              Serialized Asset Directory
            </h1>
            <p className="text-sm text-slate-500">
              Track physical individual hardware units, serial numbers, custody, and deployment lifecycle.
            </p>
          </div>
          <Can permission="Manage Asset Units">
            <button
              type="button"
              onClick={handleOpenCreate}
              className="inline-flex items-center justify-center gap-2 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-medium text-sm rounded-lg shadow-sm transition"
            >
              <Plus className="w-4 h-4" />
              Register New Serialized Asset
            </button>
          </Can>
        </div>

        {/* Search, property filter, status filter, warranty filter, and page size bar */}
        <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-col md:flex-row gap-3 justify-between items-center shadow-sm">
          <div className="relative w-full md:w-80">
            <Search className="w-4 h-4 absolute left-3 top-3 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={handleSearchChange}
              placeholder="Search Serial Number, Item, or SKU..."
              className="w-full pl-9 pr-4 py-2 text-sm border border-slate-200 rounded-lg outline-none focus:border-indigo-600 focus:ring-2 focus:ring-indigo-500/20"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2 w-full md:w-auto justify-between md:justify-end">
            {/* Auto-selects user's property while keeping other properties and All selectable */}
            <select
              value={selectedPropertyFilter}
              onChange={handlePropertyFilterChange}
              className="px-3 py-2 text-sm border border-slate-200 rounded-lg text-slate-600 bg-white outline-none focus:border-indigo-600"
            >
              <option value="">All Locations / Properties</option>
              <option value="warehouse">Central Warehouse</option>
              {safeProperties.map((p) => (
                <option key={p.id} value={String(p.id)}>
                  {p.name}
                </option>
              ))}
            </select>

            <select
              value={selectedStatusFilter}
              onChange={handleStatusFilterChange}
              className="px-3 py-2 text-sm border border-slate-200 rounded-lg text-slate-600 bg-white outline-none focus:border-indigo-600"
            >
              <option value="">All Statuses</option>
              {STATUS_OPTIONS.map((status) => (
                <option key={status} value={status}>
                  {status}
                </option>
              ))}
            </select>

            <select
              value={selectedWarrantyFilter}
              onChange={handleWarrantyFilterChange}
              className="px-3 py-2 text-sm border border-slate-200 rounded-lg text-slate-600 bg-white outline-none focus:border-indigo-600"
            >
              <option value="">All Warranties</option>
              <option value="expiring_soon">Expiring Soon ({EXPIRING_SOON_DAYS}d)</option>
              <option value="expired">Expired</option>
              <option value="active">Active Warranty</option>
              <option value="none">No Warranty Date</option>
            </select>

            <label className="inline-flex items-center gap-2 text-sm text-slate-500 font-medium pl-1">
              <span>Show</span>
              <select
                value={perPage}
                onChange={handlePerPageChange}
                className="px-2.5 py-1.5 text-sm border border-slate-200 rounded-lg bg-white text-slate-700 outline-none focus:border-indigo-600 focus:ring-2 focus:ring-indigo-500/20"
              >
                <option value={10}>10</option>
                <option value={25}>25</option>
                <option value={50}>50</option>
              </select>
              <span>entries</span>
            </label>
          </div>
        </div>

        {/* Serialized assets table */}
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-100 text-slate-600 uppercase text-xs font-semibold tracking-wider border-b border-slate-200">
                <tr>
                  <th className="py-3.5 px-4">Serial Number / SKU</th>
                  <th className="py-3.5 px-4">Catalog Item &amp; Specs</th>
                  <th className="py-3.5 px-4">Current Custody</th>
                  <th className="py-3.5 px-4">Status</th>
                  <th className="py-3.5 px-4">Date Received</th>
                  <th className="py-3.5 px-4">Warranty Expiration</th>
                  <th className="py-3.5 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-slate-700">
                {paginatedAssets.length > 0 ? (
                  paginatedAssets.map((asset) => {
                    const displayStatus = getDisplayStatus(asset);
                    const statusStyle = getStatusStyle(displayStatus);
                    const warrantyMeta = getWarrantyMeta(asset.warranty_expiration);
                    const skuValue = resolveAssetSku(asset, safeSkus, safeItems);
                    const brandValue = asset.brand_name ?? asset.brand;
                    const modelValue = asset.model_name ?? asset.model;
                    const propertyValue =
                      asset.property_name ?? asset.current_property ?? 'Central Warehouse';
                    const locationValue = asset.location_name ?? asset.room_location;

                    return (
                      <tr
                        key={asset.id ?? asset.asset_id}
                        className="hover:bg-slate-50/80 transition"
                      >
                        <td className="py-3.5 px-4">
                          <div className="font-mono font-bold text-slate-900">
                            {asset.serial_number}
                          </div>
                          <div className="text-xs text-slate-400 font-mono flex items-center gap-1 mt-0.5">
                            <Tag className="w-3 h-3" />
                            {skuValue || '—'}
                          </div>
                        </td>
                        <td className="py-3.5 px-4">
                          <div className="font-semibold text-slate-900">{asset.item_name}</div>
                          <div className="text-xs text-slate-500">
                            {brandValue} {modelValue ? `• ${modelValue}` : ''}
                          </div>
                        </td>
                        <td className="py-3.5 px-4">
                          <div className="font-medium text-slate-800 flex items-center gap-1.5">
                            <Building2 className="w-3.5 h-3.5 text-slate-400" />
                            {propertyValue}
                          </div>
                          {locationValue && (
                            <div className="text-xs text-slate-400 flex items-center gap-1 mt-0.5">
                              <MapPin className="w-3 h-3" />
                              {locationValue}
                            </div>
                          )}
                        </td>
                        <td className="py-3.5 px-4">
                          {/* Color-coded pill badge reflecting placement and usage state */}
                          <span
                            className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium border ${statusStyle.badge}`}
                          >
                            <span className={`w-1.5 h-1.5 rounded-full ${statusStyle.dot}`} />
                            {displayStatus}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 text-xs text-slate-400">
                          {formatDisplayDate(asset.date_received)}
                        </td>
                        <td className="py-3.5 px-4 text-xs">
                          <div className={warrantyMeta.dateClass}>
                            {formatDisplayDate(asset.warranty_expiration)}
                          </div>
                          {warrantyMeta.label && (
                            <span
                              className={`mt-1 inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium border ${warrantyMeta.badgeClass}`}
                            >
                              {warrantyMeta.label}
                            </span>
                          )}
                        </td>
                        <td className="py-3.5 px-4 text-right">
                          <div className="inline-flex items-center gap-1">
                            <Can permission="View Asset Units">
                              <button
                                type="button"
                                onClick={() => handleOpenView(asset)}
                                title="View Asset Details"
                                className="p-1.5 text-slate-400 hover:text-indigo-600 hover:bg-slate-100 rounded-md transition"
                              >
                                <Eye className="w-4 h-4" />
                              </button>
                            </Can>
                            <Can permission="Manage Asset Units">
                              <button
                                type="button"
                                onClick={() => handleOpenEdit(asset)}
                                title="Edit Asset Unit"
                                className="p-1.5 text-slate-400 hover:text-indigo-600 hover:bg-slate-100 rounded-md transition"
                              >
                                <Pencil className="w-4 h-4" />
                              </button>
                            </Can>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                ) : (
                  <tr>
                    <td colSpan="7" className="py-8 text-center text-slate-400 text-sm">
                      No serialized assets found matching criteria.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {/* Pagination controls */}
          {totalItems > 0 && (
            <div className="px-4 py-3 bg-slate-50/70 border-t border-slate-200 flex flex-col sm:flex-row gap-3 items-center justify-between text-xs text-slate-600">
              <div>
                Showing <span className="font-semibold text-slate-800">{startIndex + 1}</span> to{' '}
                <span className="font-semibold text-slate-800">{endIndex}</span> of{' '}
                <span className="font-semibold text-slate-800">{totalItems}</span> entries
              </div>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={currentPage === 1}
                  onClick={() => setCurrentPage((prev) => Math.max(1, prev - 1))}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 font-medium hover:bg-slate-100 disabled:opacity-40 disabled:pointer-events-none transition"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  Prev
                </button>

                {pageNumbers.map((page, index) =>
                  page === '...' ? (
                    <span
                      key={`ellipsis-${index}`}
                      className="px-2 py-1.5 text-slate-400 select-none"
                    >
                      ...
                    </span>
                  ) : (
                    <button
                      key={page}
                      type="button"
                      onClick={() => setCurrentPage(page)}
                      className={`min-w-[32px] px-2.5 py-1.5 rounded-lg border font-medium transition ${
                        currentPage === page
                          ? 'border-indigo-600 bg-indigo-600 text-white shadow-sm'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      {page}
                    </button>
                  )
                )}

                <button
                  type="button"
                  disabled={currentPage === totalPages}
                  onClick={() => setCurrentPage((prev) => Math.min(totalPages, prev + 1))}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 font-medium hover:bg-slate-100 disabled:opacity-40 disabled:pointer-events-none transition"
                >
                  Next
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
        </div>

        <AssetUnitModal
          isOpen={isModalOpen}
          onClose={handleCloseModal}
          mode={modalMode}
          initialData={selectedAsset}
          items={safeItems}
          skus={safeSkus}
          properties={safeProperties}
          locations={safeLocations}
          suppliers={safeSuppliers}
        />
      </div>
    </AuthenticatedLayout>
  );
}