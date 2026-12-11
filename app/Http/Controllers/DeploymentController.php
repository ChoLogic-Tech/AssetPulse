<?php

namespace App\Http\Controllers;

use App\Models\AssetUnits;
use App\Models\ItemDeployment;
use App\Models\Location;
use App\Models\MainInventory;
use App\Models\Property;
use App\Models\Property_inventory;
use Carbon\Carbon;
use Illuminate\Contracts\Auth\Authenticatable;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;
use Inertia\Inertia;

class DeploymentController extends Controller
{
    private const FULL_ACCESS_ROLES = [
        'super admin',
        'administrator',
    ];

    private const WAREHOUSE_AND_OWN_PROPERTY_ROLES = [
        'system administrator',
    ];

    // Format serialized asset unit status with location context for display.
    private function formatAssetUnitState(AssetUnits $unit): string
    {
        $status = (string) ($unit->status ?? '');
        $hasLocation = ! empty($unit->location_id);

        if (strcasecmp($status, 'In Property') === 0) {
            return $hasLocation ? 'In Property (Assigned)' : 'In Property (Available)';
        }

        if (strcasecmp($status, 'Available') === 0 && ! empty($unit->property_id) && ! $hasLocation) {
            return 'In Property (Available)';
        }

        return $status !== '' ? $status : 'Available';
    }

    // Resolve the software license table name (software_licenses or license_keys).
    private function resolveSoftwareLicenseTable(): ?string
    {
        if (Schema::hasTable('software_licenses')) {
            return 'software_licenses';
        }
        if (Schema::hasTable('license_keys')) {
            return 'license_keys';
        }
        return null;
    }

    // Check if an item_masterlist entry is configured as a software license / license-key item.
    private function isLicensedMasterItem(int $itemId): bool
    {
        if ($itemId <= 0 || ! Schema::hasTable('item_masterlist')) {
            return false;
        }

        $selectCols = ['id'];
        foreach (['is_license', 'is_licensed', 'has_license_key', 'track_license_key', 'tracking_type'] as $col) {
            if (Schema::hasColumn('item_masterlist', $col)) {
                $selectCols[] = $col;
            }
        }

        $item = DB::table('item_masterlist')
            ->where('id', $itemId)
            ->first($selectCols);

        if (! $item) {
            return false;
        }

        foreach (['is_license', 'is_licensed', 'has_license_key', 'track_license_key'] as $flagCol) {
            if (isset($item->{$flagCol}) && ! empty($item->{$flagCol})) {
                return true;
            }
        }

        if (isset($item->tracking_type)) {
            $tracking = strtolower(trim((string) $item->tracking_type));
            if (in_array($tracking, ['license', 'license_key', 'software_license'], true)) {
                return true;
            }
        }

        $licenseTable = $this->resolveSoftwareLicenseTable();
        if ($licenseTable !== null && Schema::hasColumn($licenseTable, 'item_id')) {
            return DB::table($licenseTable)
                ->where('item_id', $itemId)
                ->exists();
        }

        return false;
    }

    private function resolveUsedSeatsColumn(string $table): ?string
    {
        return collect(['seats_used', 'used_seats', 'assigned_seats', 'active_seats'])
            ->first(fn ($col) => Schema::hasColumn($table, $col));
    }

    private function resolveTotalSeatsColumn(string $table): ?string
    {
        return collect(['seats_total', 'total_seats', 'seats', 'max_seats', 'seat_limit'])
            ->first(fn ($col) => Schema::hasColumn($table, $col));
    }

    // Check if a license record is expired by status or past renewal/expiration date while keeping Expiring Soon allowed.
    private function isLicenseRecordExpired(object $license): bool
    {
        $status = strtolower(trim((string) ($license->status ?? '')));
        if ($status === 'expired') {
            return true;
        }

        $dateVal = $license->renewal_date ?? $license->expiration_date ?? null;
        if (! empty($dateVal)) {
            try {
                if (Carbon::parse((string) $dateVal)->startOfDay()->lt(now()->startOfDay())) {
                    return true;
                }
            } catch (\Throwable) {
                // Ignore unparseable date strings and rely on status.
            }
        }

        return false;
    }

    // Check if all seats on a license record are occupied (e.g. 2/2 seats), even when status is Active.
    private function isLicenseSeatCapacityFull(object $license): bool
    {
        $table = $this->resolveSoftwareLicenseTable();
        if ($table === null) {
            return false;
        }

        $usedCol = $this->resolveUsedSeatsColumn($table);
        $totalCol = $this->resolveTotalSeatsColumn($table);

        $usedVal = $usedCol !== null && isset($license->{$usedCol})
            ? $license->{$usedCol}
            : ($license->used_seats ?? null);
        $totalVal = $totalCol !== null && isset($license->{$totalCol})
            ? $license->{$totalCol}
            : ($license->total_seats ?? null);

        if ($totalVal === null || (int) $totalVal <= 0) {
            return false;
        }

        $used = $usedVal !== null ? (int) $usedVal : 0;
        $total = (int) $totalVal;

        return $used >= $total;
    }

    // Build a lookup map [license_id => ['license_key' => ..., 'status' => ..., 'item_id' => ...]] from the license table.
    private function buildLicenseLookupById(): array
    {
        $table = $this->resolveSoftwareLicenseTable();
        if ($table === null) {
            return [];
        }

        $keyCol = Schema::hasColumn($table, 'license_key')
            ? 'license_key'
            : (Schema::hasColumn($table, 'key') ? 'key' : null);
        $hasStatusCol = Schema::hasColumn($table, 'status');
        $hasItemCol = Schema::hasColumn($table, 'item_id');

        $selectCols = ['id'];
        if ($hasItemCol) {
            $selectCols[] = 'item_id';
        }
        if ($keyCol !== null) {
            $selectCols[] = DB::raw("{$keyCol} as license_key");
        }
        if ($hasStatusCol) {
            $selectCols[] = 'status';
        }

        $lookup = [];
        foreach (DB::table($table)->select($selectCols)->get() as $lic) {
            $lookup[(int) $lic->id] = [
                'id' => (int) $lic->id,
                'item_id' => $hasItemCol && $lic->item_id !== null ? (int) $lic->item_id : null,
                'license_key' => $keyCol !== null
                    ? (string) ($lic->license_key ?? '')
                    : "License #{$lic->id}",
                'status' => $hasStatusCol ? ($lic->status ?? 'Active') : 'Active',
            ];
        }

        return $lookup;
    }

    // Validate license is not expired or seat-full, increment seats_used, and sync inventory qty on deployment.
    private function applyLicenseSeatDeployment(
        int $licenseKeyId,
        int $itemId,
        ?int $propertyId,
        int $qty,
        string $errorKey
    ): void {
        $table = $this->resolveSoftwareLicenseTable();
        if ($table === null) {
            return;
        }

        $usedCol = $this->resolveUsedSeatsColumn($table);
        $totalCol = $this->resolveTotalSeatsColumn($table);
        if ($usedCol === null) {
            return;
        }

        $license = DB::table($table)
            ->where('id', $licenseKeyId)
            ->lockForUpdate()
            ->first();

        if (! $license) {
            throw ValidationException::withMessages([
                $errorKey => 'Selected software license was not found.',
            ]);
        }

        // Block deploying expired or inactive licenses; Expiring Soon remains allowed.
        $statusLower = strtolower(trim((string) ($license->status ?? 'Active')));
        if (
            $this->isLicenseRecordExpired($license)
            || in_array($statusLower, ['revoked', 'cancelled', 'canceled', 'suspended', 'disposed', 'lost'], true)
        ) {
            throw ValidationException::withMessages([
                $errorKey => 'Expired or inactive software licenses cannot be deployed.',
            ]);
        }

        if ($this->isLicenseSeatCapacityFull($license)) {
            throw ValidationException::withMessages([
                $errorKey => 'All seats for this software license are already occupied.',
            ]);
        }

        $currentUsed = (int) ($license->{$usedCol} ?? 0);
        $nextUsed = $currentUsed + $qty;

        if ($totalCol !== null && $license->{$totalCol} !== null && (int) $license->{$totalCol} > 0) {
            $maxSeats = (int) $license->{$totalCol};
            if ($nextUsed > $maxSeats) {
                $available = max(0, $maxSeats - $currentUsed);
                throw ValidationException::withMessages([
                    $errorKey => "Cannot deploy {$qty} seats; only {$available} of {$maxSeats} seats available.",
                ]);
            }
        }

        DB::table($table)
            ->where('id', $licenseKeyId)
            ->update([
                $usedCol => $nextUsed,
            ]);

        // Keep inventory qty aligned with the deployed seat count when stock records exist.
        if ($propertyId === null) {
            $mainStock = MainInventory::where('item_id', $itemId)
                ->lockForUpdate()
                ->first();

            if ($mainStock && (int) ($mainStock->qty ?? 0) >= $qty) {
                $mainStock->update([
                    'qty' => (int) $mainStock->qty - $qty,
                    'stockout' => (int) ($mainStock->stockout ?? 0) + $qty,
                    'last_updated' => now(),
                ]);
            }
        } else {
            $propStock = Property_inventory::where('property_id', $propertyId)
                ->where('item_id', $itemId)
                ->lockForUpdate()
                ->first();

            if ($propStock && (int) ($propStock->qty ?? 0) >= $qty) {
                $propStock->update([
                    'qty' => (int) $propStock->qty - $qty,
                    'last_updated' => now(),
                ]);
            }
        }
    }

    // Restore seats_used when a license-key deployment line is cancelled, returned, or deleted.
    private function restoreLicenseSeatUsage(?int $licenseKeyId, int $seatQty): void
    {
        if ($licenseKeyId === null || $seatQty <= 0) {
            return;
        }

        $table = $this->resolveSoftwareLicenseTable();
        if ($table === null) {
            return;
        }

        $usedCol = $this->resolveUsedSeatsColumn($table);
        if ($usedCol === null) {
            return;
        }

        $license = DB::table($table)
            ->where('id', $licenseKeyId)
            ->lockForUpdate()
            ->first();

        if (! $license) {
            return;
        }

        $currentUsed = (int) ($license->{$usedCol} ?? 0);
        DB::table($table)
            ->where('id', $licenseKeyId)
            ->update([
                $usedCol => max(0, $currentUsed - $seatQty),
            ]);
    }

