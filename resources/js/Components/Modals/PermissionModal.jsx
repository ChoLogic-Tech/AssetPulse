import React, { useEffect } from 'react';
import { useForm } from '@inertiajs/react'; // Inertia form helper for submitting and showing validation errors
import { KeyRound, X, CheckCircle2 } from 'lucide-react';
import { toast } from 'sonner';

export function PermissionModal({
  isOpen,
  onClose,
  mode = 'create', // 'create' or 'edit'
  permission = null, // Receives `permission` object when editing
}) {
  const { data, setData, post, put, processing, errors, reset, clearErrors } = useForm({
    name: '',
    description: '', // Permission description field
  });

  useEffect(() => {
    if (!isOpen) return;
    clearErrors(); // Clear old errors when modal opens

    if (mode === 'edit' && permission) {
      setData({
        name: permission.name || '', // Prefill permission name when editing
        description: permission.description || '', // Prefill permission description when editing
      });
    } else {
      reset(); // Reset fields when creating
    }
  }, [isOpen, mode, permission]);

  if (!isOpen) return null; // Hide modal when closed

  const handleSubmit = (e) => {
    e.preventDefault();
    if (processing) return; // Prevent double submits

    const isCreate = mode === 'create';
    const submittedName = data.name.trim(); // Save name before reset

    const requestPromise = new Promise((resolve, reject) => {
      const callbacks = {
        preserveScroll: true,
        onSuccess: () => {
          onClose();
          if (isCreate) reset();
          resolve({ name: submittedName });
        },
        onError: (err) => {
          const firstMessage = err?.name || err?.description || 'Please check the form for errors.'; // Surface first validation error
          reject(new Error(firstMessage));
        },
      };

      if (isCreate) {
        post(route('permissions.store'), callbacks); // Calls PermissionController@store
      } else {
        put(route('permissions.update', permission.id), callbacks); // Calls PermissionController@update
      }
    });

    toast.promise(requestPromise, {
      loading: isCreate ? 'Creating permission...' : 'Updating permission...',
      success: (res) =>
        isCreate
          ? `Permission "${res.name}" successfully created.`
          : `Permission "${res.name}" successfully updated.`,
      error: (err) =>
        err instanceof Error
          ? err.message
          : 'Failed to save permission. Please check the form for errors.',
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-sm p-4">
      <div className="bg-white rounded-xl shadow-xl border border-slate-200 w-full max-w-lg overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <KeyRound className="w-5 h-5 text-indigo-600" />
            <h3 className="font-bold text-slate-800">
              {mode === 'create' ? 'Add New Permission' : 'Edit Permission'}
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
              Permission Name
            </label>
            <input
              type="text"
              value={data.name}
              onChange={(e) => setData('name', e.target.value)} // Update permission name in form state
              placeholder="e.g. View Settings, Manage Warehouse Stock"
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg outline-none focus:border-indigo-600 focus:ring-2 focus:ring-indigo-500/20"
            />
            {errors.name && <p className="text-xs text-rose-600 mt-1">{errors.name}</p>} {/* Validation error for permission name */}
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600 mb-1">
              Description / Scope
            </label>
            <textarea
              rows="3"
              value={data.description}
              onChange={(e) => setData('description', e.target.value)} // Update permission description in form state
              placeholder="Describe what action or module this permission controls..."
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg outline-none focus:border-indigo-600 focus:ring-2 focus:ring-indigo-500/20 resize-none"
            />
            {errors.description && <p className="text-xs text-rose-600 mt-1">{errors.description}</p>} {/* Validation error for description */}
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
              disabled={processing}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg shadow-sm transition disabled:opacity-50"
            >
              <CheckCircle2 className="w-4 h-4" />
              {processing
                ? (mode === 'create' ? 'Creating...' : 'Saving...')
                : (mode === 'create' ? 'Create Permission' : 'Save Changes')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}