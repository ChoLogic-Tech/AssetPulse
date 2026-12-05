import React, { useEffect, useState } from 'react';
import { KeyRound, CheckCircle2, X } from 'lucide-react';
import { router, usePage } from '@inertiajs/react';
import { toast } from 'sonner';

// System category display order
const CATEGORY_ORDER = [
  'Settings',
  'Master Data',
  'Requisitions',
  'Inventory',
  'Reports',
  'Other',
];

// Default permission-to-category map (lowercase keys)
const DEFAULT_PERMISSION_CATEGORY_MAP = {
  // Settings
  'view settings': 'Settings',
  'manage settings': 'Settings',
  'view users': 'Settings',
  'manage users': 'Settings',
  'view roles': 'Settings',
  'manage roles': 'Settings',
  'view roles and permissions': 'Settings',
  'view permissions': 'Settings',
  'manage permissions': 'Settings',
  'view assigned permissions': 'Settings',
  'view properties': 'Settings',
  'manage properties': 'Settings',
  'view audit logs': 'Settings',
  'view system logs': 'Settings',

  // Master Data
  'view master data': 'Master Data',
  'manage master data': 'Master Data',
  'manage item masterlist': 'Master Data',
  'view item masterlist': 'Master Data',
  'manage asset units': 'Master Data',
  'view asset units': 'Master Data',
  'manage skus': 'Master Data',
  'view skus': 'Master Data',
  'manage unit of measures': 'Master Data',
  'view unit of measures': 'Master Data',
  'manage categories': 'Master Data',
  'view categories': 'Master Data',
  'manage brands': 'Master Data',
  'view brands': 'Master Data',
  'manage models': 'Master Data',
  'view models': 'Master Data',
  'manage suppliers': 'Master Data',
  'view suppliers': 'Master Data',
  'manage location': 'Master Data',
  'manage locations': 'Master Data',
  'view location': 'Master Data',
  'view locations': 'Master Data',

  // Requisitions
  'view requisitions': 'Requisitions',
  'show requisitions': 'Requisitions',
  'create requisitions': 'Requisitions',
  'manage requisitions': 'Requisitions',
  'approve requisitions': 'Requisitions',

  // Inventory
  'view warehouse stock': 'Inventory',
  'manage warehouse stock': 'Inventory',
  'manage warehouse parstock': 'Inventory',
  'view warehouse stock-in': 'Inventory',
  'manage warehouse stock-in': 'Inventory',
  'view property stock': 'Inventory',
  'manage property stock': 'Inventory',
  'manage property parstock': 'Inventory',
  'view property stock-in': 'Inventory',
  'manage property stock-in': 'Inventory',
  'view inventory transactions': 'Inventory',
  'manage inventory transactions': 'Inventory',
  'view transactions': 'Inventory',
  'manage transactions': 'Inventory',
  'view adjustments': 'Inventory',
  'manage adjustments': 'Inventory',
  'view assets': 'Inventory',
  'manage assets': 'Inventory',

  // Reports
  'view reports': 'Reports',
  'export reports': 'Reports',
  'manage reports': 'Reports',
};

// Keyword fallback for unmapped permissions
const FALLBACK_KEYWORD_RULES = [
  {
    category: 'Settings',
    keywords: ['setting', 'user', 'role', 'permission', 'propert', 'audit', 'log'],
  },
  {
    category: 'Master Data',
    keywords: [
      'master',
      'asset unit',
      'sku',
      'unit of measure',
      'uom',
      'categor',
      'brand',
      'model',
      'supplier',
      'location',
    ],
  },
  {
    category: 'Requisitions',
    keywords: ['requisition'],
  },
  {
    category: 'Inventory',
    keywords: ['warehouse', 'stock', 'parstock', 'transaction', 'adjustment', 'asset'],
  },
  {
    category: 'Reports',
    keywords: ['report'],
  },
];

// Resolves category: explicit backend category -> default map -> keyword fallback -> Other
const resolvePermissionCategory = (perm) => {
  if (perm?.category && CATEGORY_ORDER.includes(perm.category)) {
    return perm.category;
  }

  const normalizedName = String(perm?.name || '')
    .trim()
    .toLowerCase();

  if (DEFAULT_PERMISSION_CATEGORY_MAP[normalizedName]) {
    return DEFAULT_PERMISSION_CATEGORY_MAP[normalizedName];
  }

  for (const rule of FALLBACK_KEYWORD_RULES) {
    if (rule.keywords.some((kw) => normalizedName.includes(kw))) {
      return rule.category;
    }
  }

  return 'Other';
};

// Groups permissions by category and filters out empty sections
const categorizePermissions = (permissionList = []) => {
  const groups = Object.fromEntries(CATEGORY_ORDER.map((cat) => [cat, []]));

  permissionList.forEach((perm) => {
    const category = resolvePermissionCategory(perm);
    groups[category].push(perm);
  });

  return CATEGORY_ORDER
    .map((category) => [category, groups[category]])
    .filter(([, items]) => items.length > 0);
};

