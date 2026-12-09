<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class Property_inventory extends Model
{
    // Explicitly point to singular property_inventory table in PostgreSQL
    protected $table = 'property_inventory';

    public $timestamps = false;

    protected $fillable = [
        'property_id',
        'item_id',
        'qty',
    ];

    protected function casts(): array
    {
        return [
            'property_id' => 'integer',
            'item_id' => 'integer',
            'qty' => 'integer',
        ];
    }

    public function property(): BelongsTo
    {
        return $this->belongsTo(Property::class, 'property_id');
    }

    public function item(): BelongsTo
    {
        return $this->belongsTo(ItemMasterlist::class, 'item_id');
    }
}