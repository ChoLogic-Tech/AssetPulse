import React, { useEffect, useState } from "react";
import { router } from "@inertiajs/react";
import Sidebar from "@/Components/Sidebar";
import Navbar from "@/Components/Navbar";
import { Toaster, toast } from "sonner";
import Can from "@/Components/Can";
import { AccessDeniedModal } from "@/Components/Modals/AccessDeniedModal";

export default function AuthenticatedLayout({ user, pageTitle, children }) {
  // Stores state for the 403 "Access Denied" modal
  const [accessDenied, setAccessDenied] = useState({
    open: false,
    title: "Access Denied",
    message: "You do not have permission to perform this action.",
    actionLabel: null,
  });

  useEffect(() => {
    // Intercept 403 responses from Inertia requests and open the modal
    const removeInvalidListener = router.on("invalid", (event) => {
      const status = event.detail?.response?.status;

      if (status === 403) {
        event.preventDefault();
        toast.dismiss(); // Clear any active loading toast when access is denied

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

    return () => {
      removeInvalidListener();
    };
  }, []);

  return (
    <div className="flex h-screen bg-slate-100 overflow-hidden">
      {/* Left navigation sidebar */}
      <Sidebar />

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 overflow-y-auto">
        {/* Top Navbar */}
        <Navbar user={user} pageTitle={pageTitle} />

        {/* Page Content (unwrapped so every route renders its own page) */}
        <main className="p-6 flex-1">
          {children}
        </main>

        {/* Global Sonner Toaster positioned at the bottom right */}
        <Toaster
          position="bottom-right"
          richColors
          expand={true}
        />

        {/* Modal shown when a user attempts an unauthorized action (HTTP 403) */}
        <AccessDeniedModal
          isOpen={accessDenied.open}
          onClose={() => setAccessDenied((prev) => ({ ...prev, open: false }))}
          title={accessDenied.title}
          message={accessDenied.message}
          actionLabel={accessDenied.actionLabel}
        />
      </div>
    </div>
  );
}