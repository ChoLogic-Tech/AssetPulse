<?php

namespace App\Http\Controllers;

use App\Models\Role; // Custom Role model extending Spatie's Role
use Illuminate\Database\QueryException;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;
use Inertia\Inertia;
use Spatie\Permission\Models\Permission; // Spatie Permission model backed by permissions table

class RoleController extends Controller
{
    // Load roles (with assigned permissions & active user count) plus all permissions for the UI
    public function index()
    {
        $roles = Role::query()
            ->with('permissions:id,name') // Load permissions linked to each role via role_has_permissions
            ->orderBy('id', 'asc')
            ->get()
            ->map(function ($role) {
                $directRoleUsersCount = (int) DB::table('users') // Count users referencing this role via role_id
                    ->where('role_id', $role->id)
                    ->count();

                $spatieUsersCount = (int) $role->users()->count(); // Count users assigned via Spatie model_has_roles

                return [
                    'id' => (int) $role->id,
                    'name' => (string) $role->name,
                    'description' => $role->description,
                    'guard_name' => (string) ($role->guard_name ?? 'web'),
                    'permissions' => $role->permissions->map(fn ($p) => [ // Expose assigned permission objects to React
                        'id' => (int) $p->id,
                        'name' => (string) $p->name,
                    ])->values(),
                    'active_users_count' => max($directRoleUsersCount, $spatieUsersCount), // Prevent deleting roles still in use
                ];
            })
            ->values();

        $permissions = Permission::query() // Fetch permissions including description for the table and modal
            ->orderBy('id', 'asc')
            ->get()
            ->map(function ($permission) {
                return [
                    'id' => (int) $permission->id,
                    'name' => (string) $permission->name,
                    'description' => $permission->description, // Pass description so React can display and search it
                    'guard_name' => (string) ($permission->guard_name ?? 'web'),
                    'assigned_users_count' => (int) $permission->users()->count(),
                ];
            })
            ->values();

        return Inertia::render('Settings/RolesAndPermissions', [
            'roles' => $roles,
            'permissions' => $permissions,
            'maintenanceMode' => filter_var(config('app.maintenance_mode', false), FILTER_VALIDATE_BOOLEAN),
        ]);
    }

    // Create a new Spatie role for the 'web' guard and record an audit log entry
    public function store(Request $request)
    {
        $validated = $request->validate([
            'name'        => ['required', 'string', 'max:50', 'unique:roles,name'], // Enforce unique role name in roles table
            'description' => ['nullable', 'string'],
        ], [
            'name.required' => 'Role name is required.',
            'name.unique'   => 'A role with this name already exists.',
            'name.max'      => 'Role name must not exceed 50 characters.',
        ]);

        DB::transaction(function () use ($validated) {
            $role = Role::create([
                'name'        => trim($validated['name']),
                'description' => isset($validated['description']) ? trim($validated['description']) : null,
                'guard_name'  => 'web', // Must match the guard used by App\Models\User
            ]);

            $this->writeAuditLog( // Log role creation to audit_logs
                actionType: 'ROLE_CREATE',
                recordId: (int) $role->id,
                description: sprintf('Created role %s', $role->name)
            );
        });

        return redirect()->back()->with('success', 'Role created successfully.');
    }

    // Update an existing role and record an audit log entry
    public function update(Request $request, Role $role)
    {
        $validated = $request->validate([
            'name'        => ['required', 'string', 'max:50', 'unique:roles,name,' . $role->id], // Ignore current role ID on unique check
            'description' => ['nullable', 'string'],
        ], [
            'name.required' => 'Role name is required.',
            'name.unique'   => 'A role with this name already exists.',
            'name.max'      => 'Role name must not exceed 50 characters.',
        ]);

        DB::transaction(function () use ($role, $validated) {
            $oldName = (string) $role->name; // Capture previous name for audit log description
            $newName = trim($validated['name']);

            $role->update([
                'name'        => $newName,
                'description' => isset($validated['description']) ? trim($validated['description']) : null,
            ]);

            $logDescription = $oldName !== $newName
                ? sprintf('Updated role %s -> %s', $oldName, $newName)
                : sprintf('Updated role %s', $newName);

            $this->writeAuditLog( // Log role update to audit_logs
                actionType: 'ROLE_UPDATE',
                recordId: (int) $role->id,
                description: $logDescription
            );
        });

        return redirect()->back()->with('success', 'Role updated successfully.');
    }

    // Sync permissions assigned to a role in role_has_permissions
    public function syncPermissions(Request $request, Role $role)
    {
        $validated = $request->validate([
            'permissions'   => ['present', 'array'], // Always expect an array so unchecking all sends []
            'permissions.*' => ['integer', 'exists:permissions,id'], // Ensure every permission ID exists in permissions table
        ]);

        DB::transaction(function () use ($role, $validated) {
            $permissionIds = array_map('intval', $validated['permissions']); // Normalize IDs to integers
            $permissions = Permission::query() // Load Permission models so Spatie matches guard_name cleanly
                ->whereIn('id', $permissionIds)
                ->get();

            $role->syncPermissions($permissions); // Replaces role_has_permissions rows for this role

            $this->writeAuditLog( // Log permission sync to audit_logs
                actionType: 'ROLE_PERMISSIONS_SYNC',
                recordId: (int) $role->id,
                description: sprintf('Updated permissions for role %s (%d assigned)', $role->name, $permissions->count())
            );
        });

        return redirect()->back()->with('success', 'Role permissions updated successfully.');
    }

    // Delete a role only if no users are assigned to it
    public function destroy(Role $role)
    {
        try {
            DB::transaction(function () use ($role) {
                $roleId = (int) $role->id;
                $roleName = (string) $role->name;

                $assignedUsersCount = (int) DB::table('users') // Check users.role_id assignments
                    ->where('role_id', $roleId)
                    ->count();

                $spatieUsersCount = (int) $role->users()->count(); // Check Spatie model_has_roles assignments
                $totalAssigned = max($assignedUsersCount, $spatieUsersCount);

                if ($totalAssigned > 0) { // Block deletion when users still have this role
                    $userLabel = $totalAssigned === 1 ? 'user' : 'users';

                    throw ValidationException::withMessages([
                        'role' => [
                            "Cannot delete {$roleName} because it is assigned to {$totalAssigned} {$userLabel}.",
                        ],
                    ]);
                }

                $role->delete(); // Delete role record

                $this->writeAuditLog( // Log role deletion to audit_logs
                    actionType: 'ROLE_DELETE',
                    recordId: $roleId,
                    description: sprintf('Deleted role %s', $roleName)
                );
            });

            return redirect()->back()->with('success', 'Role deleted successfully.');
        } catch (QueryException $e) {
            if ($e->getCode() === '23503') { // Catch PostgreSQL foreign key constraint error
                throw ValidationException::withMessages([
                    'role' => [
                        "Cannot delete {$role->name} because it is still referenced by existing records.",
                    ],
                ]);
            }

            throw $e;
        }
    }

    // Insert a row into audit_logs for role actions
    private function writeAuditLog(string $actionType, int $recordId, string $description): void
    {
        $actor = Auth::user(); // Authenticated user who triggered the action
        if (!$actor) {
            return;
        }

        DB::table('audit_logs')->insert([
            'user_id'     => $actor->id,
            'action_type' => $actionType,
            'table_name'  => 'roles',
            'record_id'   => $recordId,
            'description' => $description,
            'created_at'  => now(),
        ]);
    }
}