    // Load deployment/borrowing records, inventory balances, unit lists, and license keys for the page.
    public function index(Request $request)
    {
        $user = $request->user() ?? Auth::user();

        $records = ItemDeployment::with([
            'items.item',
            'items.assetUnit',
            'property',
            'location',
            'deployedBy',
        ])
            ->orderByDesc('created_at')
            ->get();

        // Attach the latest audit log actor onto every record's processed_by_name.
        BorrowController::attachLatestAuditActors($records);

        $recordIds = $records
            ->pluck('id')
            ->map(fn ($id) => (int) $id)
            ->filter(fn ($id) => $id > 0)
            ->unique()
            ->values()
            ->all();

        $latestActors = BorrowController::getLatestAuditActors($recordIds);
        $actionActorsByRecord = $this->resolveActionActorsByRecord($recordIds);
        $licenseLookupById = $this->buildLicenseLookupById();

        // Track active deployed units (by ID and serial) and items so borrowing lines detect active deployments per unit.
        $activeDeployedByUnit = [];
        $activeDeployedBySerial = [];
        $activeDeployedByItem = [];

        foreach ($records as $depRec) {
            if (
                strcasecmp((string) ($depRec->record_type ?? ''), 'Deployment') === 0
                && strcasecmp((string) ($depRec->status ?? ''), 'Deployed') === 0
            ) {
                foreach ($depRec->items ?? [] as $depLine) {
                    $unreturned = max(0, (int) ($depLine->quantity ?? 0) - (int) ($depLine->returned_qty ?? 0));
                    if ($unreturned <= 0) {
                        continue;
                    }

                    $refNo = (string) ($depRec->reference_no ?? 'active deployment');

                    if (! empty($depLine->asset_unit_id)) {
                        $activeDeployedByUnit[(int) $depLine->asset_unit_id] = $refNo;
                    }

                    $serialKey = strtoupper(trim((string) ($depLine->assetUnit?->serial_number ?? '')));
                    if ($serialKey !== '') {
                        $activeDeployedBySerial[$serialKey] = $refNo;
                    }

                    if (empty($depLine->asset_unit_id) && $serialKey === '' && ! empty($depLine->item_id)) {
                        $activeDeployedByItem[(int) $depLine->item_id] = $refNo;
                    }
                }
            }
        }

        $records = $records->map(function ($rec) use ($latestActors, $actionActorsByRecord, $licenseLookupById, $activeDeployedByUnit, $activeDeployedBySerial, $activeDeployedByItem) {
            $recId = (int) $rec->id;
            $actors = $actionActorsByRecord[$recId] ?? [];

            $fallbackCreator = trim(implode(' ', array_filter([
                $rec->deployedBy?->fname ?? null,
                $rec->deployedBy?->lname ?? null,
            ]))) ?: ($rec->deployedBy?->email ?? 'System');

            $rec->processed_by_name = $latestActors[$recId]
                ?? ($rec->processed_by_name ?: $fallbackCreator);
            $rec->returned_by_name = $actors['return'] ?? null;
            $rec->cancelled_by_name = $actors['cancel'] ?? null;
            $rec->approved_by_name = $actors['approve'] ?? null;
            $rec->deployed_by_name = $actors['approve'] ?? $rec->processed_by_name;

            $rec->lending_property_id = $rec->property_id !== null ? (int) $rec->property_id : null;
            $extractedRequestorId = $this->extractRequestorPropertyId((string) ($rec->remarks ?? ''));
            $creatorPropertyId = $rec->deployedBy?->property_id !== null
                ? (int) $rec->deployedBy->property_id
                : null;
            $locationPropertyId = $rec->location?->property_id !== null
                ? (int) $rec->location->property_id
                : null;

            if (strcasecmp((string) ($rec->record_type ?? ''), 'Borrowing') === 0) {
                $rec->requestor_property_id = $extractedRequestorId
                    ?? ($locationPropertyId !== null && $locationPropertyId !== $rec->lending_property_id
                        ? $locationPropertyId
                        : ($creatorPropertyId !== null && $creatorPropertyId !== $rec->lending_property_id
                            ? $creatorPropertyId
                            : null));
            } else {
                $rec->requestor_property_id = $extractedRequestorId;
            }

            if ($rec->record_type !== 'Borrowing') {
                $rec->assigned_to = null;
            }

            // Convert each item line into an array so license_key and is_license_key serialize reliably to Inertia.
            $serializedLines = collect($rec->items ?? [])->map(function ($itemLine) use ($licenseLookupById) {
                $lineArr = is_array($itemLine) ? $itemLine : $itemLine->toArray();
                $lineLicId = ! empty($lineArr['license_key_id']) ? (int) $lineArr['license_key_id'] : null;
                $licInfo = ($lineLicId !== null && isset($licenseLookupById[$lineLicId]))
                    ? $licenseLookupById[$lineLicId]
                    : null;

                $resolvedKey = $licInfo['license_key'] ?? ($lineArr['license_key'] ?? null);
                $lineArr['license_key_id'] = $lineLicId;
                $lineArr['license_key'] = $resolvedKey;
                $lineArr['is_license_key'] = $licInfo !== null || $lineLicId !== null || ! empty($resolvedKey) || ! empty($lineArr['is_license_key']);

                return $lineArr;
            })->values()->all();

            $rec->setRelation('items', collect($serializedLines));

            // Expose live asset unit status and line status so the modal knows if a unit is already in use.
            $firstLine = $rec->items?->first();
            $rec->line_item_id = data_get($firstLine, 'id') !== null ? (int) data_get($firstLine, 'id') : null;
            $rec->line_status = data_get($firstLine, 'status', $rec->status);
            $rec->unit_status = data_get($firstLine, 'asset_unit.status') ?? data_get($firstLine, 'assetUnit.status');
            $rec->asset_status = $rec->unit_status;

            $blockingDeploymentRef = null;
            $unitCurrentlyDeployed = false;

            // Evaluate active deployment per borrow line so deploying one serial does not block sibling serials.
            if (strcasecmp((string) ($rec->record_type ?? ''), 'Borrowing') === 0) {
                $updatedBorrowLines = collect($rec->items ?? [])->map(function ($borrowLine) use (
                    $activeDeployedByUnit,
                    $activeDeployedBySerial,
                    $activeDeployedByItem,
                    $firstLine,
                    &$blockingDeploymentRef,
                    &$unitCurrentlyDeployed
                ) {
                    $lineArr = is_array($borrowLine) ? $borrowLine : (array) $borrowLine;
                    $unitObj = $lineArr['asset_unit'] ?? $lineArr['assetUnit'] ?? null;
                    $unitId = ! empty($lineArr['asset_unit_id']) ? (int) $lineArr['asset_unit_id'] : null;
                    $serialKey = strtoupper(trim((string) (data_get($unitObj, 'serial_number') ?? '')));
                    $lineItemId = ! empty($lineArr['item_id']) ? (int) $lineArr['item_id'] : null;
                    $liveUnitStatus = strtolower(trim((string) (data_get($unitObj, 'status') ?? '')));
                    $liveUnitHasLocation = ! empty(data_get($unitObj, 'location_id'));

                    $lineRef = null;
                    $lineDeployed = false;

                    if (
                        str_starts_with($liveUnitStatus, 'deployed')
                        || str_contains($liveUnitStatus, 'in use')
                        || (str_contains($liveUnitStatus, 'borrowed') && $liveUnitHasLocation)
                    ) {
                        $lineDeployed = true;
                    }

                    if ($unitId !== null && isset($activeDeployedByUnit[$unitId])) {
                        $lineRef = $activeDeployedByUnit[$unitId];
                        $lineDeployed = true;
                    } elseif ($serialKey !== '' && isset($activeDeployedBySerial[$serialKey])) {
                        $lineRef = $activeDeployedBySerial[$serialKey];
                        $lineDeployed = true;
                    } elseif ($unitId === null && $serialKey === '' && $lineItemId !== null && isset($activeDeployedByItem[$lineItemId])) {
                        $lineRef = $activeDeployedByItem[$lineItemId];
                        $lineDeployed = true;
                    }

                    $lineArr['line_has_active_deployment'] = $lineRef !== null || $lineDeployed;
                    $lineArr['line_is_currently_deployed'] = $lineRef !== null || $lineDeployed;
                    $lineArr['line_active_deployment_ref'] = $lineRef;
                    $lineArr['line_unit_status'] = data_get($unitObj, 'status');

                    if ($firstLine && (int) ($lineArr['id'] ?? 0) === (int) data_get($firstLine, 'id', 0)) {
                        $blockingDeploymentRef = $lineRef;
                        $unitCurrentlyDeployed = $lineDeployed;
                    }

                    return $lineArr;
                })->values()->all();

                $rec->setRelation('items', collect($updatedBorrowLines));
            }

            $rec->has_active_deployment = $blockingDeploymentRef !== null || $unitCurrentlyDeployed;
            $rec->is_currently_deployed = $blockingDeploymentRef !== null || $unitCurrentlyDeployed;
            $rec->active_deployment_ref = $blockingDeploymentRef;

            return $rec;
        });

        $allSerializedUnits = AssetUnits::whereNotIn('status', [
            'Disposed',
            'Lost',
        ])
            ->orderBy('serial_number')
            ->get()
            ->map(function (AssetUnits $unit) {
                $unit->display_state = $this->formatAssetUnitState($unit);
                return $unit;
            });

        $deployableOrBorrowableUnits = $allSerializedUnits->filter(function (AssetUnits $unit) {
            $statusLower = strtolower(trim((string) ($unit->status ?? '')));
            $isAlreadyDeployedBorrow = str_contains($statusLower, 'borrowed') && str_contains($statusLower, 'in use');
            $isBorrowed = str_starts_with($statusLower, 'borrowed') || str_contains($statusLower, 'borrowed');

            if ($isBorrowed) {
                return ! $isAlreadyDeployedBorrow && empty($unit->location_id);
            }

            if (! empty($unit->location_id)) {
                return false;
            }

            if (
                in_array($statusLower, [
                    'deployed',
                    'defective',
                    'damage',
                    'damaged',
                ], true)
                || str_starts_with($statusLower, 'defect')
                || str_starts_with($statusLower, 'damag')
            ) {
                return false;
            }

            return true;
        })->values();

        $serializedUnitsByItem = $deployableOrBorrowableUnits
            ->groupBy('item_id')
            ->map(fn ($group) => $group->values());

        $serializedItemIds = $allSerializedUnits
            ->pluck('item_id')
            ->map(fn ($id) => (int) $id)
            ->unique()
            ->values();

        // Load selectable license keys (excluding expired/inactive/full-seat) while keeping Expiring Soon available.
        $licenseKeysByItem = collect();
        $licenseTable = $this->resolveSoftwareLicenseTable();

        if ($licenseTable !== null) {
            $keyCol = Schema::hasColumn($licenseTable, 'license_key')
                ? 'license_key'
                : (Schema::hasColumn($licenseTable, 'key') ? 'key' : null);
            $hasStatusCol = Schema::hasColumn($licenseTable, 'status');
            $hasPropCol = Schema::hasColumn($licenseTable, 'property_id');
            $hasLocCol = Schema::hasColumn($licenseTable, 'location_id');
            $hasItemCol = Schema::hasColumn($licenseTable, 'item_id');
            $hasRenewalCol = Schema::hasColumn($licenseTable, 'renewal_date');
            $hasExpiryCol = Schema::hasColumn($licenseTable, 'expiration_date');

            $usedSeatsCol = $this->resolveUsedSeatsColumn($licenseTable);
            $totalSeatsCol = $this->resolveTotalSeatsColumn($licenseTable);

            if ($hasItemCol) {
                $selectCols = ['id', 'item_id'];
                if ($keyCol !== null) {
                    $selectCols[] = DB::raw("{$keyCol} as license_key");
                }
                if ($hasStatusCol) {
                    $selectCols[] = 'status';
                }
                if ($hasPropCol) {
                    $selectCols[] = 'property_id';
                }
                if ($hasLocCol) {
                    $selectCols[] = 'location_id';
                }
                if ($hasRenewalCol) {
                    $selectCols[] = 'renewal_date';
                }
                if ($hasExpiryCol) {
                    $selectCols[] = 'expiration_date';
                }
                if ($usedSeatsCol !== null) {
                    $selectCols[] = DB::raw("{$usedSeatsCol} as used_seats");
                }
                if ($totalSeatsCol !== null) {
                    $selectCols[] = DB::raw("{$totalSeatsCol} as total_seats");
                }

                $licenseQuery = DB::table($licenseTable)->select($selectCols);
                if ($hasStatusCol) {
                    $licenseQuery->whereNotIn('status', [
                        'Disposed',
                        'Lost',
                        'Revoked',
                        'Expired',
                        'Cancelled',
                        'Canceled',
                        'Suspended',
                    ]);
                }

                $licenseKeysByItem = $licenseQuery
                    ->orderBy('id')
                    ->get()
                    ->reject(fn ($lic) => $this->isLicenseRecordExpired($lic) || $this->isLicenseSeatCapacityFull($lic))
                    ->map(function ($lic) use ($keyCol, $hasStatusCol, $hasPropCol, $hasLocCol, $usedSeatsCol, $totalSeatsCol) {
                        $usedSeats = ($usedSeatsCol !== null && $lic->used_seats !== null)
                            ? (int) $lic->used_seats
                            : null;
                        $totalSeats = ($totalSeatsCol !== null && $lic->total_seats !== null)
                            ? (int) $lic->total_seats
                            : null;

                        $seatsLabel = null;
                        if ($usedSeats !== null && $totalSeats !== null) {
                            $seatsLabel = "{$usedSeats}/{$totalSeats} seats";
                        } elseif ($totalSeats !== null) {
                            $seatsLabel = "0/{$totalSeats} seats";
                        }

                        return [
                            'id' => (int) $lic->id,
                            'item_id' => (int) $lic->item_id,
                            'license_key' => $keyCol !== null
                                ? (string) ($lic->license_key ?? '')
                                : "License #{$lic->id}",
                            'status' => $hasStatusCol ? ($lic->status ?? 'Active') : 'Active',
                            'property_id' => ($hasPropCol && $lic->property_id !== null)
                                ? (int) $lic->property_id
                                : null,
                            'location_id' => ($hasLocCol && $lic->location_id !== null)
                                ? (int) $lic->location_id
                                : null,
                            'used_seats' => $usedSeats,
                            'total_seats' => $totalSeats,
                            'seats_label' => $seatsLabel,
                        ];
                    })
                    ->groupBy('item_id')
                    ->map(fn ($group) => $group->values());
            }
        }

        // Detect license-key items from item_masterlist or loaded license keys.
        $hasIsLicenseCol = Schema::hasColumn('item_masterlist', 'is_license');
        $hasIsLicensedCol = Schema::hasColumn('item_masterlist', 'is_licensed');
        $hasTrackLicenseCol = Schema::hasColumn('item_masterlist', 'track_license_key');
        $hasTrackingTypeCol = Schema::hasColumn('item_masterlist', 'tracking_type');
        $licenseItemIds = $licenseKeysByItem->keys()->map(fn ($id) => (int) $id)->flip();

        $itemSelectCols = [
            'im.id',
            'im.item_name',
            'im.sku_id',
            'im.uom_id',
            DB::raw("COALESCE(s.sku_code, 'NO-SKU') as sku"),
            DB::raw("COALESCE(u.name, 'Unit') as uom_name"),
        ];
        if ($hasIsLicenseCol) {
            $itemSelectCols[] = 'im.is_license';
        }
        if ($hasIsLicensedCol) {
            $itemSelectCols[] = 'im.is_licensed';
        }
        if ($hasTrackLicenseCol) {
            $itemSelectCols[] = 'im.track_license_key';
        }
        if ($hasTrackingTypeCol) {
            $itemSelectCols[] = 'im.tracking_type';
        }

        $items = DB::table('item_masterlist as im')
            ->leftJoin('sku as s', 'im.sku_id', '=', 's.id')
            ->leftJoin('uom as u', 'im.uom_id', '=', 'u.id')
            ->orderBy('im.item_name')
            ->get($itemSelectCols)
            ->map(function ($item) use (
                $serializedItemIds,
                $licenseItemIds,
                $hasIsLicenseCol,
                $hasIsLicensedCol,
                $hasTrackLicenseCol,
                $hasTrackingTypeCol
            ) {
                $itemId = (int) $item->id;
                $isSerialized = $serializedItemIds->contains($itemId);
                $isLicense = ! $isSerialized && (
                    $licenseItemIds->has($itemId)
                    || ($hasIsLicenseCol && ! empty($item->is_license))
                    || ($hasIsLicensedCol && ! empty($item->is_licensed))
                    || ($hasTrackLicenseCol && ! empty($item->track_license_key))
                    || ($hasTrackingTypeCol && in_array(
                        strtolower(trim((string) ($item->tracking_type ?? ''))),
                        ['license', 'license_key', 'software_license'],
                        true
                    ))
                );

                return [
                    'id' => $itemId,
                    'item_name' => $item->item_name,
                    'sku_id' => $item->sku_id,
                    'uom_id' => $item->uom_id,
                    'sku' => $item->sku,
                    'uom_name' => $item->uom_name,
                    'is_serialized' => $isSerialized,
                    'is_license' => $isLicense,
                ];
            });

        $propertyInventory = DB::table('property_inventory as pi')
            ->leftJoin('item_masterlist as im', 'pi.item_id', '=', 'im.id')
            ->leftJoin('uom as u', 'im.uom_id', '=', 'u.id')
            ->select([
                'pi.id',
                'pi.property_id',
                'pi.item_id',
                'pi.qty',
                'im.item_name',
                'im.sku_id',
                'im.uom_id',
                DB::raw("COALESCE(u.name, 'Unit') as uom_name"),
            ])
            ->get()
            ->map(function ($row) use ($serializedItemIds) {
                return [
                    'id' => (int) $row->id,
                    'property_id' => $row->property_id !== null ? (int) $row->property_id : null,
                    'item_id' => (int) $row->item_id,
                    'item_name' => $row->item_name ?? "Item #{$row->item_id}",
                    'uom_name' => $row->uom_name,
                    'qty' => (int) ($row->qty ?? 0),
                    'status' => 'In Property (Available)',
                    'is_serialized' => $serializedItemIds->contains((int) $row->item_id),
                ];
            });

        $borrowedItems = [];
        foreach ($records as $rec) {
            if (strcasecmp((string) ($rec->record_type ?? ''), 'Borrowing') !== 0) {
                continue;
            }
            if (! in_array((string) ($rec->status ?? ''), ['Approved', 'Borrowed', 'Partially Returned'], true)) {
                continue;
            }

            $requestorPropId = $this->extractRequestorPropertyId((string) ($rec->remarks ?? ''));
            foreach ($rec->items ?? [] as $line) {
                $remaining = max(0, (int) data_get($line, 'quantity', 0) - (int) data_get($line, 'returned_qty', 0));
                if ($remaining <= 0) {
                    continue;
                }

                $borrowedItems[] = [
                    'deployment_id' => (int) $rec->id,
                    'reference_no' => $rec->reference_no,
                    'lending_property_id' => $rec->property_id !== null ? (int) $rec->property_id : null,
                    'borrowing_property_id' => $requestorPropId,
                    'requestor_property_id' => $requestorPropId,
                    'location_id' => $rec->location_id !== null ? (int) $rec->location_id : null,
                    'item_id' => (int) data_get($line, 'item_id'),
                    'asset_unit_id' => data_get($line, 'asset_unit_id') !== null ? (int) data_get($line, 'asset_unit_id') : null,
                    'serial_number' => data_get($line, 'asset_unit.serial_number') ?? data_get($line, 'assetUnit.serial_number'),
                    'license_key_id' => data_get($line, 'license_key_id') !== null ? (int) data_get($line, 'license_key_id') : null,
                    'license_key' => data_get($line, 'license_key') ?? null,
                    'qty' => (int) data_get($line, 'quantity', 0),
                    'returned_qty' => (int) data_get($line, 'returned_qty', 0),
                    'remaining_qty' => $remaining,
                    'status' => $rec->status,
                    'has_active_deployment' => (bool) (data_get($line, 'line_has_active_deployment') ?? $rec->has_active_deployment ?? false),
                    'is_currently_deployed' => (bool) (data_get($line, 'line_is_currently_deployed') ?? $rec->is_currently_deployed ?? false),
                    'active_deployment_ref' => data_get($line, 'line_active_deployment_ref') ?? $rec->active_deployment_ref ?? null,
                ];
            }
        }

        return Inertia::render('Inventory/Transaction/ItemDeploymentsAndBorrowing', [
            'records' => $records,
            'borrowedItems' => $borrowedItems,
            'properties' => Property::orderBy('name')->get(['id', 'name']),
            'locations' => Location::orderBy('name')->get(['id', 'name', 'property_id']),
            'items' => $items,
            'propertyInventory' => $propertyInventory,
            'serializedUnitsByItem' => $serializedUnitsByItem,
            'licenseKeysByItem' => $licenseKeysByItem,
            'assetUnits' => $allSerializedUnits,
            'userPropertyId' => $user?->property_id !== null ? (int) $user->property_id : '',
            'userRoles' => $this->extractUserRoles($user),
            'canSelectAnyProperty' => $this->hasFullPropertyAccess($user),
        ]);
    }

