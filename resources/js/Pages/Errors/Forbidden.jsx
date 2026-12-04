import React from 'react';
import { Head, Link } from '@inertiajs/react';
import { ShieldAlert, ArrowLeft, Home } from 'lucide-react';

export default function Forbidden({ message = 'You do not have permission to access this page.' }) {
  return (
    <>
      <Head title="403 — Access Denied" />
      <div className="min-h-screen bg-slate-100 flex items-center justify-center p-6">
        <div className="bg-white rounded-xl shadow-lg border border-slate-200 max-w-md w-full p-6 text-center space-y-4">
          <div className="w-14 h-14 rounded-full bg-rose-50 text-rose-600 flex items-center justify-center mx-auto">
            <ShieldAlert className="w-7 h-7" />
          </div>

          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-rose-600">
              Error 403
            </p>
            <h1 className="text-xl font-bold text-slate-900 mt-1">
              Access Denied
            </h1>
            <p className="text-sm text-slate-600 mt-2">
              {message}
            </p>
            <p className="text-xs text-slate-400 mt-1.5">
              If you believe this is a mistake, ask an administrator to assign the required permission to your role.
            </p>
          </div>

          <div className="flex items-center justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={() => window.history.back()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer transition"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Go Back
            </button>

            <Link
              href={route('dashboard')}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg shadow-sm transition"
            >
              <Home className="w-3.5 h-3.5" />
              Dashboard
            </Link>
          </div>
        </div>
      </div>
    </>
  );
}