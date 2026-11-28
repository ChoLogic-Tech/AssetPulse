<?php

namespace App\Http\Controllers;

use App\Models\Role; // Passed so the Roles & Permissions page has full role data
use Illuminate\Database\QueryException;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;
use Inertia\Inertia;
use Spatie\Permission\Models\Permission; // Spatie Permission model backed by permissions table

class PermissionController extends Controller
{
    // Load permissions (including description) and roles for the UI
    public function index()
    {
        $permissions = Permission::query()
            ->orderBy('id', 'asc')
            ->get()
            ->map(function ($permission) {
                return [
                    'id' => (int) $permission->id,
                    'name' => (string) $permission->name,
                    'description' => $permission->description, // Expose permission description to React
                    'guard_name' => (string) ($permission->guard_name ?? 'web'),
                    'assigned_users_count' => (int) $permission->users()->count(), // Direct user assignments via model_has_permissions
                    'assigned_roles_count' => (int) $permission->roles()->count(), // Role assignments via role_has_permissions
                ];
            })
            ->values();

        $roles = Role::query()
            ->with('permissions:id,name') // Load permissions assigned to each role
            ->orderBy('id', 'asc')
            ->get()
            ->map(function ($role) {
                $directRoleUsersCount = (int) DB::table('users')
                    ->where('role_id', $role->id)
                    ->count();
                $spatieUsersCount = (int) $role->users()->count();

                return [
                    'id' => (int) $role->id,
                    'name' => (string) $role->name,
                    'description' => $role->description,
                    'guard_name' => (string) ($role->guard_name ?? 'web'),
                    'permissions' => $role->permissions->map(fn ($p) => [
                        'id' => (int) $p->id,
                        'name' => (string) $p->name,
                    ])->values(),
                    'active_users_count' => max($directRoleUsersCount, $spatieUsersCount),
                ];
            })
            ->values();

        return Inertia::render('Settings/RolesAndPermissions', [
            'roles' => $roles,
            'permissions' => $permissions,
        ]);
    }

    // Create a new permission with optional description and log to audit_logs
    public function store(Request $request)
    {
        $validated = $request->validate([
            'name' => [
                'required',
                'string',
                'max:100',
                Rule::unique('permissions', 'name')->where('guard_name', 'web'), // Unique permission name on 'web' guard
            ],
            'description' => ['nullable', 'string'], // Optional description explaining scope/usage
        ], [
            'name.required' => 'Permission name is required.',
            'name.unique'   => 'A permission with this name already exists.',
            'name.max'      => 'Permission name must not exceed 100 characters.',
        ]);

        DB::transaction(function () use ($validated) {
            $permission = Permission::create([
                'name'        => trim($validated['name']),
                'description' => isset($validated['description']) && trim($validated['description']) !== ''
                    ? trim($validated['description'])
                    : null,
                'guard_name'  => 'web', // Match guard_name on App\Models\User and Role
            ]);

            $this->writeAuditLog( // Record permission creation in audit_logs
                actionType: 'PERMISSION_CREATE',
                recordId: (int) $permission->id,
                description: sprintf('Created permission %s', $permission->name)
            );
        });

        return redirect()->back()->with('success', 'Permission created successfully.');
    }

    // Update an existing permission's name and description, then log to audit_logs
    public function update(Request $request, Permission $permission)
    {
        $validated = $request->validate([
            'name' => [
                'required',
                'string',
                'max:100',
                Rule::unique('permissions', 'name') // Ignore current permission ID during update
                    ->where('guard_name', $permission->guard_name ?? 'web')
                    ->ignore($permission->id),
            ],
            'description' => ['nullable', 'string'], // Optional updated description
        ], [
            'name.required' => 'Permission name is required.',
            'name.unique'   => 'A permission with this name already exists.',
            'name.max'      => 'Permission name must not exceed 100 characters.',
        ]);

        DB::transaction(function () use ($permission, $validated) {
            $oldName = (string) $permission->name;
            $newName = trim($validated['name']);

            $permission->update([
                'name'        => $newName,
                'description' => isset($validated['description']) && trim($validated['description']) !== ''
                    ? trim($validated['description'])
                    : null,
            ]);

            $logDescription = $oldName !== $newName
                ? sprintf('Updated permission %s -> %s', $oldName, $newName)
                : sprintf('Updated permission %s', $newName);

            $this->writeAuditLog( // Record permission update in audit_logs
                actionType: 'PERMISSION_UPDATE',
                recordId: (int) $permission->id,
                description: $logDescription
            );
        });

        return redirect()->back()->with('success', 'Permission updated successfully.');
    }

    // Delete a permission only if it is not assigned to roles or users
    public function destroy(Permission $permission)
    {
        try {
            DB::transaction(function () use ($permission) {
                $permissionId = (int) $permission->id;
                $permissionName = (string) $permission->name;

                $rolesCount = (int) $permission->roles()->count(); // Check role_has_permissions usage
                $usersCount = (int) $permission->users()->count(); // Check model_has_permissions usage

                if ($rolesCount > 0 || $usersCount > 0) { // Block deletion if still assigned
                    throw ValidationException::withMessages([
                        'permission' => [
                            "Cannot delete {$permissionName} because it is still assigned to roles or users.",
                        ],
                    ]);
                }

                $permission->delete(); // Delete permission record

                $this->writeAuditLog( // Record permission deletion in audit_logs
                    actionType: 'PERMISSION_DELETE',
                    recordId: $permissionId,
                    description: sprintf('Deleted permission %s', $permissionName)
                );
            });

            return redirect()->back()->with('success', 'Permission deleted successfully.');
        } catch (QueryException $e) {
            if ($e->getCode() === '23503') { // Catch PostgreSQL foreign key error
                throw ValidationException::withMessages([
                    'permission' => [
                        "Cannot delete {$permission->name} because it is still referenced by existing records.",
                    ],
                ]);
            }

            throw $e;
        }
    }

    // Insert a row into audit_logs for permission actions
    private function writeAuditLog(string $actionType, int $recordId, string $description): void
    {
        $actor = Auth::user();
        if (!$actor) {
            return;
        }

        DB::table('audit_logs')->insert([
            'user_id'     => $actor->id,
            'action_type' => $actionType,
            'table_name'  => 'permissions',
            'record_id'   => $recordId,
            'description' => $description,
            'created_at'  => now(),
        ]);
    }
}