<?php

namespace App\Http\Controllers;

use App\Models\AssetUnits;
use App\Models\ItemMasterlist;
use App\Models\Location;
use App\Models\Property;
use App\Models\Sku;
use App\Models\Supplier;
use Carbon\Carbon;
use Illuminate\Database\QueryException;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Validation\Rule;
use Inertia\Inertia;

class AssetUnitController extends Controller
{
    // Accepted status values without redundant 'In Use' / 'Deployed' duplicates
    private const ALLOWED_STATUSES = [
        'In Warehouse',
        'In Property',
        'Available',
        'Deployed',
        'Under Repair',
        'Damage',
        'Back Load (Iloilo)',
        'Decommissioned',
    ];

    // Load serialized asset units with joined item, property, room location, and supplier names
    public function index()
    {
        $assetUnits = DB::table('asset_units as au')
            ->leftJoin('item_masterlist as im', 'au.item_id', '=', 'im.id')
            ->leftJoin('properties as p', 'au.property_id', '=', 'p.id')
            ->leftJoin('locations as l', 'au.location_id', '=', 'l.id')
            ->leftJoin('suppliers as s', 'au.supplier_id', '=', 's.id')
            ->select(
                'au.id',
                'au.item_id',
                'au.supplier_id',
                'au.serial_number',
                'au.status',
                'au.property_id',
                'au.location_id',
                'au.date_received',
                'au.warranty_expiration',
                'im.item_name',
                'p.name as property_name',
                'l.name as location_name',
                's.name as supplier_name'
            )
            ->orderBy('im.item_name', 'ASC')
            ->orderBy('au.serial_number', 'ASC')
            ->get();

        $items = ItemMasterlist::orderBy('item_name', 'ASC')->get();
        $skus = Sku::orderBy('sku_code', 'ASC')->get();
        $properties = Property::orderBy('name', 'ASC')->get();
        $locations = Location::orderBy('name', 'ASC')->get();
        $suppliers = Supplier::orderBy('name', 'ASC')->get();

        return Inertia::render('MasterData/AssetUnits', [
            'assetUnits' => $assetUnits,
            'items' => $items,
            'skus' => $skus,
            'properties' => $properties,
            'locations' => $locations,
            'suppliers' => $suppliers,
        ]);
    }

    // Validate and register a new serialized asset unit, then write a readable audit log
    public function store(Request $request)
    {
        $this->normalizeRequest($request);

        $validated = $request->validate(
            $this->rules($request),
            $this->messages()
        );

        if (empty($validated['date_received'])) {
            unset($validated['date_received']); // Let PostgreSQL CURRENT_TIMESTAMP default apply
        }

        DB::transaction(function () use ($validated) {
            $unit = AssetUnits::create($validated);

            $serial = (string) $unit->serial_number;
            $itemId = $unit->item_id ? (int) $unit->item_id : null;
            $itemName = $this->resolveItemName($itemId);
            $uomLabel = $this->resolveItemUomLabel($itemId);

            $locationName = $unit->location_id
                ? (string) DB::table('locations')->where('id', $unit->location_id)->value('name')
                : '';
            $propertyName = $unit->property_id
                ? ((string) DB::table('properties')->where('id', $unit->property_id)->value('name') ?: 'Central Warehouse')
                : 'Central Warehouse';

            // Use the room/location name (which already carries its prefix) or fall back to property/warehouse
            $placeLabel = $locationName !== '' ? $locationName : $propertyName;
            $warrantyStr = $unit->warranty_expiration
                ? $unit->warranty_expiration->format('Y-m-d')
                : null;
            $warrantySuffix = $warrantyStr
                ? sprintf(', warranty expires %s', Carbon::parse($warrantyStr)->format('M j, Y'))
                : '';

            $isDeployed = $locationName !== '' || $unit->status === 'Deployed';

            if ($isDeployed) {
                $description = sprintf(
                    'Deployed 1 %s of %s with serial number %s in use at %s%s',
                    $uomLabel,
                    $itemName,
                    $serial,
                    $placeLabel,
                    $warrantySuffix
                );
            } else {
                $description = sprintf(
                    'Registered 1 %s of %s with serial number %s at %s%s',
                    $uomLabel,
                    $itemName,
                    $serial,
                    $placeLabel,
                    $warrantySuffix
                );
            }

            $this->writeAuditLog(
                actionType: 'ASSET_UNIT_CREATE',
                recordId: (int) $unit->getKey(),
                description: $description,
                tag: $this->resolveAssetTag(
                    status: (string) $unit->status,
                    warrantyDate: $warrantyStr,
                    newlyDeployed: $isDeployed
                )
            );
        });

        return redirect()->back()->with('success', 'Serialized asset unit registered.');
    }

