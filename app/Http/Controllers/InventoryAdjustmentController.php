<?php

namespace App\Http\Controllers;

use App\Models\InventoryAdjustment;
use Illuminate\Contracts\Auth\Authenticatable;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Inertia\Inertia;

class InventoryAdjustmentController extends Controller
{
    // Report-specific reason codes for counts, corrections, damage, defects, loss, and decommissioning
    private const REASON_CODES = [
        'Physical Count Variance',
        'System / Data Correction',
        'Damage',
        'Defective',
        'Lost / Missing',
        'Decommissioned',
    ];

    // Statuses treated as Available when the unit has no deployed location_id
    private const AVAILABLE_UNIT_STATUSES = [
        'available',
        'in property',
        'in property (available)',
    ];

    // Roles allowed to adjust Main Inventory and choose any property
    private const FULL_ACCESS_ROLES = [
        'super admin',
        'administrator',
    ];

    // Roles allowed to adjust Main Inventory or Property, but restricted to their own assigned property
    private const WAREHOUSE_AND_OWN_PROPERTY_ROLES = [
        'system administrator',
    ];

    // Load adjustment history, scoped items, serialized units, properties, stock balances, and user scope
    public function index()
    {
        // Query adjustment history joined with item, SKU, UOM, property, and user details
        $adjustments = InventoryAdjustment::query()
            ->from('inventory_adjustments as ia')
            ->join('item_masterlist as im', 'ia.item_id', '=', 'im.id')
            ->leftJoin('sku as s', 'im.sku_id', '=', 's.id')
            ->leftJoin('uom as u', 'im.uom_id', '=', 'u.id')
            ->leftJoin('properties as p', 'ia.property_id', '=', 'p.id')
            ->leftJoin('users as usr', 'ia.adjusted_by', '=', 'usr.id')
            ->select([
                'ia.id',
                'ia.item_id',
                'ia.property_id',
                'ia.old_qty',
                'ia.new_qty',
                'ia.adjusted_qty',
                'ia.reason_code',
                'ia.remarks',
                'ia.created_at',
                'im.item_name',
                DB::raw("COALESCE(s.sku_code, 'NO-SKU') as sku"),
                DB::raw("COALESCE(u.name, 'Unit') as uom_name"),
                DB::raw("CASE WHEN ia.property_id IS NULL THEN 'Main Inventory (Central Warehouse)' ELSE COALESCE(p.name, 'Property') END as target_label"),
                DB::raw("TRIM(COALESCE(usr.fname, '') || ' ' || COALESCE(usr.lname, '')) as adjusted_by_name"),
            ])
            ->orderByDesc('ia.created_at')
            ->orderByDesc('ia.id')
            ->get();

        // Track which catalog items exist in main_inventory
        $mainInventoryItemIds = DB::table('main_inventory')
            ->pluck('item_id')
            ->map(fn ($id) => (int) $id)
            ->flip();

        // Map each item_id to the property_ids that hold it in property_inventory
        $propertyItemMap = [];
        foreach (DB::table('property_inventory')->select('property_id', 'item_id')->get() as $pi) {
            if ($pi->property_id !== null && $pi->item_id !== null) {
                $propertyItemMap[(int) $pi->item_id][] = (int) $pi->property_id;
            }
        }

        // Serialized asset units grouped by item_id with location-aware Available / In Use status
        $serializedRows = DB::table('asset_units as au')
            ->leftJoin('properties as p', 'au.property_id', '=', 'p.id')
            ->leftJoin('locations as l', 'au.location_id', '=', 'l.id')
            ->select([
                'au.id',
                'au.item_id',
                'au.serial_number',
                'au.status',
                'au.property_id',
                'au.location_id',
                DB::raw("COALESCE(p.name, 'Central Warehouse') as property_name"),
                'l.name as location_name',
            ])
            ->orderBy('au.serial_number')
            ->get();

        $serializedUnitsByItem = [];
        $itemHasInUseUnit = [];

        foreach ($serializedRows as $unit) {
            $rawStatus = (string) ($unit->status ?? 'Available');
            $normalizedStatus = strtolower(trim($rawStatus));
            $hasLocation = $unit->location_id !== null;
            $hasNonAvailableStatus = !in_array($normalizedStatus, self::AVAILABLE_UNIT_STATUSES, true);
            $isInUse = $hasLocation || $hasNonAvailableStatus;
            $availabilityStatus = $isInUse ? 'In Use' : 'Available';

            $itemIdInt = (int) $unit->item_id;
            if ($isInUse) {
                $itemHasInUseUnit[$itemIdInt] = true;
            }

            $serializedUnitsByItem[(string) $itemIdInt][] = [
                'id' => (int) $unit->id,
                'item_id' => $itemIdInt,
                'serial_number' => (string) $unit->serial_number,
                'status' => $rawStatus,
                'is_in_use' => $isInUse,
                'availability_status' => $availabilityStatus,
                'property_id' => $unit->property_id ? (int) $unit->property_id : null,
                'location_id' => $unit->location_id ? (int) $unit->location_id : null,
                'property_name' => (string) $unit->property_name,
                'location_name' => $unit->location_name ? (string) $unit->location_name : null,
            ];
        }

        // Load master catalog items with SKU and UOM metadata
        $rawItems = DB::table('item_masterlist as im')
            ->leftJoin('sku as s', 'im.sku_id', '=', 's.id')
            ->leftJoin('uom as u', 'im.uom_id', '=', 'u.id')
            ->select([
                'im.id',
                'im.item_name',
                DB::raw("COALESCE(s.sku_code, 'NO-SKU') as sku"),
                DB::raw("COALESCE(u.name, 'Unit') as uom_name"),
            ])
            ->orderBy('im.item_name')
            ->get();

        // Attach warehouse/property presence flags and availability info to each item
        $items = $rawItems->map(function ($item) use ($mainInventoryItemIds, $propertyItemMap, $itemHasInUseUnit) {
            $idInt = (int) $item->id;
            $hasInUse = isset($itemHasInUseUnit[$idInt]);

            return [
                'id' => $idInt,
                'item_name' => $item->item_name,
                'sku' => $item->sku,
                'uom_name' => $item->uom_name,
                'in_main_inventory' => isset($mainInventoryItemIds[$idInt]),
                'property_ids' => array_values(array_unique($propertyItemMap[$idInt] ?? [])),
                'is_in_use' => $hasInUse,
                'availability_status' => $hasInUse ? 'In Use' : 'Available',
            ];
        })->values();

        // Load all properties for selection and filtering
        $properties = DB::table('properties')
            ->select('id', 'name')
            ->orderBy('name')
            ->get();

        // Central warehouse quantities keyed by item_id
        $mainInventoryStocks = DB::table('main_inventory')
            ->pluck('qty', 'item_id');

        // Property stock quantities keyed by "propertyId:itemId"
        $propertyStockRows = DB::table('property_inventory')
            ->select('property_id', 'item_id', 'qty')
            ->get();

        $propertyStocks = [];
        foreach ($propertyStockRows as $row) {
            $propertyStocks["{$row->property_id}:{$row->item_id}"] = (int) $row->qty;
        }

        // Extract current user's assigned property, roles, and multi-property permission flag
        $user = Auth::user();
        $userPropertyId = $user?->property_id !== null ? (int) $user->property_id : null;
        $hasFullAccess = $this->hasFullPropertyAccess($user);
        $userRoles = $this->extractUserRoles($user);

        return Inertia::render('Inventory/Transaction/InventoryAdjustments', [
            'adjustments' => $adjustments,
            'items' => $items,
            'serializedUnitsByItem' => $serializedUnitsByItem,
            'properties' => $properties,
            'reasonCodes' => self::REASON_CODES,
            'mainInventoryStocks' => $mainInventoryStocks,
            'propertyStocks' => $propertyStocks,
            'userPropertyId' => $userPropertyId,
            'userRoles' => $userRoles,
            'canSelectAnyProperty' => $hasFullAccess,
        ]);
    }

