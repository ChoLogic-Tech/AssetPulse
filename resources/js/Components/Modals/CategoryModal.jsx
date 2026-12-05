import React, { useEffect, useRef } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { router, useForm } from '@inertiajs/react';
import { toast } from 'sonner';

export function CategoryModal({
  isOpen,
  onClose,
  mode = 'create',
  initialData = null,
}) {
  const isViewOnly = mode === 'view';
  const isEdit = mode === 'edit';

  const activeToastIdRef = useRef(null);
  const isMountedRef = useRef(true);

  const inputClass = (hasError) =>
    `w-full px-3 py-2 text-sm border rounded-lg outline-none disabled:bg-slate-50 disabled:text-slate-500 ${
      hasError
        ? 'border-red-500 focus:ring-2 focus:ring-red-500/20 focus:border-red-600'
        : 'border-slate-200 focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600'
    }`;

  const { data, setData, post, put, processing, errors, reset } = useForm({
    name: initialData?.name || '',
  });

  // Dismisses active toast so unauthorized (403) requests do not show error toasts
  const dismissActiveToast = () => {
    if (activeToastIdRef.current !== null) {
      toast.dismiss(activeToastIdRef.current);
      activeToastIdRef.current = null;
    }
  };

  // Listens for 403 invalid responses and cleans up toasts on unmount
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

  // Populates or resets form fields when modal opens
  useEffect(() => {
    if (!isOpen) return;

    if (initialData && (isEdit || isViewOnly)) {
      setData({
        name: initialData.name || '',
      });
    } else {
      reset();
    }
  }, [isOpen, initialData, mode]);

  if (!isOpen) return null;

  // Submits create or update request
  const handleSubmit = (e) => {
    e.preventDefault();
    if (isViewOnly || processing) return;

    const categoryName = (data?.name || '').trim();
    dismissActiveToast();

    if (mode === 'create') {
      const toastId = toast.loading('Adding category...');
      activeToastIdRef.current = toastId;

      post(route('categories.store'), {
        preserveScroll: true,
        onSuccess: () => {
          if (!isMountedRef.current) return;
          reset();
          onClose();
          toast.success(`Category "${categoryName}" successfully created.`, { id: toastId });
          activeToastIdRef.current = null;
        },
        onError: (err) => {
          if (!isMountedRef.current) return;
          toast.error(
            err?.name || 'Failed to create category. Please check the form for errors.',
            { id: toastId }
          );
          activeToastIdRef.current = null;
        },
      });
    } else {
      if (!initialData?.id) return;

      const toastId = toast.loading('Updating category...');
      activeToastIdRef.current = toastId;

      put(route('categories.update', initialData.id), {
        onSuccess: () => {
          if (!isMountedRef.current) return;
          onClose();
          toast.success(`Category "${categoryName}" successfully updated.`, { id: toastId });
          activeToastIdRef.current = null;
        },
        onError: () => {
          if (!isMountedRef.current) return;
          toast.error('Failed to update category. Please check the form for errors.', {
            id: toastId,
          });
          activeToastIdRef.current = null;
        },
      });
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-sm p-4">
      <div className="bg-white rounded-xl shadow-xl border border-slate-200 w-full max-w-md overflow-hidden">
        <div className="px-6 py-4 bg-slate-50 border-b border-slate-200 flex justify-between items-center">
          <h3 className="font-semibold text-slate-800">
            {mode === 'create' && 'Add New Category'}
            {mode === 'edit' && 'Edit Category Record'}
            {mode === 'view' && 'Category Details'}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-600 text-lg"
          >
            &times;
          </button>
        </div>

        <form className="p-6 space-y-4" onSubmit={handleSubmit}>
          <div>
            <label className="block text-xs font-semibold text-slate-600 uppercase mb-1">
              Category Name *
            </label>
            <input
              type="text"
              disabled={isViewOnly}
              placeholder="e.g. Networking, Computer Peripherals, etc."
              value={data?.name ?? ''}
              onChange={(e) => setData('name', e.target.value)}
              className={inputClass(Boolean(errors.name))}
            />
            {errors.name && <p className="mt-1 text-xs text-red-600">{errors.name}</p>}
          </div>

          <div className="pt-4 border-t border-slate-100 flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100 rounded-lg transition border border-slate-200 disabled:opacity-50 inline-flex items-center gap-1.5"
            >
              {isViewOnly ? 'Close' : 'Cancel'}
            </button>
            {!isViewOnly && (
              <button
                type="submit"
                disabled={processing}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg shadow-sm transition disabled:opacity-50"
              >
                <CheckCircle2 className="w-4 h-4" />
                {processing
                  ? mode === 'create'
                    ? 'Creating...'
                    : 'Saving...'
                  : mode === 'create'
                  ? 'Create Category'
                  : 'Save Changes'}
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}