    // Resolve the most recent audit log user per action type (return, cancel, approve/deploy) per record.
    private function resolveActionActorsByRecord(array $recordIds): array
    {
        if (empty($recordIds)) {
            return [];
        }

        $logs = DB::table('audit_logs as al')
            ->leftJoin('users as u', 'u.id', '=', 'al.user_id')
            ->where('al.table_name', 'item_deployments')
            ->whereIn('al.record_id', $recordIds)
            ->orderByDesc('al.id')
            ->select([
                'al.record_id',
                'al.action_type',
                'al.description',
                'u.fname',
                'u.lname',
                'u.email',
            ])
            ->get();

        $result = [];

        foreach ($logs as $log) {
            $recId = (int) $log->record_id;
            $fullName = trim(implode(' ', array_filter([
                $log->fname ?? null,
                $log->lname ?? null,
            ])));
            $actorName = $fullName !== '' ? $fullName : trim((string) ($log->email ?? ''));

            if ($actorName === '') {
                continue;
            }

            $haystack = strtolower(trim(
                ((string) ($log->action_type ?? '')) . ' ' . ((string) ($log->description ?? ''))
            ));

            if (! isset($result[$recId]['return']) && str_contains($haystack, 'return')) {
                $result[$recId]['return'] = $actorName;
            }

            if (! isset($result[$recId]['cancel']) && str_contains($haystack, 'cancel')) {
                $result[$recId]['cancel'] = $actorName;
            }

            if (
                ! isset($result[$recId]['approve'])
                && (
                    str_contains($haystack, 'approv')
                    || str_contains($haystack, 'deploy')
                    || str_contains($haystack, 'borrow')
                )
            ) {
                $result[$recId]['approve'] = $actorName;
            }
        }

        return $result;
    }