    // Validate and update an existing serialized asset unit, then write a readable audit log
    public function update(Request $request, AssetUnits|int|string $assetunit)
    {
        $assetUnit = $assetunit instanceof AssetUnits
            ? $assetunit
            : AssetUnits::findOrFail($assetunit);

        $this->normalizeRequest($request, $assetUnit);

        $validated = $request->validate(
            $this->rules($request, $assetUnit->getKey()),
            $this->messages()
        );

        if (empty($validated['date_received'])) {
            unset($validated['date_received']);
        }

        DB::transaction(function () use ($assetUnit, $validated) {
            $oldSerial = (string) $assetUnit->serial_number;
            $oldWarranty = $assetUnit->warranty_expiration
                ? $assetUnit->warranty_expiration->format('Y-m-d')
                : null;
            $oldStatus = (string) $assetUnit->status;
            $oldPropertyId = $assetUnit->property_id ? (int) $assetUnit->property_id : null;
            $oldLocationId = $assetUnit->location_id ? (int) $assetUnit->location_id : null;

            $assetUnit->update($validated);

            $newSerial = (string) $assetUnit->serial_number;
            $newWarranty = $assetUnit->warranty_expiration
                ? $assetUnit->warranty_expiration->format('Y-m-d')
                : null;
            $newStatus = (string) $assetUnit->status;
            $newPropertyId = $assetUnit->property_id ? (int) $assetUnit->property_id : null;
            $newLocationId = $assetUnit->location_id ? (int) $assetUnit->location_id : null;

            $itemId = $assetUnit->item_id ? (int) $assetUnit->item_id : null;
            $itemName = $this->resolveItemName($itemId);
            $uomLabel = $this->resolveItemUomLabel($itemId);
            $newLocName = $newLocationId
                ? (string) DB::table('locations')->where('id', $newLocationId)->value('name')
                : '';
            $newPropName = $newPropertyId
                ? ((string) DB::table('properties')->where('id', $newPropertyId)->value('name') ?: 'Central Warehouse')
                : 'Central Warehouse';

            // Collect non-room changes using readable "from ... to ..." phrasing without dashes
            $otherChanges = [];

            if ($oldSerial !== $newSerial) {
                $otherChanges[] = "serial number from {$oldSerial} to {$newSerial}";
            }

            if ($oldWarranty !== $newWarranty) {
                $fromWarranty = $oldWarranty ? Carbon::parse($oldWarranty)->format('M j, Y') : 'none';
                $toWarranty = $newWarranty ? Carbon::parse($newWarranty)->format('M j, Y') : 'none';
                $otherChanges[] = "warranty expiration from {$fromWarranty} to {$toWarranty}";
            }

            if ($oldStatus !== $newStatus) {
                $otherChanges[] = "status from {$oldStatus} to {$newStatus}";
            }

            if ($oldPropertyId !== $newPropertyId) {
                $oldPropName = $oldPropertyId
                    ? (DB::table('properties')->where('id', $oldPropertyId)->value('name') ?: 'Central Warehouse')
                    : 'Central Warehouse';
                $otherChanges[] = "property from {$oldPropName} to {$newPropName}";
            }

            $isNewlyDeployedToLocation =
                ($newLocationId !== null && $oldLocationId !== $newLocationId)
                || ($newStatus === 'Deployed' && $oldStatus !== 'Deployed');

            if ($isNewlyDeployedToLocation) {
                $placeLabel = $newLocName !== '' ? $newLocName : $newPropName;
                $extraNotes = !empty($otherChanges)
                    ? ', updated ' . $this->joinPhrases($otherChanges)
                    : '';

                $description = sprintf(
                    'Deployed 1 %s of %s with serial number %s in use at %s%s',
                    $uomLabel,
                    $itemName,
                    $newSerial,
                    $placeLabel,
                    $extraNotes
                );
            } else {
                $allChanges = $otherChanges;

                if ($oldLocationId !== $newLocationId) {
                    $oldLocName = $oldLocationId
                        ? (DB::table('locations')->where('id', $oldLocationId)->value('name') ?: 'unassigned')
                        : 'unassigned';
                    $currentLocLabel = $newLocName !== '' ? $newLocName : 'unassigned';
                    $allChanges[] = "room from {$oldLocName} to {$currentLocLabel}";
                }

                $description = !empty($allChanges)
                    ? sprintf(
                        '%s with serial number %s updated %s',
                        $itemName,
                        $newSerial,
                        $this->joinPhrases($allChanges)
                    )
                    : sprintf('%s with serial number %s updated', $itemName, $newSerial);
            }

            $this->writeAuditLog(
                actionType: 'ASSET_UNIT_UPDATE',
                recordId: (int) $assetUnit->getKey(),
                description: $description,
                tag: $this->resolveAssetTag(
                    status: $newStatus,
                    warrantyDate: $newWarranty,
                    newlyDeployed: $isNewlyDeployedToLocation,
                    warrantyUpdated: $oldWarranty !== $newWarranty
                )
            );
        });

        return redirect()->back()->with('success', 'Serialized asset unit updated.');
    }

