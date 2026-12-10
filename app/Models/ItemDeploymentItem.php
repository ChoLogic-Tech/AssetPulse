<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class ItemDeploymentItem extends Model
{
    protected $table = 'item_deployment_items';

    public $timestamps = false;

    protected $fillable = [
        'deployment_id',
        'item_id',
        'asset_unit_id',
        'license_key_id',
        'quantity',
        'returned_qty',
    ];

    protected function casts(): array
    {
        return [
            'license_key_id' => 'integer',
            'quantity' => 'integer',
            'returned_qty' => 'integer',
        ];
    }

    public function deployment(): BelongsTo
    {
        return $this->belongsTo(ItemDeployment::class, 'deployment_id');
    }

    public function item(): BelongsTo
    {
        return $this->belongsTo(ItemMasterlist::class, 'item_id');
    }

    public function assetUnit(): BelongsTo
    {
        return $this->belongsTo(AssetUnits::class, 'asset_unit_id');
    }
}