    // Store a new deployment or pending deployment request and update inventory/unit/license seat status when deployed immediately.
    public function store(Request $request)
    {
        $validated = $request->validate([
            'reference_no' => ['required', 'string', 'max:50', 'unique:item_deployments,reference_no'],
            'submit_mode' => ['nullable', Rule::in(['deploy_now', 'request'])],
            'property_id' => ['nullable', 'integer', 'exists:properties,id'],
            'location_id' => ['required', 'integer', 'exists:locations,id'],
            'assigned_to' => ['nullable', 'string', 'max:150'],
            'record_type' => ['required', Rule::in(['Deployment', 'Borrowing'])],
            'expected_return_date' => ['nullable', 'date'],
            'remarks' => ['nullable', 'string'],
            'items' => ['required', 'array', 'min:1'],
            'items.*.item_id' => ['required', 'integer', 'exists:item_masterlist,id'],
            'items.*.asset_unit_id' => ['nullable', 'integer', 'exists:asset_units,id'],
            'items.*.license_key_id' => ['nullable', 'integer'],
            'items.*.quantity' => ['required', 'integer', 'min:1'],
        ]);

        if ($validated['record_type'] === 'Borrowing') {
            foreach ($validated['items'] as $index => $line) {
                $lineItemId = ! empty($line['item_id']) ? (int) $line['item_id'] : 0;
                if (! empty($line['license_key_id']) || $this->isLicensedMasterItem($lineItemId)) {
                    return back()->withErrors([
                        "items.$index.item_id" => 'Licensed items cannot be borrowed.',
                    ]);
                }
            }
        }

        $user = $request->user() ?? Auth::user();
        $propertyId = isset($validated['property_id']) ? (int) $validated['property_id'] : null;

        if ($errorResponse = $this->authorizePropertyScope($user, $propertyId)) {
            return $errorResponse;
        }

        DB::transaction(function () use ($validated, $user, $propertyId) {
            $isBorrowing = $validated['record_type'] === 'Borrowing';
            $isPending = ($validated['submit_mode'] ?? 'deploy_now') === 'request';
            $headerStatus = $isPending ? 'Pending' : ($isBorrowing ? 'Borrowed' : 'Deployed');
            $assignedTo = $isBorrowing ? ($validated['assigned_to'] ?? null) : null;
            $targetLocationId = (int) $validated['location_id'];

            $deployment = ItemDeployment::create([
                'reference_no' => $validated['reference_no'],
                'property_id' => $propertyId,
                'location_id' => $targetLocationId,
                'assigned_to' => $assignedTo,
                'deployed_by' => $user?->id,
                'record_type' => $validated['record_type'],
                'status' => $headerStatus,
                'expected_return_date' => $isBorrowing ? ($validated['expected_return_date'] ?? null) : null,
                'remarks' => $validated['remarks'] ?? null,
            ]);

            foreach ($validated['items'] as $index => $line) {
                $qty = (int) $line['quantity'];
                $itemId = (int) $line['item_id'];
                $assetUnitId = ! empty($line['asset_unit_id']) ? (int) $line['asset_unit_id'] : null;
                $licenseKeyId = ! empty($line['license_key_id']) ? (int) $line['license_key_id'] : null;

                if ($isBorrowing && ($licenseKeyId !== null || $this->isLicensedMasterItem($itemId))) {
                    throw ValidationException::withMessages([
                        "items.$index.item_id" => 'Licensed items cannot be borrowed.',
                    ]);
                }

                $assetUnit = null;
                $isBorrowedUnit = false;

                if ($assetUnitId !== null) {
                    $assetUnit = AssetUnits::where('id', $assetUnitId)
                        ->lockForUpdate()
                        ->first();

                    if (! $assetUnit) {
                        throw ValidationException::withMessages([
                            "items.$index.asset_unit_id" => 'Selected asset unit was not found.',
                        ]);
                    }

                    $unitStatusLower = strtolower(trim((string) ($assetUnit->status ?? '')));
                    $isBorrowedUnit = ! $isBorrowing && str_starts_with($unitStatusLower, 'borrowed');

                    if ($isBorrowedUnit) {
                        $unitPropId = $assetUnit->property_id !== null ? (int) $assetUnit->property_id : null;
                        if ($propertyId !== null && $unitPropId !== null && $unitPropId !== $propertyId) {
                            throw ValidationException::withMessages([
                                "items.$index.asset_unit_id" => 'Selected borrowed unit is not assigned to this property.',
                            ]);
                        }
                    } elseif (! in_array($assetUnit->status, [
                        'Available',
                        'In Property',
                        'In Property (Available)',
                    ], true)) {
                        throw ValidationException::withMessages([
                            "items.$index.asset_unit_id" => 'Selected asset unit is not available.',
                        ]);
                    }
                }

                if ($licenseKeyId !== null && ! $isPending) {
                    $this->applyLicenseSeatDeployment(
                        licenseKeyId: $licenseKeyId,
                        itemId: $itemId,
                        propertyId: $propertyId,
                        qty: $qty,
                        errorKey: "items.$index.quantity"
                    );
                } elseif (! $isPending && ! $isBorrowedUnit) {
                    if ($propertyId === null) {
                        $mainStock = MainInventory::where('item_id', $itemId)
                            ->lockForUpdate()
                            ->first();

                        if (! $mainStock || (int) $mainStock->qty < $qty) {
                            throw ValidationException::withMessages([
                                "items.$index.quantity" => 'Insufficient warehouse stock for the selected item.',
                            ]);
                        }

                        $mainStock->update([
                            'qty' => (int) $mainStock->qty - $qty,
                            'stockout' => (int) ($mainStock->stockout ?? 0) + $qty,
                            'last_updated' => now(),
                        ]);
                    } else {
                        $propStock = Property_inventory::where('property_id', $propertyId)
                            ->where('item_id', $itemId)
                            ->lockForUpdate()
                            ->first();

                        if (! $propStock || (int) $propStock->qty < $qty) {
                            throw ValidationException::withMessages([
                                "items.$index.quantity" => 'Insufficient property stock for the selected item.',
                            ]);
                        }

                        $propStock->update([
                            'qty' => (int) $propStock->qty - $qty,
                            'last_updated' => now(),
                        ]);
                    }
                }

                if ($assetUnit !== null && ! $isPending) {
                    if ($isBorrowedUnit) {
                        $assetUnit->update([
                            'property_id' => $propertyId ?? $assetUnit->property_id,
                            'location_id' => $targetLocationId,
                            'status' => 'Borrowed (In Use)',
                        ]);
                    } else {
                        $assetUnit->update([
                            'property_id' => $propertyId,
                            'location_id' => $targetLocationId,
                            'status' => $isBorrowing ? 'Borrowed' : 'Deployed',
                        ]);
                    }
                }

                // Persist license_key_id when the column exists on item_deployment_items.
                $lineAttributes = [
                    'item_id' => $itemId,
                    'asset_unit_id' => $assetUnitId,
                    'quantity' => $qty,
                    'returned_qty' => 0,
                ];
                if ($licenseKeyId !== null && Schema::hasColumn('item_deployment_items', 'license_key_id')) {
                    $lineAttributes['license_key_id'] = $licenseKeyId;
                }

                $deployment->items()->create($lineAttributes);
            }

            $propertyName = $this->resolvePropertyName($propertyId);
            $locationName = $this->resolveLocationName((int) $deployment->location_id);
            $itemsSummary = $this->formatLineItemsSummary($validated['items']);

            $actionType = $isPending
                ? ($isBorrowing ? 'Borrowing Requested' : 'Deployment Requested')
                : ($isBorrowing ? 'Item Borrowed' : 'Item Deployed');

            $description = $isBorrowing
                ? sprintf(
                    'Created borrowing %s at %s (%s) for %s: %s',
                    $deployment->reference_no,
                    $propertyName,
                    $locationName,
                    $deployment->assigned_to ?: 'an unassigned borrower',
                    $itemsSummary
                )
                : sprintf(
                    'Created deployment %s from %s to %s: %s',
                    $deployment->reference_no,
                    $propertyName,
                    $locationName,
                    $itemsSummary
                );

            $this->writeAuditLog(
                actionType: $actionType,
                recordId: (int) $deployment->id,
                description: $description,
                userId: $user?->id
            );
        });

        return redirect()->back()->with('success', 'Record created successfully.');
    }

