<?php

namespace App\Http\Controllers;

use Illuminate\Contracts\Auth\Authenticatable;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Inertia\Inertia;

class PropertyInventoryController extends Controller
{
    // Load property stock rows, base parstock values, filter dropdowns, and serial counts
    public function index()
    {
        // Join property_inventory with masterlist, UOM, category, brand, model, and stock-in totals
        $propertyInventory = DB::table('property_inventory as pi')
            ->join('properties as prop', 'pi.property_id', '=', 'prop.id')
            ->join('item_masterlist as im', 'pi.item_id', '=', 'im.id')
            ->leftJoin('sku as s', 'im.sku_id', '=', 's.id')
            ->leftJoin('uom as u', 'im.uom_id', '=', 'u.id')
            ->leftJoin('categories as c', 'im.category_id', '=', 'c.id')
            ->leftJoin('brands as b', 'im.brand_id', '=', 'b.id')
            ->leftJoin('models as m', 'im.model_id', '=', 'm.id')
            // Sum stock-in quantities for the matching property and item
            ->leftJoin('stock_in_logs as sil', function ($join) {
                $join->on('sil.property_id', '=', 'pi.property_id')
                    ->on('sil.item_id', '=', 'pi.item_id');
            })
            ->select([
                'pi.id',
                'pi.property_id', // Required by frontend to verify property ownership
                'pi.item_id',
                'pi.qty',
                'pi.parstock',
                'pi.rf_num',
                'pi.previous_rf_num',
                'pi.last_updated',
                'prop.name as property_name',
                'im.item_name',
                'im.category_id',
                'im.uom_id',
                DB::raw("COALESCE(s.sku_code, 'NO-SKU') as sku"),
                DB::raw("COALESCE(u.name, 'Unit') as uom_name"),
                'u.code as uom_code',
                DB::raw("COALESCE(c.name, 'Uncategorized') as category_name"),
                'b.name as brand_name',
                'm.name as model_name',
                DB::raw('COALESCE(SUM(sil.quantity), 0) as stockin'),
            ])
            ->groupBy([
                'pi.id',
                'pi.property_id',
                'pi.item_id',
                'pi.qty',
                'pi.parstock',
                'pi.rf_num',
                'pi.previous_rf_num',
                'pi.last_updated',
                'prop.name',
                'im.item_name',
                'im.category_id',
                'im.uom_id',
                's.sku_code',
                'u.name',
                'u.code',
                'c.name',
                'b.name',
                'm.name',
            ])
            ->orderBy('prop.name')
            ->orderBy('im.item_name')
            ->get();

        // Fetch properties and categories for the filter dropdowns
        $properties = DB::table('properties')
            ->select('id', 'name')
            ->orderBy('name')
            ->get();

        $categories = DB::table('categories')
            ->select('id', 'name')
            ->orderBy('name')
            ->get();

        // Count serialized units per property + item pair and key by "propertyId_itemId"
        $serializedCounts = DB::table('asset_units')
            ->whereNotNull('property_id')
            ->select([
                'property_id',
                'item_id',
                DB::raw('COUNT(*) as serialized_count'),
            ])
            ->groupBy('property_id', 'item_id')
            ->get()
            ->keyBy(fn ($row) => "{$row->property_id}_{$row->item_id}");

        // Attach serialized_count and normalize parstock to an integer on each row
        $enrichedInventory = $propertyInventory->map(function ($row) use ($serializedCounts) {
            $key = "{$row->property_id}_{$row->item_id}";
            $row->serialized_count = (int) ($serializedCounts->get($key)?->serialized_count ?? 0);
            $row->parstock = (int) ($row->parstock ?? 0);
            return $row;
        });

        // Point to the nested PropertyInventory.jsx view inside Pages/Inventory/Property/
        return Inertia::render('Inventory/Property/PropertyInventory', [
            'propertyInventory' => $enrichedInventory,
            'properties' => $properties,
            'categories' => $categories,
        ]);
    }

    // Save an updated base parstock value for a property_inventory record
    public function updateParstock(Request $request, int $propertyInventoryId)
    {
        $user = $request->user();

        // Ensure request is authenticated
        if (! $user) {
            abort(401);
        }

        // Fetch target record first so we know which property_id and item_id are being updated
        $record = DB::table('property_inventory')
            ->select(['id', 'property_id', 'item_id', 'parstock'])
            ->where('id', $propertyInventoryId)
            ->first();

        if (! $record) {
            abort(404, 'Property inventory record not found.');
        }

        // Block update if user lacks permission or is trying to edit an unassigned property
        if (! $this->canUpdatePropertyParstock($user, (int) $record->property_id)) {
            abort(403, 'You are not authorized to update par stock for this property.');
        }

        // Validate non-negative integer parstock
        $validated = $request->validate([
            'parstock' => ['required', 'integer', 'min:0'],
        ]);

        $oldParstock = (int) ($record->parstock ?? 0);
        $newParstock = (int) $validated['parstock'];

        DB::transaction(function () use ($propertyInventoryId, $record, $oldParstock, $newParstock) {
            // Update parstock and timestamp in PostgreSQL
            DB::table('property_inventory')
                ->where('id', $propertyInventoryId)
                ->update([
                    'parstock' => $newParstock,
                    'last_updated' => now(),
                ]);

            $description = $this->formatParstockAuditDescription(
                itemId: (int) $record->item_id,
                propertyId: (int) $record->property_id,
                oldParstock: $oldParstock,
                newParstock: $newParstock
            );

            $this->writeAuditLog(
                actionType: 'PARSTOCK_UPDATE',
                recordId: $propertyInventoryId,
                description: $description
            );
        });

        return back()->with('success', 'Property parstock updated.');
    }

