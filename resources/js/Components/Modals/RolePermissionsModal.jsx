import React, { useEffect, useState } from 'react'; // React hooks for local modal selection state
import { KeyRound, CheckCircle2, X } from 'lucide-react'; // Icons matching your UI style
import { router, usePage } from '@inertiajs/react'; // Inertia router and shared page props
import { toast } from 'sonner'; // Toast notifications

// Groups flat permissions into module categories based on permission name
const categorizePermissions = (permissionList = []) => {
  const groups = {
    'Settings, Users & Access': [],
    'Master Data & Properties': [],
    'Warehouse Stock & Stock-In': [],
    'Property Stock & Stock-In': [],
    'Inventory Adjustments': [],
    'Requisitions, Assets & Reports': [],
    Other: [],
  };

  permissionList.forEach((perm) => {
    const label = String(perm.name || '').toLowerCase(); // Normalize to lowercase for keyword matching

    if (
      label.includes('setting') ||
      label.includes('user') ||
      label.includes('role') ||
      label.includes('permission') ||
      label.includes('audit')
    ) {
      groups['Settings, Users & Access'].push(perm);
    } else if (
      label.includes('master') ||
      (label.includes('propert') && !label.includes('stock') && !label.includes('parstock')) // Keep property stock/parstock out of master/property setup
    ) {
      groups['Master Data & Properties'].push(perm);
    } else if (label.includes('warehouse')) {
      groups['Warehouse Stock & Stock-In'].push(perm);
    } else if (
      label.includes('property stock') ||
      label.includes('property parstock') ||
      label.includes('property stock-in')
    ) {
      groups['Property Stock & Stock-In'].push(perm);
    } else if (label.includes('adjustment')) {
      groups['Inventory Adjustments'].push(perm);
    } else if (
      label.includes('requisition') ||
      label.includes('asset') ||
      label.includes('report')
    ) {
      groups['Requisitions, Assets & Reports'].push(perm);
    } else {
      groups['Other'].push(perm); // Fallback group so uncategorized permissions still appear
    }
  });

  return Object.entries(groups).filter(([, items]) => items.length > 0); // Hide empty category boxes
};

export function RolePermissionsModal({
  isOpen,
  onClose,
  role = null, // Role whose permissions are being assigned
  permissions = [], // Full list of available permissions from backend
}) {
  const { auth } = usePage().props; // Read authenticated user shared via HandleInertiaRequests
  const userPermissions = auth?.user?.permissions ?? [];

  // Allow editing if user has Manage Roles or Manage Permissions; otherwise view-only
  const canEditPermissions =
    userPermissions.includes('Manage Roles') ||
    userPermissions.includes('Manage Permissions');
  const isReadOnly = !canEditPermissions;

  const [selectedPermissionIds, setSelectedPermissionIds] = useState([]); // Tracks checked permission IDs
  const [isSyncing, setIsSyncing] = useState(false); // Disables buttons while saving

  // Sync initial checked IDs whenever the modal opens or target role changes
  useEffect(() => {
    if (!isOpen || !role) return;

    const currentIds = Array.isArray(role.permissions)
      ? role.permissions.map((p) => Number(p.id)) // Convert IDs to numbers for consistent matching
      : [];

    setSelectedPermissionIds(currentIds);
  }, [isOpen, role]);

  if (!isOpen || !role) return null; // Do not render modal when closed or no role is selected

  // Toggle a single permission checkbox on or off
  const togglePermissionSelection = (permissionId) => {
    if (isReadOnly) return; // Block state changes in read-only mode

    const idNum = Number(permissionId);
    setSelectedPermissionIds((prev) =>
      prev.includes(idNum) ? prev.filter((id) => id !== idNum) : [...prev, idNum]
    );
  };

  // Select all permissions in a category, or unselect all if every item in that group is checked
  const handleToggleCategory = (categoryIds) => {
    if (isReadOnly) return; // Block bulk toggles in read-only mode

    const allSelected =
      categoryIds.length > 0 && categoryIds.every((id) => selectedPermissionIds.includes(id));

    if (allSelected) {
      setSelectedPermissionIds((prev) => prev.filter((id) => !categoryIds.includes(id))); // Remove this category's IDs
    } else {
      setSelectedPermissionIds((prev) => Array.from(new Set([...prev, ...categoryIds]))); // Merge IDs without duplicates
    }
  };

  // Persist selected permission IDs to Spatie via RoleController@syncPermissions
  const handleSave = () => {
    if (isSyncing || isReadOnly) return; // Prevent saving in read-only mode or double submits

    const syncPromise = new Promise((resolve, reject) => {
      router.put(
        route('roles.permissions.sync', role.id),
        { permissions: selectedPermissionIds },
        {
          preserveScroll: true, // Keep page scroll position after Inertia reload
          onStart: () => setIsSyncing(true),
          onSuccess: () => {
            onClose(); // Close modal after save succeeds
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

  const categorizedPermissions = categorizePermissions(permissions); // Group permissions into 2-column sections

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-sm p-4">
      <div className="bg-white rounded-xl shadow-xl border border-slate-200 w-full max-w-5xl overflow-hidden"> {/* Wide landscape modal */}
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
            className="text-slate-400 hover:text-slate-600 cursor-pointer transition p-1 rounded-lg" // Hand pointer on close button
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 max-h-[70vh] overflow-y-auto">
          {categorizedPermissions.length > 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 items-start"> {/* Two-column landscape layout */}
              {categorizedPermissions.map(([categoryName, categoryPerms]) => {
                const categoryIds = categoryPerms.map((p) => Number(p.id));
                const allSelected =
                  categoryIds.length > 0 &&
                  categoryIds.every((id) => selectedPermissionIds.includes(id));

                return (
                  <div
                    key={categoryName}
                    className="border border-slate-200 rounded-lg overflow-hidden"
                  >
                    <div className="flex items-center justify-between px-3 py-1.5 bg-slate-50 border-b border-slate-200">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-slate-700">
                        {categoryName} ({categoryPerms.length})
                      </span>
                      {!isReadOnly && (
                        <button
                          type="button"
                          onClick={() => handleToggleCategory(categoryIds)} // Toggle all permissions in category
                          className="text-[11px] font-medium text-indigo-600 hover:text-indigo-800 cursor-pointer" // Hand pointer on Select All / Unselect All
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
                              checked={checked} // Controlled checkbox state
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
            className="px-3.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded-lg cursor-pointer transition border border-slate-300" // Hand pointer on Cancel 
          >
            Cancel
          </button>
          {!isReadOnly && (
            <button
              type="button"
              disabled={isSyncing}
              onClick={handleSave}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-medium text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg shadow-sm cursor-pointer transition disabled:opacity-50" // Hand pointer on Save Permissions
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