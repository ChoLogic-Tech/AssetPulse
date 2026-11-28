<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class InventoryAdjustment extends Model
{
    // Table name in PostgreSQL
    protected $table = 'inventory_adjustments';

    // Only created_at is present on inventory_adjustments (no updated_at column)
    public $timestamps = false;

    // Mass-assignable columns (adjusted_qty is a STORED generated column in PostgreSQL)
    protected $fillable = [
        'item_id',
        'property_id',
        'old_qty',
        'new_qty',
        'adjusted_by',
        'reason_code',
        'remarks',
        'created_at',
    ];

    // Attribute type casts for consistent numeric and timestamp handling
    protected $casts = [
        'item_id' => 'integer',
        'property_id' => 'integer',
        'old_qty' => 'integer',
        'new_qty' => 'integer',
        'adjusted_qty' => 'integer',
        'adjusted_by' => 'integer',
        'created_at' => 'datetime',
    ];

    // Catalog item being adjusted
    public function item(): BelongsTo
    {
        return $this->belongsTo(ItemMasterlist::class, 'item_id');
    }

    // Target property when scoped to a branch (null indicates Central Warehouse / main_inventory)
    public function property(): BelongsTo
    {
        return $this->belongsTo(Property::class, 'property_id');
    }

    // User who recorded the inventory adjustment
    public function adjustedBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'adjusted_by');
    }
}