    // Delete an asset unit unless deployed or referenced by movement/release history, and write a readable audit log
    public function destroy(AssetUnits|string|int $assetunit)
    {
        $assetUnit = $assetunit instanceof AssetUnits
            ? $assetunit
            : AssetUnits::findOrFail($assetunit);

        $isDeployed = $assetUnit->status === 'Deployed';
        $hasMovementLogs = Schema::hasTable('asset_movement_logs')
            && DB::table('asset_movement_logs')
                ->where('asset_unit_id', $assetUnit->getKey())
                ->exists();

        if ($isDeployed || $hasMovementLogs) {
            return redirect()->back()->withErrors([
                'delete' => 'Cannot delete this asset unit because it is currently deployed or has movement history.',
            ]);
        }

        try {
            DB::transaction(function () use ($assetUnit) {
                $unitId = (int) $assetUnit->getKey();
                $serial = (string) $assetUnit->serial_number;
                $itemId = $assetUnit->item_id ? (int) $assetUnit->item_id : null;
                $itemName = $this->resolveItemName($itemId);
                $uomLabel = $this->resolveItemUomLabel($itemId);

                $assetUnit->delete();

                $this->writeAuditLog(
                    actionType: 'ASSET_UNIT_DELETE',
                    recordId: $unitId,
                    description: sprintf('Deleted 1 %s of %s with serial number %s', $uomLabel, $itemName, $serial),
                    tag: 'ASSET'
                );
            });
        } catch (QueryException $e) {
            return redirect()->back()->withErrors([
                'delete' => 'Cannot delete this asset unit because it is referenced by other records.',
            ]);
        }

        return redirect()->back()->with('success', 'Serialized asset unit deleted.');
    }

    // Look up the catalog item name for readable audit descriptions
    private function resolveItemName(?int $itemId): string
    {
        if (!$itemId) {
            return 'asset item';
        }

        $itemName = DB::table('item_masterlist')
            ->where('id', $itemId)
            ->value('item_name');

        $cleanName = trim((string) ($itemName ?? ''));

        return $cleanName !== '' ? $cleanName : "item {$itemId}";
    }

    // Look up the catalog item's unit of measure (e.g., unit, box, pcs) for readable audit descriptions
    private function resolveItemUomLabel(?int $itemId): string
    {
        if (!$itemId) {
            return 'unit';
        }

        $uomName = DB::table('item_masterlist as im')
            ->leftJoin('uom as u', 'im.uom_id', '=', 'u.id')
            ->where('im.id', $itemId)
            ->value('u.name');

        $cleanUom = trim((string) ($uomName ?? ''));

        return $cleanUom !== '' ? strtolower($cleanUom) : 'unit';
    }

    // Joins readable change clauses naturally without dashes
    private function joinPhrases(array $phrases): string
    {
        $count = count($phrases);
        if ($count === 0) {
            return '';
        }
        if ($count === 1) {
            return $phrases[0];
        }
        if ($count === 2) {
            return $phrases[0] . ' and ' . $phrases[1];
        }

        $last = array_pop($phrases);
        return implode(', ', $phrases) . ', and ' . $last;
    }

    // Resolves a lifecycle/warranty tag for serialized asset audit logs
    private function resolveAssetTag(
        string $status,
        ?string $warrantyDate,
        bool $newlyDeployed = false,
        bool $warrantyUpdated = false
    ): string {
        $today = now()->startOfDay();

        if ($warrantyDate !== null && $warrantyDate !== '') {
            $parsed = Carbon::parse($warrantyDate)->startOfDay();

            if ($parsed->lt($today)) {
                return 'WARRANTY EXPIRED';
            }

            if ($parsed->lte($today->copy()->addDays(30))) {
                return 'WARRANTY EXPIRING';
            }
        }

        if ($newlyDeployed) {
            return 'DEPLOYED';
        }

        if ($warrantyUpdated) {
            return 'ASSET';
        }

        if (strcasecmp($status, 'Deployed') === 0) {
            return 'DEPLOYED';
        }

        return 'ASSET';
    }

