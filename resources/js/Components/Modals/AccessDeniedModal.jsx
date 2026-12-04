import React from 'react';
import { ShieldAlert, X } from 'lucide-react';

export function AccessDeniedModal({
  isOpen,
  onClose,
  title = 'Access Denied',
  message = 'You do not have permission to perform this action.',
  actionLabel = null,
}) {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-sm p-4">
      <div className="bg-white rounded-xl shadow-xl border border-slate-200 w-full max-w-md overflow-hidden">
        {/* Modal Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center justify-center w-7 h-7 rounded-lg bg-rose-50 text-rose-600">
              <ShieldAlert className="w-4 h-4" />
            </span>
            <h3 className="text-sm font-bold text-slate-800">{title}</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-600 cursor-pointer transition p-1 rounded-lg"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-5 text-center space-y-3">
          <div className="w-12 h-12 rounded-full bg-rose-50 text-rose-600 flex items-center justify-center mx-auto">
            <ShieldAlert className="w-6 h-6" />
          </div>
          <div>
            <p className="text-sm font-semibold text-slate-900">{message}</p>
            {actionLabel && (
              <p className="text-xs text-slate-500 mt-1">
                Attempted action: <span className="font-mono text-slate-700">{actionLabel}</span>
              </p>
            )}
            <p className="text-xs text-slate-400 mt-1.5">
              Contact your administrator if you need this permission assigned to your role.
            </p>
          </div>
        </div>

        {/* Modal Footer */}
        <div className="flex justify-end px-5 py-3 border-t border-slate-100 bg-slate-50">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 text-xs font-medium text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg shadow-sm cursor-pointer transition"
          >
            Got it
          </button>
        </div>
      </div>
    </div>
  );
}