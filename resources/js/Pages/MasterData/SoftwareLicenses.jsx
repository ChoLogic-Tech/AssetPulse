import React, { useState } from 'react';
import { Eye, KeyRound, Pencil, Plus, Search } from 'lucide-react';
import AuthenticatedLayout from '@/Layouts/AuthenticatedLayout';
import { Head } from '@inertiajs/react';
import { SoftwareLicenseModal } from '@/Components/Modals/SoftwareLicenseModal';
import Can from '@/Components/Can';

const EXPIRING_SOON_WINDOW_DAYS = 30;
const MS_PER_DAY = 1000 * 60 * 60 * 24;

const STATUS_BADGE_STYLES = {
  Active: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  'Expiring Soon': 'bg-amber-50 text-amber-700 border-amber-200',
  Expired: 'bg-red-50 text-red-700 border-red-200',
  Suspended: 'bg-orange-50 text-orange-700 border-orange-200',
  Cancelled: 'bg-slate-100 text-slate-600 border-slate-200',
};

const getStatusBadgeClass = (status) =>
  STATUS_BADGE_STYLES[status] ?? 'bg-indigo-50 text-indigo-700 border-indigo-200';

// Formats a Date object as local YYYY-MM-DD without UTC day shift
const toLocalDateStr = (dateObj = new Date()) => {
  const year = dateObj.getFullYear();
  const month = String(dateObj.getMonth() + 1).padStart(2, '0');
  const day = String(dateObj.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

// Returns whole calendar days from today (0 = today, negative = past, positive = future)
const getDaysUntilDate = (dateValue) => {
  if (!dateValue) return null;
  const dateStr = String(dateValue).slice(0, 10);
  const parts = dateStr.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return null;

  const [year, month, day] = parts;
  const targetUtcMs = Date.UTC(year, month - 1, day);
  const now = new Date();
  const todayUtcMs = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());

  return Math.round((targetUtcMs - todayUtcMs) / MS_PER_DAY);
};

// Resolves SKU from an item object or an optional lookup map/array
const resolveItemSku = (item, skuSource = {}) => {
  if (!item) return null;

  const directSku =
    item.sku ??
    item.sku_code ??
    item.item_sku ??
    item.skuCode ??
    item.itemSku ??
    item.code ??
    item.part_number ??
    item.catalog_sku ??
    item.attributes?.sku ??
    item.attributes?.sku_code ??
    item.item?.sku ??
    item.item?.sku_code ??
    null;

  if (directSku !== null && directSku !== undefined && String(directSku).trim() !== '') {
    return String(directSku).trim();
  }

  if (Array.isArray(skuSource) && item.id != null) {
    const matched = skuSource.find(
      (entry) =>
        String(entry?.item_id ?? entry?.id ?? '') === String(item.id)
    );
    const matchedSku =
      matched?.sku ?? matched?.sku_code ?? matched?.code ?? null;
    if (matchedSku && String(matchedSku).trim() !== '') {
      return String(matchedSku).trim();
    }
  } else if (skuSource && typeof skuSource === 'object' && item.id != null) {
    const mapSku = skuSource[item.id] ?? skuSource[String(item.id)] ?? null;
    if (mapSku !== null && mapSku !== undefined && String(mapSku).trim() !== '') {
      return String(mapSku).trim();
    }
  }

  return null;
};

// Resolves displayed status (Expired if past, Expiring Soon if today or within 30 days)
const resolveDisplayStatus = (row) => {
  const currentStatus = row?.status ?? 'Active';
  if (['Cancelled', 'Suspended'].includes(currentStatus)) {
    return currentStatus;
  }

  const daysUntil = getDaysUntilDate(row?.renewal_date);
  if (daysUntil !== null) {
    if (daysUntil < 0) {
      return 'Expired';
    }

    if (daysUntil <= EXPIRING_SOON_WINDOW_DAYS) {
      return 'Expiring Soon';
    }

    if (['Expired', 'Expiring Soon'].includes(currentStatus)) {
      return 'Active';
    }
  }

  return currentStatus;
};

// Returns a short badge suffix when renewal is today, upcoming, or already expired
const getRenewalBadgeNote = (row, displayStatus) => {
  if (['Cancelled', 'Suspended'].includes(row?.status ?? '')) return null;
  const daysUntil = getDaysUntilDate(row?.renewal_date);
  if (daysUntil === null) return null;

  if (displayStatus === 'Expired') {
    const overdueDays = Math.abs(daysUntil);
    return overdueDays === 1 ? '1d overdue' : `${overdueDays}d overdue`;
  }

  if (displayStatus === 'Expiring Soon') {
    if (daysUntil === 0) return 'Due today';
    if (daysUntil === 1) return 'Tomorrow';
    return `in ${daysUntil}d`;
  }

  return null;
};

export default function SoftwareLicenses({
  softwareLicenses = [],
  items = [],
  properties = [],
  suppliers = [],
  skus = {},
  itemSkus = null,
}) {
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [selectedLicense, setSelectedLicense] = useState(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [modalMode, setModalMode] = useState('create');

  const safeLicenses = Array.isArray(softwareLicenses) ? softwareLicenses : [];
  const safeItems = Array.isArray(items) ? items : [];
  const combinedSkuSource = itemSkus ?? skus;

  // Ensures every item passed to the modal carries `sku` and `sku_code`
  const itemsWithSku = safeItems.map((item) => {
    const resolvedSku = resolveItemSku(item, combinedSkuSource);
    return {
      ...item,
      sku: resolvedSku ?? item.sku ?? '',
      sku_code: resolvedSku ?? item.sku_code ?? '',
    };
  });

  // Opens the modal in create mode with no preselected record
  const handleOpenCreate = () => {
    setSelectedLicense(null);
    setModalMode('create');
    setIsModalOpen(true);
  };

  // Opens the modal in read-only view mode for a selected subscription
  const handleOpenView = (record) => {
    setSelectedLicense({ ...record, status: resolveDisplayStatus(record) });
    setModalMode('view');
    setIsModalOpen(true);
  };

  // Opens the modal in edit mode for a selected subscription
  const handleOpenEdit = (record) => {
    setSelectedLicense({ ...record, status: resolveDisplayStatus(record) });
    setModalMode('edit');
    setIsModalOpen(true);
  };

  // Filters rows by search term (name, key, or type) and selected status
  const normalizedQuery = searchQuery.trim().toLowerCase();
  const filteredLicenses = safeLicenses.filter((row) => {
    const effectiveStatus = resolveDisplayStatus(row);
    const matchesSearch =
      !normalizedQuery ||
      row.software_name?.toLowerCase().includes(normalizedQuery) ||
      row.license_key?.toLowerCase().includes(normalizedQuery) ||
      row.license_type?.toLowerCase().includes(normalizedQuery);

    const matchesStatus = !statusFilter || effectiveStatus === statusFilter;
    return matchesSearch && matchesStatus;
  });

  return (
    <AuthenticatedLayout pageTitle={['Software Management', 'Subscriptions & Seats']}>
      <Head title="Software Subscriptions" />
      <div className="p-6 space-y-6 bg-slate-50 min-h-screen">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div>
            <h1 className="text-xl font-bold text-slate-800 flex items-center gap-2">
              <KeyRound className="w-6 h-6 text-indigo-600" />
              Software Subscriptions &amp; Multi-Seat Licenses
            </h1>
            <p className="text-sm text-slate-500">
              Track shared seat pools, billing cycles, and renewal dates for multi-seat software.
            </p>
          </div>
          <Can permission="Manage Software Licenses">
            <button
              type="button"
              onClick={handleOpenCreate}
              className="inline-flex items-center justify-center gap-2 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-medium text-sm rounded-lg shadow-sm transition"
            >
              <Plus className="w-4 h-4" />
              Add Software Subscription
            </button>
          </Can>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-col sm:flex-row gap-3 justify-between items-center shadow-sm">
          <div className="relative w-full sm:w-80">
            <Search className="w-4 h-4 absolute left-3 top-3 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search software, key, or type..."
              className="w-full pl-9 pr-4 py-2 text-sm border border-slate-200 rounded-lg outline-none focus:border-indigo-600 focus:ring-2 focus:ring-indigo-500/20"
            />
          </div>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="w-full sm:w-auto px-3 py-2 text-sm border border-slate-200 rounded-lg text-slate-600 bg-white outline-none focus:border-indigo-600"
          >
            <option value="">All Statuses</option>
            <option value="Active">Active</option>
            <option value="Expiring Soon">Expiring Soon</option>
            <option value="Expired">Expired</option>
            <option value="Suspended">Suspended</option>
            <option value="Cancelled">Cancelled</option>
          </select>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-100 text-slate-600 uppercase text-xs font-semibold tracking-wider border-b border-slate-200">
                <tr>
                  <th className="py-3.5 px-4">Software / Plan</th>
                  <th className="py-3.5 px-4">Type &amp; Billing</th>
                  <th className="py-3.5 px-4">Seat Usage</th>
                  <th className="py-3.5 px-4">Renewal Date</th>
                  <th className="py-3.5 px-4">Status</th>
                  <th className="py-3.5 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-slate-700">
                {filteredLicenses.length > 0 ? (
                  filteredLicenses.map((row) => {
                    const displayStatus = resolveDisplayStatus(row);
                    const badgeNote = getRenewalBadgeNote(row, displayStatus);

                    return (
                      <tr key={row.id} className="hover:bg-slate-50/80 transition">
                        <td className="py-3.5 px-4">
                          <div className="font-semibold text-slate-900">{row.software_name}</div>
                          <div className="text-xs font-mono text-slate-400 mt-0.5">
                            {row.license_key || 'No key recorded'}
                          </div>
                        </td>
                        <td className="py-3.5 px-4 text-xs">
                          <div className="font-medium text-slate-800">{row.license_type}</div>
                          <div className="text-slate-400">{row.billing_cycle || '—'}</div>
                        </td>
                        <td className="py-3.5 px-4 text-xs font-mono">
                          <span className="font-semibold text-slate-900">{row.seats_used}</span> /{' '}
                          <span>{row.seats_total}</span> seats
                        </td>
                        <td className="py-3.5 px-4 text-xs text-slate-600">
                          {row.renewal_date
                            ? new Date(row.renewal_date).toLocaleDateString()
                            : '—'}
                        </td>
                        <td className="py-3.5 px-4 text-xs">
                          <span
                            className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full font-medium border ${getStatusBadgeClass(
                              displayStatus
                            )}`}
                          >
                            <span>{displayStatus}</span>
                            {badgeNote && (
                              <span className="opacity-80 font-normal">({badgeNote})</span>
                            )}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 text-right">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => handleOpenView(row)}
                              title="View Subscription"
                              className="p-1.5 text-slate-400 hover:text-indigo-600 hover:bg-slate-100 rounded-md transition"
                            >
                              <Eye className="w-4 h-4" />
                            </button>
                            <Can permission="Manage Software Licenses">
                              <button
                                type="button"
                                onClick={() => handleOpenEdit(row)}
                                title="Edit Subscription"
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
                    <td colSpan="6" className="py-8 text-center text-slate-400 text-sm">
                      No software subscriptions found.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        <SoftwareLicenseModal
          isOpen={isModalOpen}
          onClose={() => setIsModalOpen(false)}
          mode={modalMode}
          initialData={selectedLicense}
          items={itemsWithSku}
          properties={properties}
          suppliers={suppliers}
        />
      </div>
    </AuthenticatedLayout>
  );
}