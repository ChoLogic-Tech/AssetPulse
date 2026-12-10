<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class AssetUnits extends Model
{
    protected $table = 'asset_units';

    // Disable created_at/updated_at timestamps to match existing table behavior
    public $timestamps = false;

    protected $fillable = [
        'item_id',
        'supplier_id',
        'serial_number',
        'asset_type',          // 'hardware' or 'software' (1-to-1)
        'license',             // License key or entitlement reference
        'status',
        'property_id',
        'location_id',
        'date_received',
        'warranty_expiration', // Warranty or license expiration date
    ];

    protected $casts = [
        // Format date consistently for Inertia/JSON responses
        'warranty_expiration' => 'date:Y-m-d',
    ];

    public function item(): BelongsTo
    {
        return $this->belongsTo(ItemMasterlist::class, 'item_id');
    }

    public function supplier(): BelongsTo
    {
        return $this->belongsTo(Supplier::class, 'supplier_id');
    }

    public function property(): BelongsTo
    {
        return $this->belongsTo(Property::class, 'property_id');
    }

    public function location(): BelongsTo
    {
        return $this->belongsTo(Location::class, 'location_id');
    }
}