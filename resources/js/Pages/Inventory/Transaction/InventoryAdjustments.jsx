import React, { useMemo, useState } from 'react';
import { Head, usePage } from '@inertiajs/react';
import AuthenticatedLayout from '@/Layouts/AuthenticatedLayout';
import { SlidersHorizontal, Plus, Search, Building2, Warehouse } from 'lucide-react';
import { InventoryAdjustmentModal } from '@/Components/Modals/InventoryAdjustmentModal';
import Can from '@/Components/Can';

// Fallback adjustment reasons if none are passed from the controller
const DEFAULT_REASONS = [
  'Physical Count Variance',
  'System / Data Correction',
  'Damage',
  'Defective',
  'Lost / Missing',
  'Decommissioned',
];

// Collect unique role names from controller props and shared Inertia auth user data
function extractRoleNames(authUser, propRoles) {
  const collected = [];

  const pushRole = (entry) => {
    if (!entry) return;
    if (typeof entry === 'string') {
      collected.push(entry);
    } else if (typeof entry === 'object' && entry.name) {
      collected.push(String(entry.name));
    }
  };

  if (Array.isArray(propRoles)) {
    propRoles.forEach(pushRole);
  }
  if (Array.isArray(authUser?.roles)) {
    authUser.roles.forEach(pushRole);
  }
  if (Array.isArray(authUser?.role_names)) {
    authUser.role_names.forEach(pushRole);
  }

  return [...new Set(collected)];
}

