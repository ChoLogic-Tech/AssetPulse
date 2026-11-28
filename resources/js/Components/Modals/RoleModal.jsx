import React, { useEffect } from 'react';
import { useForm } from '@inertiajs/react'; // Inertia form helper for validation, processing state, and requests
import { Shield, X, CheckCircle2 } from 'lucide-react';
import { toast } from 'sonner';

export function RoleModal({
  isOpen,
  onClose,
  mode = 'create', // 'create' or 'edit'
  role = null, // Existing role object when mode === 'edit'
}) {
  const { data, setData, post, put, processing, errors, reset, clearErrors } = useForm({
    name: '',
    description: '',
  });

  useEffect(() => {
    if (!isOpen) return;
    clearErrors(); // Clear previous validation errors whenever the modal opens

    if (mode === 'edit' && role) {
      setData({
        name: role.name || '',
        description: role.description || '',
      });
    } else {
      reset(); // Reset fields to empty when creating a new role
    }
  }, [isOpen, mode, role]);

  if (!isOpen) return null; // Do not render modal markup while closed

  const handleSubmit = (e) => {
    e.preventDefault();
    if (processing) return; // Prevent duplicate form submissions

    const isCreate = mode === 'create';
    const submittedName = data.name.trim(); // Capture role name before resetting form

    const requestPromise = new Promise((resolve, reject) => {
      const callbacks = {
        preserveScroll: true, // Keep page scroll position after Inertia redirect
        onSuccess: () => {
          onClose();
          if (isCreate) reset();
          resolve({ name: submittedName });
        },
        onError: (err) => reject(err),
      };

      if (isCreate) {
        post(route('roles.store'), callbacks); // Submit new role via POST to roles.store
      } else {
        put(route('roles.update', role.id), callbacks); // Submit updated role via PUT to roles.update
      }
    });

    toast.promise(requestPromise, {
      loading: isCreate ? 'Creating role...' : 'Updating role...',
      success: (res) =>
        isCreate
          ? `Role "${res.name}" successfully created.`
          : `Role "${res.name}" successfully updated.`,
      error: isCreate
        ? 'Failed to create role. Please check the form for errors.'
        : 'Failed to update role. Please check the form for errors.',
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-sm p-4">
      <div className="bg-white rounded-xl shadow-xl border border-slate-200 w-full max-w-lg overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <Shield className="w-5 h-5 text-indigo-600" />
            <h3 className="font-bold text-slate-800">
              {mode === 'create' ? 'Add New Role' : 'Edit Role'}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-600 transition p-1 rounded-lg"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600 mb-1">
              Role Name
            </label>
            <input
              type="text"
              value={data.name}
              onChange={(e) => setData('name', e.target.value)} // Update role name in form state
              placeholder="e.g. Property Manager, Administrator"
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg outline-none focus:border-indigo-600 focus:ring-2 focus:ring-indigo-500/20"
            />
            {errors.name && <p className="text-xs text-rose-600 mt-1">{errors.name}</p>} {/* Validation error for role name */}
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600 mb-1">
              Description / Scope
            </label>
            <textarea
              rows="3"
              value={data.description}
              onChange={(e) => setData('description', e.target.value)} // Update role description in form state
              placeholder="Describe what access or privileges this role has..."
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg outline-none focus:border-indigo-600 focus:ring-2 focus:ring-indigo-500/20 resize-none"
            />
            {errors.description && <p className="text-xs text-rose-600 mt-1">{errors.description}</p>}
          </div>

          <div className="flex justify-end gap-2 pt-4 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100 rounded-lg transition"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={processing} // Disable button while request is submitting
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg shadow-sm transition disabled:opacity-50"
            >
              <CheckCircle2 className="w-4 h-4" />
              {processing
                ? (mode === 'create' ? 'Creating...' : 'Saving...')
                : (mode === 'create' ? 'Create Role' : 'Save Changes')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}