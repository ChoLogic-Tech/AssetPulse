<?php

namespace App\Http\Middleware;

use App\Models\User;
use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Inertia\Inertia;
use Symfony\Component\HttpFoundation\Response;

class EnsureMaintenanceMode
{
    private const ALLOWED_ROLE_IDS = [1, 11]; // 1 = Super Admin, 3 = Authorized User

    private const ALLOWED_ROLES = ['Super Admin', 'Authorized User']; // Spatie role names

    public function handle(Request $request, Closure $next): Response
    {
        $maintenanceEnabled = filter_var(
            config('app.maintenance_mode', false),
            FILTER_VALIDATE_BOOLEAN
        );

        if (! $maintenanceEnabled) {
            return $next($request);
        }

        // Allow logout, maintenance login page, and login form POST while blocking direct GET /login
        if (
            $request->is('logout')
            || $request->is('maintenance-login')
            || ($request->is('login') && $request->isMethod('post'))
        ) {
            return $next($request);
        }

        $user = $request->user();

        if ($user instanceof User && $this->isAuthorizedDuringMaintenance($user)) {
            return $next($request);
        }

        // Clear any non-authorized session so blocked users cannot stay authenticated
        if ($user) {
            Auth::guard('web')->logout();
            $request->session()->invalidate();
            $request->session()->regenerateToken();
        }

        return Inertia::render('Maintenance', [
            'message' => 'Scheduled system maintenance is currently in progress. Only Super Admin and Authorized User can sign in right now.',
        ])->toResponse($request)->setStatusCode(503);
    }

    private function isAuthorizedDuringMaintenance(User $user): bool
    {
        // Fallback check for legacy role_id column
        if (isset($user->role_id) && in_array((int) $user->role_id, self::ALLOWED_ROLE_IDS, true)) {
            return true;
        }

        // Spatie role check (matches any role in the array)
        if (method_exists($user, 'hasRole') && $user->hasRole(self::ALLOWED_ROLES)) {
            return true;
        }

        // Spatie permission check
        if (method_exists($user, 'can') && $user->can('Manage Maintenance Mode')) {
            return true;
        }

        // Case-insensitive email allowlist check
        $rawEmails = (string) config('app.maintenance_allowed_emails', '');
        $allowedEmails = collect(explode(',', $rawEmails))
            ->map(fn ($email) => strtolower(trim($email)))
            ->filter()
            ->all();

        $userEmail = strtolower(trim((string) ($user->email ?? '')));

        return $userEmail !== '' && in_array($userEmail, $allowedEmails, true);
    }
}