    // Update deployment status (including Pending -> Deployed), deduct/restore stock, and sync asset unit status.
    public function update(Request $request, ItemDeployment $deployment)
    {
        $validated = $request->validate([
            'property_id' => ['nullable', 'integer', 'exists:properties,id'],
            'location_id' => ['nullable', 'integer', 'exists:locations,id'],
            'assigned_to' => ['nullable', 'string', 'max:150'],
            'status' => ['required', Rule::in(['Pending', 'Approved', 'Deployed', 'Borrowed', 'Partially Returned', 'Returned', 'Cancelled'])],
            'expected_return_date' => ['nullable', 'date'],
            'returned_at' => ['nullable', 'date'],
            'remarks' => ['nullable', 'string'],
        ]);

        $user = $request->user() ?? Auth::user();
        $nextPropertyId = array_key_exists('property_id', $validated)
            ? ($validated['property_id'] !== null ? (int) $validated['property_id'] : null)
            : ($deployment->property_id !== null ? (int) $deployment->property_id : null);

        $nextLocationId = array_key_exists('location_id', $validated) && $validated['location_id'] !== null
            ? (int) $validated['location_id']
            : (int) $deployment->location_id;

        $requestorPropertyId = $this->extractRequestorPropertyId((string) ($deployment->remarks ?? ''));
        $isPendingCancelByRequestor = (string) $deployment->status === 'Pending'
            && (string) $validated['status'] === 'Cancelled'
            && $requestorPropertyId !== null
            && $user?->property_id !== null
            && (int) $user->property_id === $requestorPropertyId;

        if (! $isPendingCancelByRequestor) {
            if ($errorResponse = $this->authorizePropertyScope($user, $nextPropertyId)) {
                return $errorResponse;
            }
        }

        // Once a borrowing record is approved/borrowed, cancellation is no longer allowed.
        if (
            strcasecmp((string) ($deployment->record_type ?? ''), 'Borrowing') === 0
            && (string) $validated['status'] === 'Cancelled'
            && (string) $deployment->status !== 'Pending'
        ) {
            return back()->withErrors([
                'status' => 'Approved borrowing records can no longer be cancelled.',
            ]);
        }

        DB::transaction(function () use ($deployment, $validated, $nextPropertyId, $nextLocationId, $user) {
            $deployment->refresh();
            $deployment->load('items');
            $oldStatus = (string) $deployment->status;
            $isBorrowing = strcasecmp((string) ($deployment->record_type ?? ''), 'Borrowing') === 0;
            $hasLicenseCol = Schema::hasColumn('item_deployment_items', 'license_key_id');

            // Disable timestamps and omit updated_at because item_deployments has no updated_at column.
            $targetStatus = (string) $validated['status'];
            $deployment->timestamps = false;
            $deployment->property_id = $nextPropertyId;
            $deployment->location_id = $nextLocationId;
            $deployment->assigned_to = $isBorrowing ? ($validated['assigned_to'] ?? $deployment->assigned_to) : null;
            $deployment->status = $targetStatus;
            $deployment->expected_return_date = $isBorrowing
                ? ($validated['expected_return_date'] ?? $deployment->expected_return_date)
                : null;
            $deployment->returned_at = $validated['returned_at'] ?? $deployment->returned_at;
            $deployment->remarks = $validated['remarks'] ?? $deployment->remarks;
            $deployment->save();

            DB::table('item_deployments')
                ->where('id', (int) $deployment->id)
                ->update([
                    'property_id' => $nextPropertyId,
                    'location_id' => $nextLocationId,
                    'assigned_to' => $deployment->assigned_to,
                    'status' => $targetStatus,
                    'expected_return_date' => $deployment->expected_return_date,
                    'returned_at' => $deployment->returned_at,
                    'remarks' => $deployment->remarks,
                ]);

            $deployment->refresh();
            $deployment->load('items');
            $nextStatus = (string) $deployment->status;
            $wasStockDeducted = in_array($oldStatus, ['Approved', 'Deployed', 'Borrowed', 'Partially Returned'], true);

            // Deduct stock/license seats and sync serialized unit status when a pending deployment moves to Deployed.
            if (! $isBorrowing && $oldStatus === 'Pending' && $nextStatus === 'Deployed') {
                foreach ($deployment->items as $index => $line) {
                    $qty = (int) $line->quantity;
                    $itemId = (int) $line->item_id;
                    $assetUnitId = ! empty($line->asset_unit_id) ? (int) $line->asset_unit_id : null;
                    $lineLicenseId = ($hasLicenseCol && ! empty($line->license_key_id))
                        ? (int) $line->license_key_id
                        : null;

                    if ($lineLicenseId !== null) {
                        $this->applyLicenseSeatDeployment(
                            licenseKeyId: $lineLicenseId,
                            itemId: $itemId,
                            propertyId: $nextPropertyId,
                            qty: $qty,
                            errorKey: "items.$index.quantity"
                        );
                    } elseif ($nextPropertyId === null) {
                        $mainStock = MainInventory::where('item_id', $itemId)
                            ->lockForUpdate()
                            ->first();

                        if (! $mainStock || (int) $mainStock->qty < $qty) {
                            throw ValidationException::withMessages([
                                "items.$index.quantity" => 'Insufficient warehouse stock to deploy pending item.',
                            ]);
                        }

                        $mainStock->update([
                            'qty' => (int) $mainStock->qty - $qty,
                            'stockout' => (int) ($mainStock->stockout ?? 0) + $qty,
                            'last_updated' => now(),
                        ]);
                    } else {
                        $propStock = Property_inventory::where('property_id', $nextPropertyId)
                            ->where('item_id', $itemId)
                            ->lockForUpdate()
                            ->first();

                        if (! $propStock || (int) $propStock->qty < $qty) {
                            throw ValidationException::withMessages([
                                "items.$index.quantity" => 'Insufficient property stock to deploy pending item.',
                            ]);
                        }

                        $propStock->update([
                            'qty' => (int) $propStock->qty - $qty,
                            'last_updated' => now(),
                        ]);
                    }

                    // Non-serialized items deduct stock only; serialized items also transition to Deployed.
                    if ($assetUnitId !== null) {
                        $unit = AssetUnits::where('id', $assetUnitId)
                            ->lockForUpdate()
                            ->first();

                        if ($unit) {
                            $unit->update([
                                'property_id' => $nextPropertyId,
                                'location_id' => $nextLocationId,
                                'status' => 'Deployed',
                            ]);
                        }
                    }
                }
            }

            // If a previously returned borrowed item is cancelled, restore it to the lender property as Borrowed.
            if ($oldStatus === 'Returned' && $nextStatus === 'Cancelled') {
                foreach ($deployment->items as $line) {
                    $unitId = ! empty($line->asset_unit_id) ? (int) $line->asset_unit_id : null;
                    $unit = $unitId !== null
                        ? AssetUnits::where('id', $unitId)->lockForUpdate()->first()
                        : null;

                    $unitStatusLower = strtolower(trim((string) ($unit?->status ?? '')));
                    $remarksLower = strtolower((string) ($deployment->remarks ?? ''));
                    $isBorrowedItem = $isBorrowing
                        || str_starts_with($unitStatusLower, 'borrowed')
                        || str_contains($unitStatusLower, 'borrowed')
                        || str_contains($remarksLower, 'borrowed');

                    if ($isBorrowedItem) {
                        $lenderPropertyId = $this->resolveLenderPropertyId(
                            $deployment,
                            $unitId,
                            $unit?->property_id !== null ? (int) $unit->property_id : $nextPropertyId
                        );

                        if ((int) $line->returned_qty > 0) {
                            $restoredQty = (int) $line->returned_qty;
                            $line->update([
                                'returned_qty' => max(0, (int) $line->returned_qty - $restoredQty),
                            ]);

                            if ($lenderPropertyId === null) {
                                $mainStock = MainInventory::where('item_id', $line->item_id)
                                    ->lockForUpdate()
                                    ->first();

                                if ($mainStock) {
                                    $mainStock->update([
                                        'qty' => max(0, (int) ($mainStock->qty ?? 0) - $restoredQty),
                                        'last_updated' => now(),
                                    ]);
                                }
                            } else {
                                $propStock = Property_inventory::where('property_id', $lenderPropertyId)
                                    ->where('item_id', $line->item_id)
                                    ->lockForUpdate()
                                    ->first();

                                if ($propStock) {
                                    $propStock->update([
                                        'qty' => max(0, (int) ($propStock->qty ?? 0) - $restoredQty),
                                        'last_updated' => now(),
                                    ]);
                                }
                            }
                        }

                        if ($unit) {
                            $unit->update([
                                'property_id' => $lenderPropertyId,
                                'location_id' => null,
                                'status' => 'Borrowed',
                            ]);
                        }
                    }
                }
            }

            if ($nextStatus === 'Cancelled' && $wasStockDeducted) {
                foreach ($deployment->items as $line) {
                    $unreturnedQty = max(0, (int) $line->quantity - (int) $line->returned_qty);
                    $lineLicenseId = ($hasLicenseCol && ! empty($line->license_key_id))
                        ? (int) $line->license_key_id
                        : null;

                    if ($lineLicenseId !== null && $unreturnedQty > 0) {
                        $this->restoreLicenseSeatUsage($lineLicenseId, $unreturnedQty);
                    }

                    if ($unreturnedQty > 0) {
                        if ($nextPropertyId === null) {
                            $mainStock = MainInventory::where('item_id', $line->item_id)
                                ->lockForUpdate()
                                ->first();

                            if ($mainStock) {
                                $mainStock->update([
                                    'qty' => (int) ($mainStock->qty ?? 0) + $unreturnedQty,
                                    'stockout' => max(0, (int) ($mainStock->stockout ?? 0) - $unreturnedQty),
                                    'last_updated' => now(),
                                ]);
                            }
                        } else {
                            $propStock = Property_inventory::where('property_id', $nextPropertyId)
                                ->where('item_id', $line->item_id)
                                ->lockForUpdate()
                                ->first();

                            if ($propStock) {
                                $propStock->update([
                                    'qty' => (int) ($propStock->qty ?? 0) + $unreturnedQty,
                                    'last_updated' => now(),
                                ]);
                            }
                        }
                    }

                    if (! empty($line->asset_unit_id) && (int) $line->returned_qty < (int) $line->quantity) {
                        $unit = AssetUnits::where('id', $line->asset_unit_id)
                            ->lockForUpdate()
                            ->first();

                        if ($unit) {
                            $unitStatusLower = strtolower(trim((string) ($unit->status ?? '')));
                            $remarksLower = strtolower((string) ($deployment->remarks ?? ''));
                            $isBorrowedItem = $isBorrowing
                                || str_starts_with($unitStatusLower, 'borrowed')
                                || str_contains($unitStatusLower, 'borrowed')
                                || str_contains($remarksLower, 'borrowed');

                            if ($isBorrowedItem) {
                                // Keep Borrowed state and clear deployment location_id without overwriting lender property_id.
                                $unit->update([
                                    'location_id' => null,
                                    'status' => 'Borrowed',
                                ]);
                            } else {
                                $unit->update([
                                    'property_id' => $nextPropertyId,
                                    'location_id' => null,
                                    'status' => $nextPropertyId !== null ? 'In Property' : 'Available',
                                ]);
                            }
                        }
                    }
                }
            } elseif (! ($oldStatus === 'Returned' && $nextStatus === 'Cancelled')) {
                foreach ($deployment->items as $line) {
                    if (empty($line->asset_unit_id)) {
                        continue;
                    }

                    $assetUnit = AssetUnits::where('id', $line->asset_unit_id)
                        ->lockForUpdate()
                        ->first();

                    if (! $assetUnit) {
                        continue;
                    }

                    if (in_array($nextStatus, ['Approved', 'Deployed', 'Borrowed'], true)) {
                        $assetUnit->update([
                            'property_id' => $nextPropertyId,
                            'location_id' => $nextLocationId,
                            'status' => $nextStatus === 'Approved' ? 'Borrowed' : $nextStatus,
                        ]);
                    } elseif ($nextStatus === 'Returned') {
                        // Preserve Damage/Defective status recorded during a damaged-replacement return.
                        $currentUnitStatusLower = strtolower(trim((string) ($assetUnit->status ?? '')));
                        if (! in_array($currentUnitStatusLower, ['damage', 'damaged', 'defective'], true)) {
                            $assetUnit->update([
                                'property_id' => $nextPropertyId,
                                'location_id' => null,
                                'status' => ! empty($nextPropertyId) ? 'In Property' : 'Available',
                            ]);
                        }
                    }
                }
            }

            $recordLabel = strtolower($deployment->record_type ?: 'deployment');
            $propertyName = $this->resolvePropertyName($nextPropertyId);
            $locationName = $this->resolveLocationName($nextLocationId);
            $itemsSummary = $this->formatLineItemsSummary(
                $deployment->items
                    ->map(fn ($line) => [
                        'item_id' => $line->item_id,
                        'asset_unit_id' => $line->asset_unit_id,
                        'quantity' => $line->quantity,
                    ])
                    ->all()
            );

            $description = $oldStatus !== (string) $deployment->status
                ? sprintf(
                    'Changed %s %s at %s (%s) from %s to %s: %s',
                    $recordLabel,
                    $deployment->reference_no,
                    $propertyName,
                    $locationName,
                    $oldStatus,
                    $deployment->status,
                    $itemsSummary
                )
                : sprintf(
                    'Updated %s %s at %s (%s): %s',
                    $recordLabel,
                    $deployment->reference_no,
                    $propertyName,
                    $locationName,
                    $itemsSummary
                );

            $this->writeAuditLog(
                actionType: $nextStatus === 'Cancelled' ? 'Deployment Cancelled' : 'Deployment Updated',
                recordId: (int) $deployment->id,
                description: $description,
                userId: $user?->id
            );
        });

        return redirect()->back()->with('success', 'Record updated successfully.');
    }

