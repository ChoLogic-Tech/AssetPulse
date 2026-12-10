<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class SoftwareLicense extends Model
{
    protected $table = 'software_licenses';

    // Uses created_at default in database rather than Eloquent timestamp management
    public $timestamps = false;

    protected $fillable = [
        'item_id',
        'supplier_id',
        'property_id',
        'software_name',
        'license_key',
        'license_type',
        'billing_cycle',
        'seats_total',
        'seats_used',
        'start_date',
        'renewal_date',
        'status',
        'notes',
    ];

    protected $casts = [
        // Cast seat counts as integers and dates as YYYY-MM-DD
        'seats_total' => 'integer',
        'seats_used' => 'integer',
        'start_date' => 'date:Y-m-d',
        'renewal_date' => 'date:Y-m-d',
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
}