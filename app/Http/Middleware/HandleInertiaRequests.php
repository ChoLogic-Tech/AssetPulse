<?php

namespace App\Http\Middleware;

use Illuminate\Http\Request;
use Inertia\Middleware;

class HandleInertiaRequests extends Middleware
{
    /**
     * The root template that is loaded on the first page visit.
     *
     * @var string
     */
    protected $rootView = 'app';

    /**
     * Determine the current asset version.
     */
    public function version(Request $request): ?string
    {
        return parent::version($request);
    }

    /**
     * Define the props that are shared by default across all Inertia pages.
     *
     * @return array<string, mixed>
     */
    public function share(Request $request): array
    {
        $user =$request->user();

        // Eager-load role and primary property to prevent N+1 queries on every request
        if ($user) {$user->loadMissing('role', 'property');
        }

        // Collect all property IDs assigned to the user (supports multi-property relation or single property_id column)
        $assignedPropertyIds = [];
        if ($user) {
            if (method_exists($user, 'properties')) {
                $assignedPropertyIds =$user->properties()
                    ->pluck('properties.id')
                    ->map(fn ($id) => (int)$id)
                    ->unique()
                    ->values()
                    ->all();
            } elseif ($user->property_id !== null) {
                $assignedPropertyIds = [(int)$user->property_id];
            }
        }

        return [
            ...parent::share($request),
            'auth' => [
                'user' => $user ? [
                    'id' => $user->id,
                    'fname' => $user->fname,
                    'lname' => $user->lname,
                    'username' => $user->username,
                    'email' => $user->email,
                    'role_id' => $user->role_id,
                    'property_id' => $user->property_id,
                    // Shared list of property IDs this user is allowed to manage
                    'assigned_property_ids' => $assignedPropertyIds,
                    'status' => $user->status,
                    'last_login_at' => $user->last_login_at,
                    'last_login_ip' => $user->last_login_ip,
                    'created_at' => $user->created_at,
                    'role_name' => $user->role_name ?? $user->role?->name,
                    'property_name' => $user->property_name ?? $user->property?->name,
                    // Spatie roles and permissions used for frontend UI gating
                    'roles' => method_exists($user, 'getRoleNames') ?$user->getRoleNames()->values()->all() : [],
                    'permissions' => method_exists($user, 'getAllPermissions') ?$user->getAllPermissions()->pluck('name')->values()->all() : [],
                    // Note: remember_token and password are completely omitted here
                ] : null,
            ],
            'appVersion' => config('app.version', 'v1.0.0'),
            'client_ip' => $request->ip(),
            'flash' => [
                'success' => fn () => $request->session()->get('success'),
                'error' => fn () => $request->session()->get('error'),
            ],
        ];
    }
}