    // Process full or partial returns (and damaged-item replacements for borrowings) and sync stock/unit status.
    public function returnItems(Request $request, ItemDeployment $deployment)
    {
        $validated = $request->validate([
            'returned_at' => ['nullable', 'date'],
            'remarks' => ['nullable', 'string'],
            'return_condition' => ['nullable', Rule::in(['normal', 'damaged_replacement'])],
            'damage_remarks' => ['nullable', 'string'],
            'replacement_serial_number' => ['nullable', 'string', 'max:100'],
            'replacement_qty' => ['nullable', 'integer', 'min:1'],
            'items' => ['required', 'array', 'min:1'],
            'items.*.id' => ['required', 'integer', 'exists:item_deployment_items,id'],
            'items.*.return_qty' => ['required', 'integer', 'min:1'],
        ]);

        $user = $request->user() ?? Auth::user();
        $deploymentPropertyId = $deployment->property_id !== null ? (int) $deployment->property_id : null;
        $isBorrowingRecord = strcasecmp((string) ($deployment->record_type ?? ''), 'Borrowing') === 0;
        $requestorPropertyId = $isBorrowingRecord
            ? ($this->extractRequestorPropertyId((string) ($deployment->remarks ?? ''))
                ?? ($deployment->location?->property_id !== null ? (int) $deployment->location->property_id : null)
                ?? ($deployment->deployedBy?->property_id !== null ? (int) $deployment->deployedBy->property_id : null))
            : null;

        $isAuthorizedRequestor = $requestorPropertyId !== null
            && $user?->property_id !== null
            && (int) $user->property_id === $requestorPropertyId;

        // Once a borrowing record is active/approved, only the borrowing/requestor side may return it.
        if ($isBorrowingRecord) {
            if (! $isAuthorizedRequestor) {
                return back()->withErrors([
                    'return' => 'Only the borrowing side can process the return for this borrowing record.',
                ]);
            }
        } elseif (! $isAuthorizedRequestor) {
            if ($errorResponse = $this->authorizePropertyScope($user, $deploymentPropertyId)) {
                return $errorResponse;
            }
        }

        DB::transaction(function () use ($validated, $deployment, $deploymentPropertyId, $user) {
            $deployment->load('items.assetUnit');
            $itemsById = $deployment->items->keyBy('id');
            $isBorrowingRecord = strcasecmp((string) ($deployment->record_type ?? ''), 'Borrowing') === 0;
            $hasLicenseCol = Schema::hasColumn('item_deployment_items', 'license_key_id');

            // Only allow damaged replacement returns on Borrowing records.
            $returnCondition = ($isBorrowingRecord && ($validated['return_condition'] ?? 'normal') === 'damaged_replacement')
                ? 'damaged_replacement'
                : 'normal';
            $damageRemarks = trim((string) ($validated['damage_remarks'] ?? ''));
            $replacementSerial = trim((string) ($validated['replacement_serial_number'] ?? ''));
            $replacementQtyInput = max(1, (int) ($validated['replacement_qty'] ?? 1));

            $remarksStr = (string) ($deployment->remarks ?? '');
            $remarksLower = strtolower($remarksStr);
            $hasBorrowingMetadata = $isBorrowingRecord
                || $this->extractRequestorPropertyId($remarksStr) !== null
                || str_contains($remarksLower, 'borrow')
                || str_contains($remarksLower, 'lender');

            $borrowedLineIds = [];

            // Guard: block returning a borrowed item while it is still deployed; require cancelling the deployment first.
            foreach ($validated['items'] as $index => $payloadLine) {
                $line = $itemsById->get($payloadLine['id']);
                if (! $line) {
                    continue;
                }

                $unitStatusLower = strtolower(trim((string) ($line->assetUnit?->status ?? '')));
                $hasMatchingBorrowRecord = ItemDeployment::where('record_type', 'Borrowing')
                    ->where('id', '!=', (int) $deployment->id)
                    ->whereNotIn('status', ['Cancelled', 'Rejected'])
                    ->when(! empty($line->asset_unit_id), function ($q) use ($line) {
                        $q->whereHas('items', fn ($sub) => $sub->where('asset_unit_id', (int) $line->asset_unit_id));
                    }, function ($q) use ($line) {
                        $q->whereHas('items', fn ($sub) => $sub->where('item_id', (int) $line->item_id));
                    })
                    ->exists();

                $isBorrowedItem = $isBorrowingRecord
                    || $hasBorrowingMetadata
                    || $hasMatchingBorrowRecord
                    || str_contains($unitStatusLower, 'borrow');

                if ($isBorrowedItem) {
                    $borrowedLineIds[(int) $line->id] = true;
                }

                $isCurrentlyDeployed = (string) $deployment->status === 'Deployed'
                    || str_starts_with($unitStatusLower, 'deployed')
                    || str_contains($unitStatusLower, 'in use');

                if ($isBorrowedItem && $isCurrentlyDeployed) {
                    throw ValidationException::withMessages([
                        "items.$index.return_qty" => 'The borrowed item is still deployed. Please cancel the deployment first.',
                    ]);
                }

                // Require a replacement serial number when replacing a serialized borrowed unit.
                if ($returnCondition === 'damaged_replacement' && ! empty($line->asset_unit_id) && $replacementSerial === '') {
                    throw ValidationException::withMessages([
                        'replacement_serial_number' => 'Please enter the replacement serial number for the damaged borrowed unit.',
                    ]);
                }
            }

            foreach ($validated['items'] as $index => $payloadLine) {
                $line = $itemsById->get($payloadLine['id']);
                if (! $line) {
                    continue;
                }

                $remaining = max(0, (int) $line->quantity - (int) $line->returned_qty);
                $returnQty = (int) $payloadLine['return_qty'];

                if ($returnQty > $remaining) {
                    throw ValidationException::withMessages([
                        "items.$index.return_qty" => "Return quantity cannot exceed remaining quantity ({$remaining}).",
                    ]);
                }

                $line->increment('returned_qty', $returnQty);
                $line->refresh();

                $lineLicenseId = ($hasLicenseCol && ! empty($line->license_key_id))
                    ? (int) $line->license_key_id
                    : null;
                if ($lineLicenseId !== null) {
                    $this->restoreLicenseSeatUsage($lineLicenseId, $returnQty);
                }

                $lenderPropertyId = $this->resolveLenderPropertyId(
                    $deployment,
                    ! empty($line->asset_unit_id) ? (int) $line->asset_unit_id : null,
                    $deploymentPropertyId
                );

                if ($returnCondition === 'damaged_replacement') {
                    if (! empty($line->asset_unit_id)) {
                        // Mark original damaged borrowed unit as Damage under the lender property with location cleared.
                        $borrowedUnit = AssetUnits::where('id', (int) $line->asset_unit_id)
                            ->lockForUpdate()
                            ->first();

                        if ($borrowedUnit) {
                            $borrowedUnit->update([
                                'status' => 'Damage',
                                'property_id' => $lenderPropertyId,
                                'location_id' => null,
                            ]);
                        }
                    }

                    if ($replacementSerial !== '') {
                        // Link or create the replacement serial unit under the lender property as available.
                        $replacementUnit = AssetUnits::whereRaw('LOWER(TRIM(serial_number)) = ?', [
                            mb_strtolower($replacementSerial),
                        ])->lockForUpdate()->first();

                        if ($replacementUnit) {
                            $replacementUnit->update([
                                'item_id' => $line->item_id,
                                'property_id' => $lenderPropertyId,
                                'location_id' => null,
                                'status' => 'In Property',
                            ]);
                        } else {
                            AssetUnits::create([
                                'item_id' => $line->item_id,
                                'serial_number' => $replacementSerial,
                                'property_id' => $lenderPropertyId,
                                'location_id' => null,
                                'status' => 'In Property',
                                'date_received' => now(),
                            ]);
                        }
                    } elseif (empty($line->asset_unit_id)) {
                        // For non-serialized items, add the replacement quantity without counting the damaged unit as usable stock.
                        $qtyToAdd = max(1, (int) ($validated['replacement_qty'] ?? $replacementQtyInput));

                        if ($lenderPropertyId === null) {
                            $mainStock = MainInventory::where('item_id', $line->item_id)
                                ->lockForUpdate()
                                ->first();

                            if ($mainStock) {
                                $mainStock->update([
                                    'qty' => (int) ($mainStock->qty ?? 0) + $qtyToAdd,
                                    'last_updated' => now(),
                                ]);
                            }
                        } else {
                            $propStock = Property_inventory::where('property_id', $lenderPropertyId)
                                ->where('item_id', $line->item_id)
                                ->lockForUpdate()
                                ->first();

                            if ($propStock) {
                                $propStock->update([
                                    'qty' => (int) ($propStock->qty ?? 0) + $qtyToAdd,
                                    'last_updated' => now(),
                                ]);
                            } else {
                                Property_inventory::create([
                                    'property_id' => $lenderPropertyId,
                                    'item_id' => $line->item_id,
                                    'qty' => $qtyToAdd,
                                    'last_updated' => now(),
                                ]);
                            }
                        }
                    }
                } else {
                    // Preserve existing normal return stock and asset unit updates.
                    if ($deploymentPropertyId === null) {
                        $mainStock = MainInventory::where('item_id', $line->item_id)
                            ->lockForUpdate()
                            ->first();

                        if ($mainStock) {
                            $mainStock->update([
                                'qty' => (int) ($mainStock->qty ?? 0) + $returnQty,
                                'stockout' => max(0, (int) ($mainStock->stockout ?? 0) - $returnQty),
                                'last_updated' => now(),
                            ]);
                        }
                    } else {
                        $propStock = Property_inventory::where('property_id', $deploymentPropertyId)
                            ->where('item_id', $line->item_id)
                            ->lockForUpdate()
                            ->first();

                        if ($propStock) {
                            $propStock->update([
                                'qty' => (int) ($propStock->qty ?? 0) + $returnQty,
                                'last_updated' => now(),
                            ]);
                        }
                    }

                    if (! empty($line->asset_unit_id)) {
                        $unit = AssetUnits::where('id', (int) $line->asset_unit_id)
                            ->lockForUpdate()
                            ->first();

                        if ($unit) {
                            $unitStatusLower = strtolower(trim((string) ($unit->status ?? '')));
                            $isBorrowedUnit = isset($borrowedLineIds[(int) $line->id])
                                || $isBorrowingRecord
                                || str_contains($unitStatusLower, 'borrow');

                            if ($isBorrowedUnit) {
                                $unit->update([
                                    'property_id' => $lenderPropertyId,
                                    'location_id' => null,
                                    'status' => 'Borrowed',
                                ]);
                            } elseif ((int) $line->returned_qty >= (int) $line->quantity) {
                                $unit->update([
                                    'property_id' => $deploymentPropertyId,
                                    'location_id' => null,
                                    'status' => $deploymentPropertyId !== null ? 'In Property' : 'Available',
                                ]);
                            }
                        }
                    }
                }
            }

            $deployment->refresh()->load('items');
            $allReturned = $deployment->items->every(
                fn ($line) => (int) $line->returned_qty >= (int) $line->quantity
            );
            $anyReturned = $deployment->items->some(
                fn ($line) => (int) $line->returned_qty > 0
            );

            $remarks = array_key_exists('remarks', $validated)
                ? $validated['remarks']
                : $deployment->remarks;

            // Append damaged replacement details to remarks while keeping existing remarks intact.
            if ($returnCondition === 'damaged_replacement') {
                $firstLine = $deployment->items->firstWhere('id', $validated['items'][0]['id'] ?? null);
                $replacementNote = (! empty($firstLine?->asset_unit_id) || $replacementSerial !== '')
                    ? "[Damaged Replacement] Replaced with SN: {$replacementSerial}"
                    : "[Damaged Replacement] Replacement qty: {$replacementQtyInput}";
                if ($damageRemarks !== '') {
                    $replacementNote .= " — Damage: {$damageRemarks}";
                }
                $remarks = trim(($remarks ? $remarks . "\n" : '') . $replacementNote);
            }

            $deployment->update([
                'status' => $allReturned
                    ? 'Returned'
                    : ($anyReturned ? 'Partially Returned' : $deployment->status),
                'returned_at' => $allReturned
                    ? ($validated['returned_at'] ?? now())
                    : $deployment->returned_at,
                'remarks' => $remarks,
            ]);

            $recordLabel = strtolower($deployment->record_type ?: 'deployment');
            $propertyName = $this->resolvePropertyName($lenderPropertyId ?? $deploymentPropertyId);
            $returnedLinesSummary = $this->formatLineItemsSummary(
                collect($validated['items'])
                    ->map(function ($payloadLine) use ($itemsById) {
                        $line = $itemsById->get($payloadLine['id']);
                        if (! $line) {
                            return null;
                        }
                        return [
                            'item_id' => $line->item_id,
                            'asset_unit_id' => $line->asset_unit_id,
                            'return_qty' => (int) $payloadLine['return_qty'],
                        ];
                    })
                    ->filter()
                    ->values()
                    ->all()
            );

            $auditDescription = $returnCondition === 'damaged_replacement'
                ? sprintf(
                    'Replaced & returned damaged %s on %s %s to %s (%s)%s',
                    $returnedLinesSummary,
                    $recordLabel,
                    $deployment->reference_no,
                    $propertyName,
                    ! empty($replacementSerial) ? "Replacement SN: {$replacementSerial}" : "Replacement Qty: {$replacementQtyInput}",
                    $damageRemarks !== '' ? " — Damage: {$damageRemarks}" : ''
                )
                : sprintf(
                    'Returned %s to %s for %s %s, now %s',
                    $returnedLinesSummary,
                    $propertyName,
                    $recordLabel,
                    $deployment->reference_no,
                    $deployment->status
                );

            $this->writeAuditLog(
                actionType: $returnCondition === 'damaged_replacement' ? 'Damaged Item Replaced' : 'Item Returned',
                recordId: (int) $deployment->id,
                description: $auditDescription,
                userId: $user?->id
            );
        });

        return redirect()->back()->with('success', 'Return processed successfully.');
    }

