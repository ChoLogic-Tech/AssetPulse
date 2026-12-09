<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class ItemDeployment extends Model
{
    protected $table = 'item_deployments';

    // item_deployments has created_at and no updated_at column in PostgreSQL
    public const UPDATED_AT = null;

    protected $fillable = [
        'reference_no',
        'property_id',
        'location_id',
        'assigned_to',
        'deployed_by',
        'record_type',
        'status',
        'expected_return_date',
        'returned_at',
        'remarks',
        'created_at',
    ];

    protected function casts(): array
    {
        return [
            'property_id' => 'integer',
            'location_id' => 'integer',
            'deployed_by' => 'integer',
            'expected_return_date' => 'date',
            'returned_at' => 'datetime',
            'created_at' => 'datetime',
        ];
    }

    public function items(): HasMany
    {
        return $this->hasMany(ItemDeploymentItem::class, 'deployment_id');
    }

    public function property(): BelongsTo
    {
        return $this->belongsTo(Property::class, 'property_id');
    }

    public function location(): BelongsTo
    {
        return $this->belongsTo(Location::class, 'location_id');
    }

    public function deployedBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'deployed_by');
    }
}