export default function InventoryAdjustments({
  adjustments = [],
  items = [],
  properties = [],
  reasonCodes = DEFAULT_REASONS,
  mainInventoryStocks = {},
  propertyStocks = {},
  serializedUnitsByItem = {},
  userPropertyId: propUserPropertyId,
  userRoles: propUserRoles = [],
  canSelectAnyProperty = false,
}) {
  // Read shared auth props from Inertia page context
  const { auth } = usePage().props;

  // Prefer explicit prop when provided, otherwise fall back to auth.user.property_id
  const rawPropertyId =
    propUserPropertyId !== undefined && propUserPropertyId !== null
      ? propUserPropertyId
      : auth?.user?.property_id;

  const userPropertyId =
    rawPropertyId !== undefined && rawPropertyId !== null ? String(rawPropertyId) : '';

  // Merge user role names from props and shared auth data
  const userRoles = useMemo(
    () => extractRoleNames(auth?.user, propUserRoles),
    [auth?.user, propUserRoles]
  );

  // Normalize available reason options from controller prop or fallback list
  const availableReasons = useMemo(
    () => (Array.isArray(reasonCodes) && reasonCodes.length > 0 ? reasonCodes : DEFAULT_REASONS),
    [reasonCodes]
  );

  // Filter state for table search, target dropdown, reason dropdown, and modal visibility
  const [searchQuery, setSearchQuery] = useState('');
  const [targetFilter, setTargetFilter] = useState('all');
  const [reasonFilter, setReasonFilter] = useState('all');
  const [isModalOpen, setIsModalOpen] = useState(false);

  // Filter adjustment history rows by search keyword, target, and reason code
  const filteredAdjustments = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return (Array.isArray(adjustments) ? adjustments : []).filter((row) => {
      const matchesQuery =
        !q ||
        String(row.item_name ?? '').toLowerCase().includes(q) ||
        String(row.sku ?? '').toLowerCase().includes(q) ||
        String(row.target_label ?? '').toLowerCase().includes(q) ||
        String(row.reason_code ?? '').toLowerCase().includes(q) ||
        String(row.remarks ?? '').toLowerCase().includes(q);

      const matchesTarget =
        targetFilter === 'all'
          ? true
          : targetFilter === 'main_inventory'
          ? row.property_id == null
          : String(row.property_id) === String(targetFilter);

      const matchesReason =
        reasonFilter === 'all'
          ? true
          : String(row.reason_code ?? '') === reasonFilter;

      return matchesQuery && matchesTarget && matchesReason;
    });
  }, [adjustments, searchQuery, targetFilter, reasonFilter]);

  return (
    <AuthenticatedLayout pageTitle={['Inventory', 'Inventory Adjustments']}>
      <Head title="Inventory Adjustments" />

      <div className="p-6 space-y-6 bg-slate-50 min-h-screen">
        {/* Page header and "New Adjustment" button guarded by permission */}
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div>
            <h1 className="text-xl font-bold text-slate-800 flex items-center gap-2">
              <SlidersHorizontal className="w-6 h-6 text-indigo-600" />
              Inventory Adjustments
            </h1>
            <p className="text-sm text-slate-500">
              Adjust stock counts for Main Inventory (Central Warehouse) or individual Properties in one place.
            </p>
          </div>
          <Can permission="Manage Inventory Adjustments">
            <button
              type="button"
              onClick={() => setIsModalOpen(true)}
              className="inline-flex items-center justify-center gap-2 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-medium text-sm rounded-lg shadow-sm transition cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              New Adjustment
            </button>
          </Can>
        </div>

        {/* Search input, target filter, and reason filter bar */}
        <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-col lg:flex-row gap-3 justify-between items-stretch lg:items-center shadow-sm">
          <div className="relative w-full lg:w-80">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search item, SKU, target, or reason..."
              className="w-full pl-9 pr-4 py-2 text-sm border border-slate-200 rounded-lg outline-none focus:border-indigo-600 focus:ring-2 focus:ring-indigo-500/20"
            />
          </div>

          <div className="flex flex-col sm:flex-row gap-3 w-full lg:w-auto">
            <select
              value={targetFilter}
              onChange={(e) => setTargetFilter(e.target.value)}
              className="w-full sm:w-auto px-3 py-2 text-sm border border-slate-200 rounded-lg text-slate-700 bg-white outline-none focus:border-indigo-600"
            >
              <option value="all">All Targets (Main &amp; Properties)</option>
              <option value="main_inventory">Main Inventory (Central Warehouse)</option>
              {properties.map((p) => (
                <option key={p.id} value={String(p.id)}>
                  {p.name}
                </option>
              ))}
            </select>

            <select
              value={reasonFilter}
              onChange={(e) => setReasonFilter(e.target.value)}
              className="w-full sm:w-auto px-3 py-2 text-sm border border-slate-200 rounded-lg text-slate-700 bg-white outline-none focus:border-indigo-600"
            >
              <option value="all">All Reasons</option>
              {availableReasons.map((reason) => (
                <option key={reason} value={reason}>
                  {reason}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Adjustment history table */}
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-100 text-slate-600 uppercase text-xs font-semibold tracking-wider border-b border-slate-200">
                <tr>
                  <th className="py-3.5 px-4">Item &amp; SKU</th>
                  <th className="py-3.5 px-4">Inventory Target</th>
                  <th className="py-3.5 px-4">Old to New</th>
                  <th className="py-3.5 px-4">Variance</th>
                  <th className="py-3.5 px-4">Reason &amp; Remarks</th>
                  <th className="py-3.5 px-4">Adjusted By</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-slate-700">
                {filteredAdjustments.length > 0 ? (
                  filteredAdjustments.map((adj) => {
                    const delta = Number(adj.adjusted_qty ?? adj.new_qty - adj.old_qty);
                    const isMain = adj.property_id == null;
                    return (
                      <tr key={adj.id} className="hover:bg-slate-50/80 transition">
                        {/* Item name and SKU */}
                        <td className="py-3.5 px-4">
                          <div className="font-semibold text-slate-900">{adj.item_name}</div>
                          <div className="text-xs font-mono text-slate-400">{adj.sku}</div>
                        </td>

                        {/* Target warehouse or property */}
                        <td className="py-3.5 px-4">
                          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700">
                            {isMain ? (
                              <Warehouse className="w-3.5 h-3.5 text-indigo-500" />
                            ) : (
                              <Building2 className="w-3.5 h-3.5 text-slate-400" />
                            )}
                            {adj.target_label}
                          </span>
                        </td>

                        {/* Previous vs. new stock count */}
                        <td className="py-3.5 px-4 font-mono text-xs">
                          {adj.old_qty} to{' '}
                          <span className="font-bold text-slate-900">{adj.new_qty}</span>{' '}
                          <span className="text-slate-400 font-sans">{adj.uom_name}</span>
                        </td>

                        {/* Net variance badge */}
                        <td className="py-3.5 px-4">
                          <span
                            className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold border tabular-nums ${
                              delta > 0
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                : delta < 0
                                ? 'bg-rose-50 text-rose-700 border-rose-200'
                                : 'bg-slate-100 text-slate-600 border-slate-200'
                            }`}
                          >
                            {delta > 0 ? `+${delta}` : delta}
                          </span>
                        </td>

                        {/* Adjustment reason and optional notes */}
                        <td className="py-3.5 px-4">
                          <div className="font-medium text-slate-800 text-xs">{adj.reason_code}</div>
                          {adj.remarks && (
                            <div className="text-xs text-slate-500 mt-0.5">{adj.remarks}</div>
                          )}
                        </td>

                        {/* Actor and timestamp */}
                        <td className="py-3.5 px-4 text-xs text-slate-500">
                          <div>{adj.adjusted_by_name || 'System'}</div>
                          <div className="text-[11px] text-slate-400">
                            {adj.created_at ? new Date(adj.created_at).toLocaleString() : ''}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                ) : (
                  <tr>
                    <td colSpan="6" className="py-8 text-center text-slate-400 text-sm">
                      No inventory adjustments recorded yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Inventory adjustment modal receiving user scope and role info */}
        <InventoryAdjustmentModal
          isOpen={isModalOpen}
          onClose={() => setIsModalOpen(false)}
          items={items}
          properties={properties}
          reasonCodes={availableReasons}
          mainInventoryStocks={mainInventoryStocks}
          propertyStocks={propertyStocks}
          serializedUnitsByItem={serializedUnitsByItem}
          userPropertyId={userPropertyId}
          userRoles={userRoles}
          canSelectAnyProperty={canSelectAnyProperty}
        />
      </div>
    </AuthenticatedLayout>
  );
}