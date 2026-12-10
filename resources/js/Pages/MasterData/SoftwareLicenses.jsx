import React, { useState } from 'react';
import { Eye, KeyRound, Pencil, Plus, Search } from 'lucide-react';
import AuthenticatedLayout from '@/Layouts/AuthenticatedLayout';
import { Head } from '@inertiajs/react';
import { SoftwareLicenseModal } from '@/Components/Modals/SoftwareLicenseModal';
import Can from '@/Components/Can';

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
    setSelectedLicense(record);
    setModalMode('view');
    setIsModalOpen(true);
  };

  // Opens the modal in edit mode for a selected subscription
  const handleOpenEdit = (record) => {
    setSelectedLicense(record);
    setModalMode('edit');
    setIsModalOpen(true);
  };

  // Filters rows by search term (name, key, or type) and selected status
  const normalizedQuery = searchQuery.trim().toLowerCase();
  const filteredLicenses = safeLicenses.filter((row) => {
    const matchesSearch =
      !normalizedQuery ||
      row.software_name?.toLowerCase().includes(normalizedQuery) ||
      row.license_key?.toLowerCase().includes(normalizedQuery) ||
      row.license_type?.toLowerCase().includes(normalizedQuery);

    const matchesStatus = !statusFilter || row.status === statusFilter;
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
                  filteredLicenses.map((row) => (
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
                        <span className="inline-flex items-center px-2.5 py-0.5 rounded-full font-medium bg-indigo-50 text-indigo-700 border border-indigo-200">
                          {row.status}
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
                  ))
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