    // Delete a deployment record and restore stock/unit status if it had already been deployed.
    public function destroy(ItemDeployment $deployment)
    {
        $user = Auth::user();
        $deploymentPropertyId = $deployment->property_id !== null ? (int) $deployment->property_id : null;
        $requestorPropertyId = $this->extractRequestorPropertyId((string) ($deployment->remarks ?? ''));
        $isPendingCancelByRequestor = (string) $deployment->status === 'Pending'
            && $requestorPropertyId !== null
            && $user?->property_id !== null
            && (int) $user->property_id === $requestorPropertyId;

        if (! $isPendingCancelByRequestor) {
            if ($errorResponse = $this->authorizePropertyScope($user, $deploymentPropertyId)) {
                return $errorResponse;
            }
        }

        DB::transaction(function () use ($deployment, $deploymentPropertyId, $user) {
            $deployment->load('items');
            $recordId = (int) $deployment->id;
            $refNo = (string) $deployment->reference_no;
            $recordLabel = strtolower($deployment->record_type ?: 'deployment');
            $propertyName = $this->resolvePropertyName($deploymentPropertyId);
            $wasStockDeducted = in_array((string) $deployment->status, ['Approved', 'Deployed', 'Borrowed', 'Partially Returned'], true);
            $hasLicenseCol = Schema::hasColumn('item_deployment_items', 'license_key_id');
            $itemsSummary = $this->formatLineItemsSummary(
                $deployment->items
                    ->map(fn ($line) => [
                        'item_id' => $line->item_id,
                        'asset_unit_id' => $line->asset_unit_id,
                        'quantity' => $line->quantity,
                    ])
                    ->all()
            );

            foreach ($deployment->items as $line) {
                $unreturnedQty = max(0, (int) $line->quantity - (int) $line->returned_qty);
                $lineLicenseId = ($hasLicenseCol && ! empty($line->license_key_id))
                    ? (int) $line->license_key_id
                    : null;

                if ($wasStockDeducted && $lineLicenseId !== null && $unreturnedQty > 0) {
                    $this->restoreLicenseSeatUsage($lineLicenseId, $unreturnedQty);
                }

                if ($wasStockDeducted && $unreturnedQty > 0) {
                    if ($deploymentPropertyId === null) {
                        $mainStock = MainInventory::where('item_id', $line->item_id)
                            ->lockForUpdate()
                            ->first();

                        if ($mainStock) {
                            $mainStock->update([
                                'qty' => (int) ($mainStock->qty ?? 0) + $unreturnedQty,
                                'stockout' => max(0, (int) ($mainStock->stockout ?? 0) - $unreturnedQty),
                                'last_updated' => now(),
                            ]);
                        }
                    } else {
                        $propStock = Property_inventory::where('property_id', $deploymentPropertyId)
                            ->where('item_id', $line->item_id)
                            ->lockForUpdate()
                            ->first();

                        if ($propStock) {
                            $propStock->update([
                                'qty' => (int) ($propStock->qty ?? 0) + $unreturnedQty,
                                'last_updated' => now(),
                            ]);
                        }
                    }
                }

                if ($wasStockDeducted && ! empty($line->asset_unit_id)) {
                    AssetUnits::where('id', $line->asset_unit_id)->update([
                        'property_id' => $deploymentPropertyId,
                        'location_id' => null,
                        'status' => $deploymentPropertyId !== null ? 'In Property' : 'Available',
                    ]);
                }
            }

            $deployment->delete();

            $this->writeAuditLog(
                actionType: 'Deployment Deleted',
                recordId: $recordId,
                description: sprintf('Deleted %s %s at %s: %s', $recordLabel, $refNo, $propertyName, $itemsSummary),
                userId: $user?->id
            );
        });

        return redirect()->back()->with('success', 'Record deleted successfully.');
    }