    // Inserts a readable row into audit_logs for serialized asset unit actions
    private function writeAuditLog(
        string $actionType,
        int $recordId,
        string $description,
        string $tag = 'ASSET'
    ): void {
        $actor = Auth::user();
        if (!$actor) {
            return;
        }

        // Replace the trigger-generated row for this record so the latest log stays clean and readable
        DB::table('audit_logs')
            ->where('table_name', 'asset_units')
            ->where('record_id', $recordId)
            ->orderByDesc('id')
            ->limit(1)
            ->delete();

        DB::table('audit_logs')->insert([
            'user_id'     => $actor->id,
            'action_type' => $actionType,
            'table_name'  => 'asset_units',
            'record_id'   => $recordId,
            'description' => sprintf('[%s] %s', $tag, $description),
            'created_at'  => now(),
        ]);
    }

    // Normalize serial, warranty expiration, foreign keys, and property/room consistency before validation
    private function normalizeRequest(Request $request, ?AssetUnits $existingUnit = null): void
    {
        $rawSerial = $request->has('serial_number') && $request->serial_number !== null && $request->serial_number !== ''
            ? (string) $request->serial_number
            : (string) ($existingUnit?->serial_number ?? '');

        $cleanedSerial = strtoupper(trim(preg_replace('/\s+/', ' ', $rawSerial)));

        $rawWarranty = $request->has('warranty_expiration')
            ? $request->warranty_expiration
            : ($existingUnit?->warranty_expiration?->format('Y-m-d') ?? null);

        $warrantyExpiration = ($rawWarranty === null || trim((string) $rawWarranty) === '')
            ? null
            : trim((string) $rawWarranty);

        $itemId = $request->has('item_id')
            ? ($request->item_id ?: null)
            : ($existingUnit?->item_id ?? null);

        $propertyId = $request->has('property_id')
            ? ($request->property_id ?: null)
            : ($existingUnit?->property_id ?? null);

        $locationId = $request->has('location_id')
            ? ($request->location_id ?: null)
            : ($existingUnit?->location_id ?? null);

        // Clear location_id if it does not belong to the chosen property
        if ($locationId !== null) {
            $locationRow = DB::table('locations')->where('id', $locationId)->first();
            if (!$locationRow) {
                $locationId = null;
            } elseif ($propertyId !== null && (string) $locationRow->property_id !== (string) $propertyId) {
                $locationId = null;
            } elseif ($propertyId === null && $locationRow->property_id !== null) {
                $locationId = null;
            }
        }

        $supplierId = $request->has('supplier_id')
            ? ($request->supplier_id ?: null)
            : ($existingUnit?->supplier_id ?? null);

        $status = $request->has('status') && $request->status !== ''
            ? $request->status
            : ($existingUnit?->status ?? 'Available');

        $request->merge([
            'item_id' => $itemId,
            'supplier_id' => $supplierId,
            'property_id' => $propertyId,
            'location_id' => $locationId,
            'serial_number' => $cleanedSerial,
            'warranty_expiration' => $warrantyExpiration,
            'status' => $status,
        ]);
    }

    // Validation rules for creating and updating asset units
    private function rules(Request $request, $ignoreId = null): array
    {
        return [
            'item_id' => ['required', 'integer', 'exists:item_masterlist,id'],
            'supplier_id' => ['nullable', 'integer', 'exists:suppliers,id'],
            'property_id' => ['nullable', 'integer', 'exists:properties,id'],
            'location_id' => [
                'nullable',
                'integer',
                Rule::exists('locations', 'id')->where(function ($query) use ($request) {
                    if ($request->property_id) {
                        $query->where('property_id', $request->property_id);
                    }
                }),
            ],
            'serial_number' => [
                'required',
                'string',
                'max:100',
                $this->uniqueSerialRule((string) $request->serial_number, $ignoreId),
            ],
            'status' => ['required', 'string', Rule::in(self::ALLOWED_STATUSES)],
            'date_received' => ['nullable', 'date'],
            'warranty_expiration' => ['nullable', 'date'],
        ];
    }

    // Custom validation messages
    private function messages(): array
    {
        return [
            'serial_number.unique' => 'This serial number is already registered.',
            'location_id.exists' => 'Selected storage room does not belong to the chosen property.',
            'warranty_expiration.date' => 'Warranty expiration must be a valid date.',
        ];
    }

    // Case-insensitive, whitespace-normalized uniqueness check on serial_number
    private function uniqueSerialRule(string $serialNumber, $ignoreId = null)
    {
        $normalizedSerial = mb_strtolower(trim(preg_replace('/\s+/', ' ', $serialNumber)));

        $rule = Rule::unique('asset_units')->where(function ($query) use ($normalizedSerial) {
            $query->whereRaw('LOWER(TRIM(serial_number)) = ?', [$normalizedSerial]);
        });

        if ($ignoreId !== null) {
            $model = new AssetUnits();
            $rule->ignore($ignoreId, $model->getKeyName());
        }

        return $rule;
    }
}