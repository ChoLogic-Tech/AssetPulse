import React, { useEffect, useRef, useState } from "react";
import { router, usePage } from "@inertiajs/react";
import Sidebar from "@/Components/Sidebar";
import Navbar from "@/Components/Navbar";
import { Toaster, toast } from "sonner";
import { AccessDeniedModal } from "@/Components/Modals/AccessDeniedModal";

export default function AuthenticatedLayout({ user, pageTitle, children }) {
  const { props } = usePage();

  const [accessDenied, setAccessDenied] = useState({
    open: false,
    title: "Access Denied",
    message: "You do not have permission to perform this action.",
    actionLabel: null,
  });

  const blockedBy403Ref = useRef(false);
  const consumedFlashKeyRef = useRef(null);

  useEffect(() => {
    const clearAllToasts = () => {
      toast.dismiss();
    };

    const removeBeforeListener = router.on("before", () => {
      blockedBy403Ref.current = false;
    });

    const removeInvalidListener = router.on("invalid", (event) => {
      const status = event.detail?.response?.status;

      if (status === 403) {
        event.preventDefault();
        blockedBy403Ref.current = true;
        // Mark current flash (if any) as already handled/ignored so Go Back won't fire it
        consumedFlashKeyRef.current = JSON.stringify(props?.flash ?? null);
        clearAllToasts();

        const method = event.detail?.visit?.method?.toUpperCase() || "";
        const url = event.detail?.visit?.url?.pathname || "";

        setAccessDenied({
          open: true,
          title: "Permission Required",
          message: "Your role does not have permission to complete this action.",
          actionLabel: method && url ? `${method} ${url}` : null,
        });
      }
    });

    // Clear toasts on browser Back/Forward (popstate), Inertia navigation, and bfcache restore
    const removePopStateListener = router.on("popstate", clearAllToasts);
    const removeNavigateListener = router.on("navigate", clearAllToasts);
    window.addEventListener("pageshow", clearAllToasts);
    window.addEventListener("popstate", clearAllToasts);

    return () => {
      removeBeforeListener();
      removeInvalidListener();
      removePopStateListener();
      removeNavigateListener();
      window.removeEventListener("pageshow", clearAllToasts);
      window.removeEventListener("popstate", clearAllToasts);
    };
  }, [props?.flash]);

  useEffect(() => {
    if (blockedBy403Ref.current || accessDenied.open) {
      return;
    }

    const flashToast = props?.flash?.toast;
    const flashSuccess = props?.flash?.success;
    const flashError = props?.flash?.error;

    const type = flashToast?.type || (flashSuccess ? "success" : flashError ? "error" : null);
    const message = flashToast?.message || flashSuccess || flashError || null;

    if (!type || !message) {
      return;
    }

    const flashKey = `${type}::${message}`;
    if (consumedFlashKeyRef.current === flashKey) {
      return;
    }

    consumedFlashKeyRef.current = flashKey;

    if (type === "success") {
      toast.success(message);
    } else if (type === "error") {
      toast.error(message);
    } else {
      toast(message);
    }
  }, [props?.flash, accessDenied.open]);

  return (
    <div className="flex h-screen bg-slate-100 overflow-hidden">
      <Sidebar />

      <div className="flex-1 flex flex-col min-w-0 overflow-y-auto">
        <Navbar user={user} pageTitle={pageTitle} />

        <main className="p-6 flex-1">
          {children}
        </main>

        <Toaster
          position="bottom-right"
          richColors
          expand={true}
        />

        <AccessDeniedModal
          isOpen={accessDenied.open}
          onClose={() => {
            blockedBy403Ref.current = false;
            toast.dismiss();
            setAccessDenied((prev) => ({ ...prev, open: false }));
          }}
          title={accessDenied.title}
          message={accessDenied.message}
          actionLabel={accessDenied.actionLabel}
        />
      </div>
    </div>
  );
}