    // Resolve the lender property ID for a borrowed item from remarks or the matching Borrowing record.
    private function resolveLenderPropertyId(ItemDeployment $deployment, ?int $assetUnitId = null, ?int $fallbackPropertyId = null): ?int
    {
        $remarks = (string) ($deployment->remarks ?? '');

        if (preg_match('/Borrowed\s+from\s+(.+?)\s+for\s+([^.]+?)(?:\.|\s+Notes:|$)/i', $remarks, $matches)) {
            $lenderName = trim($matches[1]);
            $lenderId = DB::table('properties')
                ->whereRaw('LOWER(TRIM(name)) = ?', [mb_strtolower($lenderName)])
                ->value('id');
            if ($lenderId !== null) {
                return (int) $lenderId;
            }
        }

        if (preg_match('/\[From\s+(.+?)\s+to\s+([^\]]+)\]/i', $remarks, $matches)) {
            $fromName = trim(preg_replace('/\(Borrowing Property ID:\s*\d+\)/i', '', $matches[1]));
            $fromId = DB::table('properties')
                ->whereRaw('LOWER(TRIM(name)) = ?', [mb_strtolower($fromName)])
                ->value('id');
            if ($fromId !== null) {
                return (int) $fromId;
            }
        }

        $query = ItemDeployment::where('record_type', 'Borrowing')
            ->where('id', '!=', (int) $deployment->id)
            ->whereIn('status', ['Approved', 'Borrowed', 'Partially Returned', 'Returned']);

        if ($assetUnitId !== null) {
            $query->whereHas('items', fn ($q) => $q->where('asset_unit_id', $assetUnitId));
        }

        $borrowRecord = $query->orderByDesc('id')->first();
        if ($borrowRecord && $borrowRecord->property_id !== null) {
            return (int) $borrowRecord->property_id;
        }

        return $fallbackPropertyId;
    }

    // Format line items with item name and serial number (or quantity) for audit logs.
    private function formatLineItemsSummary(array $lines): string
    {
        if (empty($lines)) {
            return '0 items';
        }

        $itemIds = collect($lines)
            ->map(fn ($l) => (int) ($l['item_id'] ?? 0))
            ->filter()
            ->unique()
            ->values();

        $unitIds = collect($lines)
            ->map(fn ($l) => ! empty($l['asset_unit_id']) ? (int) $l['asset_unit_id'] : null)
            ->filter()
            ->unique()
            ->values();

        $itemNames = $itemIds->isNotEmpty()
            ? DB::table('item_masterlist')->whereIn('id', $itemIds)->pluck('item_name', 'id')
            : collect();

        $serialsById = $unitIds->isNotEmpty()
            ? DB::table('asset_units')->whereIn('id', $unitIds)->pluck('serial_number', 'id')
            : collect();

        $parts = [];
        foreach ($lines as $line) {
            $itemId = (int) ($line['item_id'] ?? 0);
            $unitId = ! empty($line['asset_unit_id']) ? (int) $line['asset_unit_id'] : null;
            $qty = (int) ($line['quantity'] ?? $line['return_qty'] ?? 1);
            $itemName = (string) ($itemNames[$itemId] ?? "Item #{$itemId}");

            if ($unitId !== null) {
                $serial = (string) ($serialsById[$unitId] ?? "Unit #{$unitId}");
                $parts[] = "{$itemName} (SN: {$serial})";
            } else {
                $parts[] = "{$itemName} (x{$qty})";
            }
        }

        return implode(', ', $parts);
    }

    private function extractRequestorPropertyId(string $remarks): ?int
    {
        if (preg_match('/Borrowing Property ID:\s*(\d+)/i', $remarks, $matches)) {
            return (int) $matches[1];
        }

        if (preg_match('/\[From\s+.+?\s+to\s+([^\]]+)\]/i', $remarks, $matches)) {
            $targetName = trim($matches[1]);
            $id = DB::table('properties')
                ->whereRaw('LOWER(TRIM(name)) = ?', [mb_strtolower($targetName)])
                ->value('id');
            if ($id !== null) {
                return (int) $id;
            }
        }

        return null;
    }

    private function resolvePropertyName(?int $propertyId): string
    {
        if ($propertyId === null) {
            return 'Main Warehouse';
        }

        $name = DB::table('properties')
            ->where('id', $propertyId)
            ->value('name');

        return $name ? (string) $name : "Property #{$propertyId}";
    }

    private function resolveLocationName(?int $locationId): string
    {
        if ($locationId === null) {
            return 'Unassigned Location';
        }

        $name = DB::table('locations')
            ->where('id', $locationId)
            ->value('name');

        return $name ? (string) $name : "Location #{$locationId}";
    }

    private function authorizePropertyScope(?Authenticatable $user, ?int $targetPropertyId)
    {
        if (! $user || $this->hasFullPropertyAccess($user)) {
            return null;
        }

        $userPropertyId = $user->property_id !== null ? (int) $user->property_id : null;

        if ($targetPropertyId === null) {
            if (! $this->canUseWarehouseAndOwnProperty($user)) {
                return back()->withErrors([
                    'property_id' => 'You are restricted to your assigned property and cannot access Main Inventory.',
                ]);
            }

            return null;
        }

        if ($targetPropertyId !== $userPropertyId) {
            return back()->withErrors([
                'property_id' => 'You can only manage deployments and borrowings for your assigned property.',
            ]);
        }

        return null;
    }

    private function hasFullPropertyAccess(?Authenticatable $user): bool
    {
        if (! $user) {
            return false;
        }

        if (
            method_exists($user, 'hasAnyRole') &&
            $user->hasAnyRole(['Super Admin', 'Administrator', 'super admin', 'administrator'])
        ) {
            return true;
        }

        foreach ($this->extractUserRoles($user) as $roleName) {
            if (in_array(strtolower(trim((string) $roleName)), self::FULL_ACCESS_ROLES, true)) {
                return true;
            }
        }

        return false;
    }

    private function canUseWarehouseAndOwnProperty(?Authenticatable $user): bool
    {
        if (! $user) {
            return false;
        }

        if (
            method_exists($user, 'hasAnyRole') &&
            $user->hasAnyRole(['System Administrator', 'system administrator'])
        ) {
            return true;
        }

        foreach ($this->extractUserRoles($user) as $roleName) {
            if (in_array(strtolower(trim((string) $roleName)), self::WAREHOUSE_AND_OWN_PROPERTY_ROLES, true)) {
                return true;
            }
        }

        return false;
    }

    private function extractUserRoles(?Authenticatable $user): array
    {
        if (! $user) {
            return [];
        }

        if (method_exists($user, 'getRoleNames')) {
            return $user->getRoleNames()->values()->all();
        }

        if (isset($user->roles)) {
            return collect($user->roles)
                ->map(fn ($r) => is_string($r) ? $r : ($r->name ?? null))
                ->filter()
                ->values()
                ->all();
        }

        return [];
    }

    private function writeAuditLog(
        string $actionType,
        int $recordId,
        string $description,
        ?int $userId = null
    ): void {
        $actorId = $userId ?? Auth::id();
        if (! $actorId) {
            return;
        }

        DB::table('audit_logs')->insert([
            'user_id'     => $actorId,
            'action_type' => $actionType,
            'table_name'  => 'item_deployments',
            'record_id'   => $recordId,
            'description' => $description,
            'created_at'  => now(),
        ]);
    }
}