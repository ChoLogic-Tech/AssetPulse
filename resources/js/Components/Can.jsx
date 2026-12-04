import React from "react";
import { usePage } from "@inertiajs/react";

// Normalize a single permission string or an array of strings into a clean array
function toPermissionArray(value) {
    if (!value) return [];
    return Array.isArray(value) ? value : [value];
}

// Default UI guard: evaluates all roles uniformly against their assigned Spatie permissions
export default function Can({
    permission = null,
    permissions = null,
    requireAll = false,
    fallback = null,
    children,
}) {
    const { props } = usePage();
    const user = props?.auth?.user ?? null;

    // Hide UI element if no authenticated user is present
    if (!user) {
        return fallback;
    }

    const userPermissions = user?.permissions ?? [];

    const targetPermissions = [
        ...toPermissionArray(permission),
        ...toPermissionArray(permissions),
    ];

    // Render children by default when no permission requirement is passed
    if (targetPermissions.length === 0) {
        return <>{children}</>;
    }

    // Match ANY permission by default, or ALL when requireAll is true
    const hasPermission = requireAll
        ? targetPermissions.every((perm) => userPermissions.includes(perm))
        : targetPermissions.some((perm) => userPermissions.includes(perm));

    if (!hasPermission) {
        return fallback;
    }

    return <>{children}</>;
}