    // Build a plain, user-readable audit description for baseline parstock updates without em-dashes
    private function formatParstockAuditDescription(
        int $itemId,
        int $propertyId,
        int $oldParstock,
        int $newParstock
    ): string {
        $itemName = DB::table('item_masterlist')
            ->where('id', $itemId)
            ->value('item_name') ?? "Item #{$itemId}";

        $propertyName = DB::table('properties')
            ->where('id', $propertyId)
            ->value('name') ?? "Property #{$propertyId}";

        $oldLabel = $this->formatQuantityWithUom($itemId, $oldParstock);
        $newLabel = $this->formatQuantityWithUom($itemId, $newParstock);

        if ($oldParstock === $newParstock) {
            return "Kept baseline parstock for {$itemName} at {$propertyName} at {$newLabel}";
        }

        return "Updated baseline parstock for {$itemName} at {$propertyName} from {$oldLabel} to {$newLabel}";
    }

    // Write an audit log row at the application level matching PropertyStockInController
    private function writeAuditLog(string $actionType, int $recordId, string $description): void
    {
        DB::table('audit_logs')->insert([
            'user_id' => Auth::id(),
            'action_type' => $actionType,
            'table_name' => 'property_inventory',
            'record_id' => $recordId,
            'description' => $description,
            'created_at' => now(),
        ]);
    }

    // Format quantity with the item's unit of measure for readable descriptions
    private function formatQuantityWithUom(int $itemId, int $qty): string
    {
        $uom = DB::table('item_masterlist as im')
            ->leftJoin('uom as u', 'im.uom_id', '=', 'u.id')
            ->where('im.id', $itemId)
            ->value(DB::raw("COALESCE(u.name, u.code, 'unit')"));

        $cleanUom = trim((string) $uom) !== '' ? trim((string) $uom) : 'unit';
        $lower = mb_strtolower($cleanUom);

        if ($qty !== 1 && !in_array($lower, ['pcs', 'pc', 'kg', 'g', 'mg', 'l', 'ml', 'oz', 'lb'], true)) {
            if (str_ends_with($lower, 'y') && !preg_match('/[aeiou]y$/', $lower)) {
                $cleanUom = mb_substr($cleanUom, 0, -1) . 'ies';
            } elseif (!str_ends_with($lower, 's')) {
                $cleanUom .= 's';
            }
        }

        return "{$qty} {$cleanUom}";
    }

    // Check if user has Manage Property Parstock and either is a global admin or owns the target property
    private function canUpdatePropertyParstock(?Authenticatable $user, int $targetPropertyId): bool
    {
        if (! $user) {
            return false;
        }

        // Step 1: User must hold the base parstock permission
        $hasPermission = method_exists($user, 'can')
            ? (bool) $user->can('Manage Property Parstock')
            : false;

        if (! $hasPermission) {
            return false;
        }

        // Step 2: Super Admin and System Administrator can update parstock on any property
        if ($this->isGlobalAdmin($user)) {
            return true;
        }

        // Step 3: Regular users can only update parstock on their assigned property/properties
        return in_array($targetPropertyId, $this->getAssignedPropertyIds($user), true);
    }

    // Check if user holds Super Admin or System Administrator role
    private function isGlobalAdmin(?Authenticatable $user): bool
    {
        if (! $user) {
            return false;
        }

        $globalRoles = ['Super Admin', 'System Administrator'];

        // Check Spatie roles if available
        if (method_exists($user, 'hasAnyRole') && $user->hasAnyRole($globalRoles)) {
            return true;
        }

        // Fallback check against role_name attribute or role relation
        $roleName = $user->role_name ?? $user->role?->name ?? null;

        return is_string($roleName) && in_array($roleName, $globalRoles, true);
    }

    // Resolve all property IDs assigned to the user
    private function getAssignedPropertyIds(?Authenticatable $user): array
    {
        if (! $user) {
            return [];
        }

        // Multi-property pivot relationship if defined on User model
        if (method_exists($user, 'properties')) {
            return $user->properties()
                ->pluck('properties.id')
                ->map(fn ($id) => (int) $id)
                ->unique()
                ->values()
                ->all();
        }

        // Single property_id foreign key on users table
        if (isset($user->property_id) && $user->property_id !== null) {
            return [(int) $user->property_id];
        }

        return [];
    }
}