    // Record an adjustment, optionally update the selected serialized unit, sync stock, and log to audit_logs
    public function store(Request $request)
    {
        // Validate incoming adjustment payload
        $validated = $request->validate([
            'scope_target' => ['required', 'string', Rule::in(['main_inventory', 'property'])],
            'property_id' => [
                'nullable',
                'required_if:scope_target,property',
                'integer',
                'exists:properties,id',
            ],
            'item_id' => ['required', 'integer', 'exists:item_masterlist,id'],
            'asset_unit_id' => [
                'nullable',
                'integer',
                Rule::exists('asset_units', 'id')->where(function ($query) use ($request) {
                    if ($request->item_id) {
                        $query->where('item_id', $request->item_id);
                    }
                    if ($request->scope_target === 'main_inventory') {
                        $query->whereNull('property_id');
                    } elseif ($request->scope_target === 'property' && $request->property_id) {
                        $query->where('property_id', (int) $request->property_id);
                    }
                }),
            ],
            'new_qty' => ['required', 'integer', 'min:0'],
            'reason_code' => ['required', 'string', 'max:50'],
            'remarks' => ['nullable', 'string', 'max:1000'],
        ]);

        $isMainInventory = $validated['scope_target'] === 'main_inventory';
        $propertyId = $isMainInventory ? null : (int) $validated['property_id'];
        $itemId = (int) $validated['item_id'];
        $assetUnitId = !empty($validated['asset_unit_id']) ? (int) $validated['asset_unit_id'] : null;
        $newQty = (int) $validated['new_qty'];
        $reasonCode = trim((string) $validated['reason_code']);
        $remarks = isset($validated['remarks']) && trim((string) $validated['remarks']) !== ''
            ? trim((string) $validated['remarks'])
            : null;

        // Enforce scope and property restrictions:
        // - Super Admin / Administrator: can adjust Main Inventory or any property
        // - System Administrator: can adjust Main Inventory or their own assigned property only
        // - Standard / property-scoped users: can adjust their own assigned property only (no Main Inventory)
        $user = Auth::user();
        $hasFullAccess = $this->hasFullPropertyAccess($user);
        $canUseWarehouseAndOwnProperty = $this->canUseWarehouseAndOwnProperty($user);
        $userPropertyId = $user?->property_id !== null ? (int) $user->property_id : null;

        if (!$hasFullAccess) {
            if ($isMainInventory && !$canUseWarehouseAndOwnProperty) {
                return back()->withErrors([
                    'scope_target' => 'You are restricted to your assigned property and cannot adjust Main Inventory.',
                ]);
            }

            if (!$isMainInventory && $propertyId !== $userPropertyId) {
                return back()->withErrors([
                    'property_id' => 'You can only record inventory adjustments for your assigned property.',
                ]);
            }
        }

        try {
            DB::transaction(function () use (
                $isMainInventory,
                $propertyId,
                $itemId,
                $assetUnitId,
                $newQty,
                $reasonCode,
                $remarks,
                $user
            ) {
                // Fetch item name and unit of measure for history and audit log descriptions
                $itemMeta = DB::table('item_masterlist as im')
                    ->leftJoin('uom as u', 'im.uom_id', '=', 'u.id')
                    ->where('im.id', $itemId)
                    ->select([
                        'im.item_name',
                        DB::raw("COALESCE(u.name, 'Unit') as uom_name"),
                    ])
                    ->first();

                $itemName = $itemMeta?->item_name ?? "Item #{$itemId}";
                $uomLabel = strtolower((string) ($itemMeta?->uom_name ?: 'unit'));

                if ($isMainInventory) {
                    // Lock and update central warehouse stock balance
                    $mainRow = DB::table('main_inventory')
                        ->where('item_id', $itemId)
                        ->lockForUpdate()
                        ->first();

                    $oldQty = $mainRow ? (int) ($mainRow->qty ?? 0) : 0;

                    if ($mainRow) {
                        $delta = $newQty - $oldQty;
                        $updates = [
                            'qty' => $newQty,
                            'last_updated' => now(),
                        ];

                        if ($delta > 0) {
                            $updates['stockin'] = (int) ($mainRow->stockin ?? 0) + $delta;
                        } elseif ($delta < 0) {
                            $updates['stockout'] = (int) ($mainRow->stockout ?? 0) + abs($delta);
                        }

                        DB::table('main_inventory')
                            ->where('id', $mainRow->id)
                            ->update($updates);
                    } else {
                        DB::table('main_inventory')->insert([
                            'rf_num' => 'ADJ-' . now()->format('ymdHis'),
                            'item_id' => $itemId,
                            'stockin' => max(0, $newQty),
                            'stockout' => 0,
                            'qty' => $newQty,
                            'parstock' => 0,
                            'last_updated' => now(),
                        ]);
                    }

                    $targetLabel = 'Main Inventory (Central Warehouse)';
                } else {
                    // Lock and update property-level stock balance
                    $propRow = DB::table('property_inventory')
                        ->where('property_id', $propertyId)
                        ->where('item_id', $itemId)
                        ->lockForUpdate()
                        ->first();

                    $oldQty = $propRow ? (int) ($propRow->qty ?? 0) : 0;

                    if ($propRow) {
                        DB::table('property_inventory')
                            ->where('id', $propRow->id)
                            ->update(['qty' => $newQty]);
                    } else {
                        DB::table('property_inventory')->insert([
                            'property_id' => $propertyId,
                            'item_id' => $itemId,
                            'qty' => $newQty,
                        ]);
                    }

                    $propName = DB::table('properties')->where('id', $propertyId)->value('name');
                    $targetLabel = $propName ?: "Property #{$propertyId}";
                }

                // If a serialized unit was chosen, update its status 1-to-1 with the selected reason code
                $selectedSerial = null;
                $unitStatusChangeText = null;

                if ($assetUnitId !== null) {
                    $unitRow = DB::table('asset_units')
                        ->where('id', $assetUnitId)
                        ->lockForUpdate()
                        ->first();

                    if ($unitRow) {
                        $selectedSerial = (string) $unitRow->serial_number;
                        $oldUnitStatus = (string) ($unitRow->status ?? 'Available');
                        $nextUnitStatus = $this->resolveUnitStatusFromReason($reasonCode);

                        if ($nextUnitStatus !== null && $oldUnitStatus !== $nextUnitStatus) {
                            DB::table('asset_units')
                                ->where('id', $unitRow->id)
                                ->update(['status' => $nextUnitStatus]);

                            $unitStatusChangeText = "unit status from {$oldUnitStatus} to {$nextUnitStatus}";
                        }
                    }
                }

                // Create the inventory adjustment record
                $adjustment = InventoryAdjustment::create([
                    'item_id' => $itemId,
                    'property_id' => $propertyId,
                    'old_qty' => $oldQty,
                    'new_qty' => $newQty,
                    'adjusted_by' => $user?->id,
                    'reason_code' => $reasonCode,
                    'remarks' => $remarks,
                    'created_at' => now(),
                ]);

                // Write a detailed entry to audit_logs
                if ($user) {
                    $diff = $newQty - $oldQty;
                    $changePhrase = $diff >= 0
                        ? "increased by {$diff} {$uomLabel}"
                        : 'decreased by ' . abs($diff) . " {$uomLabel}";

                    $serialPhrase = $selectedSerial
                        ? " with serial number {$selectedSerial}"
                        : '';

                    $description = sprintf(
                        'Adjusted %s%s in %s from %d to %d %s, %s due to %s',
                        $itemName,
                        $serialPhrase,
                        $targetLabel,
                        $oldQty,
                        $newQty,
                        $uomLabel,
                        $changePhrase,
                        strtolower($reasonCode)
                    );

                    if ($unitStatusChangeText !== null) {
                        $description .= ", updated {$unitStatusChangeText}";
                    }

                    if ($remarks !== null) {
                        $description .= ", notes: {$remarks}";
                    }

                    DB::table('audit_logs')->insert([
                        'user_id' => $user->id,
                        'action_type' => 'INVENTORY_ADJUSTMENT',
                        'table_name' => 'inventory_adjustments',
                        'record_id' => (int) $adjustment->getKey(),
                        'description' => $description,
                        'created_at' => now(),
                    ]);
                }
            });
        } catch (\Throwable $e) {
            report($e);

            return back()->withErrors([
                'general' => $e->getMessage(),
            ]);
        }

        return redirect()->back()->with('success', 'Inventory adjustment recorded and stock updated.');
    }

    // Check if user holds a full-access role (Super Admin or Administrator)
    private function hasFullPropertyAccess(?Authenticatable $user): bool
    {
        if (!$user) {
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

    // Check if user holds System Administrator role (can pick Main Inventory or Property, locked to own property)
    private function canUseWarehouseAndOwnProperty(?Authenticatable $user): bool
    {
        if (!$user) {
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

    // Extract role names from Spatie getRoleNames() or user->roles collection/array
    private function extractUserRoles(?Authenticatable $user): array
    {
        if (!$user) {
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

    // Map each report-specific reason code 1-to-1 to its corresponding asset_units status
    private function resolveUnitStatusFromReason(string $reasonCode): ?string
    {
        return match ($reasonCode) {
            'Damage' => 'Damage',
            'Defective' => 'Defective',
            'Lost / Missing' => 'Lost / Missing',
            'Decommissioned' => 'Decommissioned',
            default => null,
        };
    }
}