export function RolePermissionsModal({
  isOpen,
  onClose,
  role = null,
  permissions = [],
}) {
  const { auth } = usePage().props;
  const userPermissions = auth?.user?.permissions ?? [];

  // Allow editing only if user can manage roles or permissions
  const canEditPermissions =
    userPermissions.includes('Manage Roles') ||
    userPermissions.includes('Manage Permissions');
  const isReadOnly = !canEditPermissions;

  const [selectedPermissionIds, setSelectedPermissionIds] = useState([]);
  const [isSyncing, setIsSyncing] = useState(false);

  // Sync checked permission IDs when modal opens or role changes
  useEffect(() => {
    if (!isOpen || !role) return;

    const currentIds = Array.isArray(role.permissions)
      ? role.permissions.map((p) => Number(p.id))
      : [];

    setSelectedPermissionIds(currentIds);
  }, [isOpen, role]);

  if (!isOpen || !role) return null;

  // Toggle a single permission ID
  const togglePermissionSelection = (permissionId) => {
    if (isReadOnly) return;

    const idNum = Number(permissionId);
    setSelectedPermissionIds((prev) =>
      prev.includes(idNum) ? prev.filter((id) => id !== idNum) : [...prev, idNum]
    );
  };

  // Toggle all permissions in a category
  const handleToggleCategory = (categoryIds) => {
    if (isReadOnly) return;

    const allSelected =
      categoryIds.length > 0 && categoryIds.every((id) => selectedPermissionIds.includes(id));

    if (allSelected) {
      setSelectedPermissionIds((prev) => prev.filter((id) => !categoryIds.includes(id)));
    } else {
      setSelectedPermissionIds((prev) => Array.from(new Set([...prev, ...categoryIds])));
    }
  };

  // Save selected permissions to backend
  const handleSave = () => {
    if (isSyncing || isReadOnly) return;

    const syncPromise = new Promise((resolve, reject) => {
      router.put(
        route('roles.permissions.sync', role.id),
        { permissions: selectedPermissionIds },
        {
          preserveScroll: true,
          onStart: () => setIsSyncing(true),
          onSuccess: () => {
            onClose();
            resolve({ name: role.name });
          },
          onError: (errors) => reject(errors),
          onFinish: () => setIsSyncing(false),
        }
      );
    });

    toast.promise(syncPromise, {
      loading: 'Saving role permissions...',
      success: (res) => `Permissions updated for role "${res.name}".`,
      error: 'Failed to update role permissions.',
    });
  };

  const categorizedPermissions = categorizePermissions(permissions);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-sm p-4">
      <div className="bg-white rounded-xl shadow-xl border border-slate-200 w-full max-w-5xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-3 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-indigo-600" />
            <h3 className="text-sm font-bold text-slate-800">
              Assign Permissions — {role.name}
            </h3>
            <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700">
              {selectedPermissionIds.length} selected
            </span>
            {isReadOnly && (
              <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">
                Read-only
              </span>
            )}
          </div>
          <button
            type="button"
            disabled={isSyncing}
            onClick={onClose}
            className="text-slate-400 hover:text-slate-600 cursor-pointer transition p-1 rounded-lg"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 max-h-[70vh] overflow-y-auto">
          {categorizedPermissions.length > 0 ? (
            // Masonry-style multi-column layout avoids row-height gaps next to tall categories
            <div className="columns-1 md:columns-2 gap-3 space-y-3">
              {categorizedPermissions.map(([categoryName, categoryPerms]) => {
                const categoryIds = categoryPerms.map((p) => Number(p.id));
                const allSelected =
                  categoryIds.length > 0 &&
                  categoryIds.every((id) => selectedPermissionIds.includes(id));

                return (
                  <div
                    key={categoryName}
                    className="break-inside-avoid border border-slate-200 rounded-lg overflow-hidden"
                  >
                    <div className="flex items-center justify-between px-3 py-1.5 bg-slate-50 border-b border-slate-200">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-slate-700">
                        {categoryName} ({categoryPerms.length})
                      </span>
                      {!isReadOnly && (
                        <button
                          type="button"
                          onClick={() => handleToggleCategory(categoryIds)}
                          className="text-[11px] font-medium text-indigo-600 hover:text-indigo-800 cursor-pointer"
                        >
                          {allSelected ? 'Unselect All' : 'Select All'}
                        </button>
                      )}
                    </div>

                    <div className="p-1.5 divide-y divide-slate-100">
                      {categoryPerms.map((perm) => {
                        const checked = selectedPermissionIds.includes(Number(perm.id));

                        return (
                          <label
                            key={perm.id}
                            className={`flex items-start gap-2 px-2 py-1.5 rounded transition ${
                              isReadOnly ? 'cursor-default opacity-80' : 'hover:bg-slate-50 cursor-pointer'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              disabled={isReadOnly}
                              onChange={() => togglePermissionSelection(perm.id)}
                              className={`mt-0.5 w-3.5 h-3.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 disabled:opacity-60 ${
                                isReadOnly ? 'cursor-not-allowed' : 'cursor-pointer'
                              }`}
                            />
                            <div className="leading-tight">
                              <div className="text-xs font-medium text-slate-800">
                                {perm.name}
                              </div>
                              {perm.description && (
                                <div className="text-[11px] text-slate-500 mt-0.5">
                                  {perm.description}
                                </div>
                              )}
                            </div>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="text-xs text-slate-400 text-center py-6">
              No permissions available. Create a permission first.
            </p>
          )}
        </div>

        <div className="flex justify-end gap-2 px-5 py-3 border-t border-slate-100 bg-slate-50">
          <button
            type="button"
            disabled={isSyncing}
            onClick={onClose}
            className="px-3.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded-lg cursor-pointer transition border border-slate-300"
          >
            Cancel
          </button>
          {!isReadOnly && (
            <button
              type="button"
              disabled={isSyncing}
              onClick={handleSave}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-medium text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg shadow-sm cursor-pointer transition disabled:opacity-50"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              {isSyncing ? 'Saving...' : 'Save Permissions'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}