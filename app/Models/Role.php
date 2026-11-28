<?php

namespace App\Models;

use Spatie\Permission\Models\Role as SpatieRole; // Extends Spatie's Role so permissions(), syncPermissions(), and users() work

class Role extends SpatieRole
{
    protected $table = 'roles'; // Explicitly bind model to the roles table

    protected string $guard_name = 'web'; // Match default 'web' guard used by App\Models\User

    public $timestamps = false; // Keep timestamps disabled since roles table has no created_at/updated_at in your setup

    protected $fillable = [
        'name',
        'description',
        'guard_name',
    ];
}