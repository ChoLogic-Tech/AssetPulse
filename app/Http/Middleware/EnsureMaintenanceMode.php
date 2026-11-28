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
            'message' => 'Scheduled system maintenance is currently in progress. Only Super Admin and authorized users can sign in right now.',
        ])->toResponse($request)->setStatusCode(503);
    }

    private function isAuthorizedDuringMaintenance(User $user): bool
    {
        // Fallback check if a legacy role_id column is present
        if (isset($user->role_id) && (int) $user->role_id === 1) {
            return true;
        }

        // Check Spatie role and permission
        if (method_exists($user, 'hasRole') && $user->hasRole('Super Admin')) {
            return true;
        }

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