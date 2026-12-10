<?php

namespace App\Http\Controllers;

use App\Models\WarehouseStockin;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;
use Inertia\Inertia;

class PropertyStockInController extends Controller
{
    // Load property stock-in logs, property stock balances, software licenses, and dropdown data
    public function index(Request $request)
    {
        $search = trim((string) $request->input('search', ''));
        $propertyFilter = $request->input('property_id');

        // Query stock-in logs that belong to a property (property_id is not null)
        $stockInsQuery = WarehouseStockin::query()
            ->whereNotNull('stock_in_logs.property_id')
            ->leftJoin('item_masterlist as im', 'stock_in_logs.item_id', '=', 'im.id')
            ->leftJoin('sku as s', 'im.sku_id', '=', 's.id')
            ->leftJoin('suppliers as sup', 'stock_in_logs.supplier_id', '=', 'sup.id')
            ->leftJoin('properties as prop', 'stock_in_logs.property_id', '=', 'prop.id')
            ->leftJoin('users as u', 'stock_in_logs.received_by', '=', 'u.id')
            ->select([
                'stock_in_logs.id',
                'stock_in_logs.item_id',
                'stock_in_logs.supplier_id',
                'stock_in_logs.property_id',
                'stock_in_logs.received_by',
                'stock_in_logs.quantity',
                'stock_in_logs.rf_number',
                'stock_in_logs.invoice_number',
                'stock_in_logs.received_date',
                'stock_in_logs.remarks',
                'im.item_name',
                's.sku_code as sku',
                'sup.name as supplier_name',
                'prop.name as property_name',
                DB::raw("CONCAT_WS(' ', u.fname, u.lname) as received_by_name"),
            ]);

        // Filter stock-in logs by search keyword
        if ($search !== '') {
            $like = '%' . $search . '%';
            $stockInsQuery->where(function ($q) use ($like) {
                $q->where('stock_in_logs.rf_number', 'ilike', $like)
                    ->orWhere('stock_in_logs.invoice_number', 'ilike', $like)
                    ->orWhere('stock_in_logs.remarks', 'ilike', $like)
                    ->orWhere('im.item_name', 'ilike', $like)
                    ->orWhere('s.sku_code', 'ilike', $like)
                    ->orWhere('sup.name', 'ilike', $like)
                    ->orWhere('prop.name', 'ilike', $like);
            });
        }

        // Filter stock-in logs by property_id when selected
        if (!empty($propertyFilter) && is_numeric($propertyFilter)) {
            $stockInsQuery->where('stock_in_logs.property_id', (int) $propertyFilter);
        }

        $stockIns = $stockInsQuery
            ->orderByDesc('stock_in_logs.received_date')
            ->orderByDesc('stock_in_logs.id')
            ->paginate(5)
            ->withQueryString();

        // Query property_inventory with latest RF, previous RF, and total stock-in per property + item
        $propertyInventoryQuery = DB::table('property_inventory as pi')
            ->join('properties as prop', 'pi.property_id', '=', 'prop.id')
            ->join('item_masterlist as im', 'pi.item_id', '=', 'im.id')
            ->leftJoin('sku as s', 'im.sku_id', '=', 's.id')
            ->leftJoin('uom as u', 'im.uom_id', '=', 'u.id')
            ->leftJoin('categories as c', 'im.category_id', '=', 'c.id')
            ->leftJoin('stock_in_logs as sil', function ($join) {
                $join->on('sil.property_id', '=', 'pi.property_id')
                    ->on('sil.item_id', '=', 'pi.item_id');
            })
            ->select([
                'pi.id',
                'pi.property_id',
                'pi.item_id',
                'pi.qty',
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
                DB::raw('COALESCE(SUM(sil.quantity), 0) as stockin'),
            ])
            ->groupBy([
                'pi.id',
                'pi.property_id',
                'pi.item_id',
                'pi.qty',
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
            ]);

        if (!empty($propertyFilter) && is_numeric($propertyFilter)) {
            $propertyInventoryQuery->where('pi.property_id', (int) $propertyFilter);
        }

        if ($search !== '') {
            $like = '%' . $search . '%';
            $propertyInventoryQuery->where(function ($q) use ($like) {
                $q->where('im.item_name', 'ilike', $like)
                    ->orWhere('s.sku_code', 'ilike', $like)
                    ->orWhere('prop.name', 'ilike', $like)
                    ->orWhere('pi.rf_num', 'ilike', $like)
                    ->orWhere('pi.previous_rf_num', 'ilike', $like);
            });
        }

        $propertyInventory = $propertyInventoryQuery
            ->orderBy('prop.name')
            ->orderBy('im.item_name')
            ->get();

        // Load catalog items along with category info for item type detection
        $items = DB::table('item_masterlist as im')
            ->leftJoin('sku as s', 'im.sku_id', '=', 's.id')
            ->leftJoin('uom as u', 'im.uom_id', '=', 'u.id')
            ->leftJoin('categories as c', 'im.category_id', '=', 'c.id')
            ->select([
                'im.id',
                'im.item_name',
                'im.category_id',
                'im.uom_id',
                DB::raw("COALESCE(c.name, '') as category_name"),
                DB::raw("COALESCE(s.sku_code, 'NO-SKU') as sku"),
                DB::raw("COALESCE(u.name, 'Unit') as uom_name"),
                'u.code as uom_code',
            ])
            ->orderBy('im.item_name')
            ->get();

        // Load suppliers, properties, and room/storage locations
        $suppliers = DB::table('suppliers')->select('id', 'name')->orderBy('name')->get();
        $properties = DB::table('properties')->select('id', 'name')->orderBy('name')->get();
        $locations = DB::table('locations')->select('id', 'name', 'property_id')->orderBy('name')->get();

        // Load software licenses so stock-in can link an existing license or register a separate one
        $softwareLicenses = DB::table('software_licenses as sl')
            ->leftJoin('properties as p', 'sl.property_id', '=', 'p.id')
            ->leftJoin('suppliers as sup', 'sl.supplier_id', '=', 'sup.id')
            ->select([
                'sl.id',
                'sl.item_id',
                'sl.supplier_id',
                'sl.property_id',
                'sl.stock_in_log_id',
                'sl.software_name',
                'sl.license_key',
                'sl.license_type',
                'sl.billing_cycle',
                'sl.seats_total',
                'sl.seats_used',
                'sl.start_date',
                'sl.renewal_date',
                'sl.status',
                'p.name as property_name',
                'sup.name as supplier_name',
            ])
            ->orderBy('sl.software_name')
            ->get();

        // Track licenses already stocked in via stock_in_log_id (with notes fallback)
        $stockedLicenseIds = DB::table('software_licenses as sl')
            ->where(function ($q) {
                $q->whereNotNull('sl.stock_in_log_id')
                    ->orWhereExists(function ($sub) {
                        $sub->select(DB::raw(1))
                            ->from('stock_in_logs as logs')
                            ->whereColumn('logs.item_id', 'sl.item_id')
                            ->where(function ($w) {
                                $w->whereColumn('logs.property_id', 'sl.property_id')
                                    ->orWhereNull('sl.property_id');
                            })
                            ->whereRaw("sl.notes LIKE 'Stock-in #' || logs.id || '%'");
                    })
                    ->orWhereExists(function ($sub) {
                        $sub->select(DB::raw(1))
                            ->from('audit_logs as al')
                            ->where('al.table_name', 'stock_in_logs')
                            ->where('al.action_type', 'like', 'STOCK_IN%')
                            ->where(function ($w) {
                                $w->whereRaw("al.description ILIKE '%software license ' || sl.software_name || '%'")
                                    ->orWhere(function ($k) {
                                        $k->whereNotNull('sl.license_key')
                                            ->whereRaw("btrim(sl.license_key) <> ''")
                                            ->whereRaw("al.description ILIKE '%' || sl.license_key || '%'");
                                    });
                            });
                    });
            })
            ->pluck('sl.id')
            ->map(fn ($id) => (int) $id)
            ->unique()
            ->values()
            ->all();

        $stockedLicenseKeys = DB::table('software_licenses as sl')
            ->whereNotNull('sl.license_key')
            ->whereRaw('btrim(sl.license_key) <> \'\'')
            ->where(function ($q) use ($stockedLicenseIds) {
                if (!empty($stockedLicenseIds)) {
                    $q->whereIn('sl.id', $stockedLicenseIds);
                } else {
                    $q->whereRaw('1 = 0');
                }
            })
            ->pluck('sl.license_key')
            ->map(fn ($k) => mb_strtolower(trim((string) $k)))
            ->filter()
            ->unique()
            ->values()
            ->all();

        // Get the latest supplier used per item for property stock-ins
        $lastSuppliers = DB::table('stock_in_logs as sil')
            ->join('suppliers as sup', 'sil.supplier_id', '=', 'sup.id')
            ->whereNotNull('sil.property_id')
            ->whereNotNull('sil.supplier_id')
            ->orderByDesc('sil.received_date')
            ->orderByDesc('sil.id')
            ->select([
                'sil.item_id',
                'sil.property_id',
                'sil.supplier_id',
                'sup.name as supplier_name',
                'sil.received_date',
            ])
            ->get()
            ->unique('item_id')
            ->keyBy('item_id');

        // Load available serial units and their warranty expiration dates
        $availableAssetUnits = DB::table('asset_units as au')
            ->leftJoin('properties as p', 'au.property_id', '=', 'p.id')
            ->leftJoin('locations as l', 'au.location_id', '=', 'l.id')
            ->where('au.status', 'Available')
            ->whereNull('au.stock_in_log_id')
            ->select([
                'au.id',
                'au.item_id',
                'au.supplier_id',
                'au.property_id',
                'au.location_id',
                'au.stock_in_log_id',
                'au.serial_number',
                'au.warranty_expiration',
                'au.status',
                'au.date_received',
                'p.name as property_name',
                'l.name as location_name',
            ])
            ->orderByDesc('au.id')
            ->get();

        // Map item_id and item_id:property_id to warranty_expiration from existing asset_units
        $warrantyRows = DB::table('asset_units')
            ->whereNotNull('warranty_expiration')
            ->orderByDesc('id')
            ->get(['item_id', 'property_id', 'warranty_expiration']);

        $existingWarrantyByItem = [];
        foreach ($warrantyRows as $row) {
            $itemKey = (string) $row->item_id;
            if (!array_key_exists($itemKey, $existingWarrantyByItem)) {
                $existingWarrantyByItem[$itemKey] = $row->warranty_expiration;
            }
            if ($row->property_id !== null) {
                $propKey = $itemKey . ':' . (string) $row->property_id;
                if (!array_key_exists($propKey, $existingWarrantyByItem)) {
                    $existingWarrantyByItem[$propKey] = $row->warranty_expiration;
                }
            }
        }

        // Point to the nested PropertyStockIn.jsx view inside Pages/Inventory/Property/
        return Inertia::render('Inventory/Property/PropertyStockIn', [
            'propertyInventory' => $propertyInventory,
            'stockIns' => $stockIns,
            'items' => $items,
            'suppliers' => $suppliers,
            'properties' => $properties,
            'locations' => $locations,
            'softwareLicenses' => $softwareLicenses,
            'stockedLicenseIds' => $stockedLicenseIds,
            'stockedLicenseKeys' => $stockedLicenseKeys,
            'assetUnits' => $availableAssetUnits,
            'existingWarrantyByItem' => $existingWarrantyByItem,
            'defaultPropertyId' => Auth::user()?->property_id ?? '',
            'lastSuppliers' => $lastSuppliers,
            'filters' => [
                'search' => $search,
                'property_id' => $propertyFilter,
            ],
        ]);
    }

    // Create a new property stock-in entry inside a transaction
    public function store(Request $request)
    {
        $normalized = $this->normalizePayload($request);
        $validated = $this->validateStockIn($request, $normalized);

        DB::transaction(function () use ($validated) {
            // Read current RF before insert so we can record previous RF in the audit log if it changes
            $prevPropertyRf = DB::table('property_inventory')
                ->where('property_id', (int) $validated['property_id'])
                ->where('item_id', (int) $validated['item_id'])
                ->value('rf_num');

            $effectiveSupplierId = $this->resolveEffectiveSupplierId($validated);

            // Insert stock-in log row (database trigger updates property_inventory)
            $stockIn = WarehouseStockin::create([
                'item_id' => $validated['item_id'],
                'supplier_id' => $effectiveSupplierId,
                'property_id' => $validated['property_id'],
                'received_by' => Auth::id(),
                'quantity' => $validated['quantity'],
                'rf_number' => $validated['rf_number'],
                'invoice_number' => $validated['invoice_number'],
                'received_date' => $validated['received_date'],
                'remarks' => $validated['remarks'],
            ]);

            // Sync selected existing serials or insert new serials into asset_units
            $this->syncAssetUnits((int) $stockIn->id, $validated, $effectiveSupplierId);

            // Link existing software license or register a new license record without mutating existing seats_total
            $softwareSummary = $this->syncSoftwareLicense((int) $stockIn->id, $validated, $effectiveSupplierId);

            // Build a readable audit description with item, quantity, location, RF, and optional details
            $serials = $this->getStockInSerialNumbers((int) $stockIn->id);
            $description = $this->formatStockInAuditDescription(
                mode: 'create',
                stockInId: (int) $stockIn->id,
                itemId: (int) $validated['item_id'],
                propertyId: (int) $validated['property_id'],
                locationId: $validated['location_id'] ?? null,
                qty: (int) $validated['quantity'],
                rfNumber: (string) $validated['rf_number'],
                invoiceNumber: $validated['invoice_number'] ?? null,
                prevRfNumber: $prevPropertyRf !== null ? (string) $prevPropertyRf : null,
                serials: $serials,
                softwareSummary: $softwareSummary
            );

            $this->writeAuditLog(
                actionType: 'STOCK_IN_CREATE',
                recordId: (int) $stockIn->id,
                description: $description
            );
        });

        return back()->with('success', 'Property stock-in recorded successfully.');
    }

    // Update an existing property stock-in and recalculate property_inventory + asset_units
    public function update(Request $request, int $propertystockin)
    {
        $stockIn = WarehouseStockin::findOrFail($propertystockin);
        $normalized = $this->normalizePayload($request);
        $validated = $this->validateStockIn($request, $normalized);

        DB::transaction(function () use ($stockIn, $validated) {
            $oldPropertyId = $stockIn->property_id !== null ? (int) $stockIn->property_id : null;
            $oldItemId = (int) $stockIn->item_id;
            $oldQty = (int) $stockIn->quantity;
            $oldRfNumber = (string) $stockIn->rf_number;
            $stockInId = (int) $stockIn->id;

            $oldSerials = $this->getStockInSerialNumbers($stockInId);

            // Reverse old serial assignments and old property stock quantity first
            $this->rollbackStockInAssetUnits($stockInId);
            $this->reversePropertyInventoryEffect($oldPropertyId, $oldItemId, $oldQty);

            $effectiveSupplierId = $this->resolveEffectiveSupplierId($validated);

            $stockIn->update([
                'item_id' => $validated['item_id'],
                'supplier_id' => $effectiveSupplierId,
                'property_id' => $validated['property_id'],
                'quantity' => $validated['quantity'],
                'rf_number' => $validated['rf_number'],
                'invoice_number' => $validated['invoice_number'],
                'received_date' => $validated['received_date'],
                'remarks' => $validated['remarks'],
            ]);

            $isLatestPropertyStockIn = !DB::table('stock_in_logs')
                ->where('property_id', (int) $validated['property_id'])
                ->where('item_id', (int) $validated['item_id'])
                ->where('id', '>', $stockInId)
                ->exists();

            // Apply updated quantity and RF, then sync serial units and software license metadata
            $this->applyPropertyInventoryEffect(
                propertyId: (int) $validated['property_id'],
                itemId: (int) $validated['item_id'],
                qty: (int) $validated['quantity'],
                rfNumber: (string) $validated['rf_number'],
                updateRfNum: $isLatestPropertyStockIn
            );

            $this->syncAssetUnits($stockInId, $validated, $effectiveSupplierId);
            $softwareSummary = $this->syncSoftwareLicense($stockInId, $validated, $effectiveSupplierId);

            $newSerials = $this->getStockInSerialNumbers($stockInId);

            $this->writeAuditLog(
                actionType: 'STOCK_IN_UPDATE',
                recordId: $stockInId,
                description: $this->formatStockInUpdateAuditDescription(
                    stockInId: $stockInId,
                    oldItemId: $oldItemId,
                    oldPropertyId: $oldPropertyId,
                    oldQty: $oldQty,
                    oldRfNumber: $oldRfNumber,
                    oldSerials: $oldSerials,
                    validated: $validated,
                    newSerials: $newSerials,
                    softwareSummary: $softwareSummary
                )
            );
        });

        return back()->with('success', 'Property stock-in updated successfully.');
    }

    // Delete a property stock-in entry and reverse its stock, serial, and RF effects
    public function destroy(int $propertystockin)
    {
        $stockIn = WarehouseStockin::findOrFail($propertystockin);

        DB::transaction(function () use ($stockIn) {
            $oldPropertyId = $stockIn->property_id !== null ? (int) $stockIn->property_id : null;
            $oldItemId = (int) $stockIn->item_id;
            $oldQty = (int) $stockIn->quantity;
            $oldRfNumber = (string) $stockIn->rf_number;
            $stockInId = (int) $stockIn->id;

            $oldSerials = $this->getStockInSerialNumbers($stockInId);
            $oldInvoiceNumber = $stockIn->invoice_number !== null ? (string) $stockIn->invoice_number : null;
            $softwareSummary = $this->findLinkedSoftwareSummary($stockInId, $oldItemId, $oldPropertyId);

            $this->rollbackStockInAssetUnits($stockInId);
            $this->reversePropertyInventoryEffect($oldPropertyId, $oldItemId, $oldQty);
            $stockIn->delete();

            // Refresh latest and previous RF numbers from remaining logs
            $this->syncPropertyRfAfterDelete($oldPropertyId, $oldItemId);

            $this->writeAuditLog(
                actionType: 'STOCK_IN_DELETE',
                recordId: $stockInId,
                description: $this->formatStockInAuditDescription(
                    mode: 'delete',
                    stockInId: $stockInId,
                    itemId: $oldItemId,
                    propertyId: $oldPropertyId,
                    locationId: null,
                    qty: $oldQty,
                    rfNumber: $oldRfNumber,
                    invoiceNumber: $oldInvoiceNumber,
                    serials: $oldSerials,
                    softwareSummary: $softwareSummary
                )
            );
        });

        return back()->with('success', 'Property stock-in deleted successfully.');
    }

    // Link an existing software license without doubling seats_total, or insert a new license row
    private function syncSoftwareLicense(int $stockInId, array $validated, ?int $effectiveSupplierId): ?array
    {
        $qty = (int) $validated['quantity'];
        $itemId = (int) $validated['item_id'];
        $propertyId = (int) $validated['property_id'];
        $licenseId = $validated['software_license_id'] ?? null;
        $newSoftwareName = $validated['new_software_name'] ?? null;

        if ($licenseId !== null) {
            $license = DB::table('software_licenses')
                ->where('id', $licenseId)
                ->lockForUpdate()
                ->first();

            if (!$license) {
                throw ValidationException::withMessages([
                    'software_license_id' => ['Selected software license was not found.'],
                ]);
            }

            $updates = [
                'item_id' => $license->item_id ?? $itemId,
                'property_id' => $license->property_id ?? $propertyId,
                'supplier_id' => $license->supplier_id ?? $effectiveSupplierId,
                'stock_in_log_id' => $license->stock_in_log_id ?? $stockInId,
            ];

            if (!empty($validated['license_renewal_date'])) {
                $updates['renewal_date'] = $validated['license_renewal_date'];
            }

            DB::table('software_licenses')
                ->where('id', $licenseId)
                ->update($updates);

            return [
                'license_name' => $license->software_name,
                'seats_used' => (int) $license->seats_used,
                'seats_total' => (int) $license->seats_total,
            ];
        }

        if (filled($newSoftwareName)) {
            $initialSeats = (int) ($validated['license_seats'] ?? $qty);

            DB::table('software_licenses')->insert([
                'item_id' => $itemId,
                'supplier_id' => $effectiveSupplierId,
                'property_id' => $propertyId,
                'stock_in_log_id' => $stockInId,
                'software_name' => $newSoftwareName,
                'license_key' => $validated['license_key'] ?? null,
                'license_type' => $validated['license_type'] ?? 'Subscription',
                'billing_cycle' => $validated['billing_cycle'] ?? 'Annual',
                'seats_total' => $initialSeats,
                'seats_used' => 0,
                'start_date' => $validated['received_date'],
                'renewal_date' => $validated['license_renewal_date'] ?? null,
                'status' => 'Active',
                'notes' => $validated['remarks'] ? "Stock-in #{$stockInId}: {$validated['remarks']}" : "Stock-in #{$stockInId}",
                'created_at' => now(),
            ]);

            return [
                'license_name' => $newSoftwareName,
                'seats_used' => 0,
                'seats_total' => $initialSeats,
            ];
        }

        return null;
    }

    // Use explicit supplier_id or inherit a single common supplier from selected serial units
    private function resolveEffectiveSupplierId(array $validated): ?int
    {
        if ($validated['supplier_id'] !== null) {
            return (int) $validated['supplier_id'];
        }

        if (!empty($validated['selected_asset_unit_ids'])) {
            $distinctIds = DB::table('asset_units')
                ->whereIn('id', $validated['selected_asset_unit_ids'])
                ->whereNotNull('supplier_id')
                ->distinct()
                ->pluck('supplier_id');

            if ($distinctIds->count() === 1) {
                return (int) $distinctIds->first();
            }
        }

        return null;
    }

    // Release serialized units linked to this stock-in if none are Deployed
    private function rollbackStockInAssetUnits(int $stockInId): void
    {
        $units = DB::table('asset_units')
            ->where('stock_in_log_id', $stockInId)
            ->lockForUpdate()
            ->get();

        foreach ($units as $unit) {
            if ($unit->status === 'Deployed') {
                throw ValidationException::withMessages([
                    'quantity' => [
                        "Serial {$unit->serial_number} is already {$unit->status} and cannot be modified or removed.",
                    ],
                ]);
            }
        }

        DB::table('asset_units')
            ->where('stock_in_log_id', $stockInId)
            ->update([
                'stock_in_log_id' => null,
                'property_id' => null,
                'location_id' => null,
                'status' => 'Available',
            ]);
    }

    // Link selected existing serials or insert new serial numbers into asset_units
    private function syncAssetUnits(int $stockInId, array $validated, ?int $effectiveSupplierId): void
    {
        $propertyId = (int) $validated['property_id'];
        $locationId = $validated['location_id'] ?? null;
        $warrantyExpiration = $validated['warranty_expiration'] ?? null;

        if (!empty($validated['selected_asset_unit_ids'])) {
            $explicitSupplierId = $validated['supplier_id'] !== null
                ? (int) $validated['supplier_id']
                : null;

            $supplierExpr = $explicitSupplierId !== null
                ? (string) $explicitSupplierId
                : ($effectiveSupplierId !== null
                    ? 'COALESCE(supplier_id, ' . (int) $effectiveSupplierId . ')'
                    : 'supplier_id');

            $updatePayload = [
                'stock_in_log_id' => $stockInId,
                'property_id' => $propertyId,
                'location_id' => $locationId,
                'supplier_id' => DB::raw($supplierExpr),
                'status' => 'In Property',
                'date_received' => $validated['received_date'],
            ];

            // Keep existing unit warranty dates when present, and apply new date to units without one
            if ($warrantyExpiration !== null) {
                $updatePayload['warranty_expiration'] = DB::raw(
                    "COALESCE(warranty_expiration, '" . addslashes($warrantyExpiration) . "')"
                );
            }

            $updatedCount = DB::table('asset_units')
                ->whereIn('id', $validated['selected_asset_unit_ids'])
                ->where('item_id', $validated['item_id'])
                ->where('status', 'Available')
                ->whereNull('stock_in_log_id')
                ->update($updatePayload);

            if ($updatedCount !== count($validated['selected_asset_unit_ids'])) {
                throw ValidationException::withMessages([
                    'selected_asset_unit_ids' => ['One or more selected serialized units were already stocked in.'],
                ]);
            }
        }

        if (!empty($validated['new_serial_numbers'])) {
            $rows = array_map(fn ($serial) => [
                'item_id' => $validated['item_id'],
                'supplier_id' => $effectiveSupplierId,
                'stock_in_log_id' => $stockInId,
                'serial_number' => $serial,
                'warranty_expiration' => $warrantyExpiration,
                'status' => 'In Property',
                'property_id' => $propertyId,
                'location_id' => $locationId,
                'date_received' => $validated['received_date'],
            ], $validated['new_serial_numbers']);

            DB::table('asset_units')->insert($rows);
        }
    }

    // Normalize form values, format RF as "RF - <number>", and deduplicate serial numbers before validation
    private function normalizePayload(Request $request): array
    {
        $selectedIds = collect($request->input('selected_asset_unit_ids', []))
            ->filter(fn ($id) => filled($id))
            ->map(fn ($id) => (int) $id)
            ->unique()
            ->values()
            ->all();

        $rawNewSerials = collect($request->input('new_serial_numbers', []))
            ->map(fn ($serial) => trim((string) $serial))
            ->filter()
            ->values()
            ->all();

        $dedupedNewSerials = collect($rawNewSerials)
            ->unique(fn ($serial) => mb_strtolower($serial))
            ->values()
            ->all();

        $rawRf = filled($request->input('rf_number')) ? trim((string) $request->input('rf_number')) : null;
        $cleanRfNumber = null;
        if ($rawRf !== null) {
            $strippedRf = preg_replace('/^RF\s*[-#]?\s*/i', '', $rawRf);
            $finalRfPart = $strippedRf !== '' ? trim($strippedRf) : $rawRf;
            $cleanRfNumber = 'RF - ' . $finalRfPart;
        }

        $payload = [
            'item_id' => $request->filled('item_id') ? (int) $request->input('item_id') : null,
            'supplier_id' => $request->filled('supplier_id') ? (int) $request->input('supplier_id') : null,
            'property_id' => $request->filled('property_id') ? (int) $request->input('property_id') : null,
            'location_id' => $request->filled('location_id') ? (int) $request->input('location_id') : null,
            'quantity' => $request->filled('quantity') ? (int) $request->input('quantity') : null,
            'rf_number' => $cleanRfNumber,
            'invoice_number' => filled($request->input('invoice_number')) ? trim((string) $request->input('invoice_number')) : null,
            'received_date' => $request->input('received_date'),
            'remarks' => filled($request->input('remarks')) ? trim((string) $request->input('remarks')) : null,
            'warranty_expiration' => filled($request->input('warranty_expiration')) ? trim((string) $request->input('warranty_expiration')) : null,
            'software_license_id' => $request->filled('software_license_id') ? (int) $request->input('software_license_id') : null,
            'new_software_name' => filled($request->input('new_software_name')) ? trim((string) $request->input('new_software_name')) : null,
            'license_key' => filled($request->input('license_key')) ? trim((string) $request->input('license_key')) : null,
            'license_type' => filled($request->input('license_type')) ? trim((string) $request->input('license_type')) : 'Subscription',
            'billing_cycle' => filled($request->input('billing_cycle')) ? trim((string) $request->input('billing_cycle')) : 'Annual',
            'license_seats' => $request->filled('license_seats') ? (int) $request->input('license_seats') : null,
            'license_renewal_date' => filled($request->input('license_renewal_date')) ? trim((string) $request->input('license_renewal_date')) : null,
            'selected_asset_unit_ids' => $selectedIds,
            'raw_new_serial_numbers' => $rawNewSerials,
            'new_serial_numbers' => $dedupedNewSerials,
        ];

        $request->merge([
            'item_id' => $payload['item_id'],
            'supplier_id' => $payload['supplier_id'],
            'property_id' => $payload['property_id'],
            'location_id' => $payload['location_id'],
            'quantity' => $payload['quantity'],
            'rf_number' => $payload['rf_number'],
            'invoice_number' => $payload['invoice_number'],
            'received_date' => $payload['received_date'],
            'remarks' => $payload['remarks'],
            'warranty_expiration' => $payload['warranty_expiration'],
            'software_license_id' => $payload['software_license_id'],
            'new_software_name' => $payload['new_software_name'],
            'license_key' => $payload['license_key'],
            'license_type' => $payload['license_type'],
            'billing_cycle' => $payload['billing_cycle'],
            'license_seats' => $payload['license_seats'],
            'license_renewal_date' => $payload['license_renewal_date'],
            'selected_asset_unit_ids' => $payload['selected_asset_unit_ids'],
            'new_serial_numbers' => $payload['new_serial_numbers'],
        ]);

        return $payload;
    }

    // Validate stock-in fields, warranty/software license fields, location ownership, serial uniqueness, and quantity count
    private function validateStockIn(Request $request, array $normalized): array
    {
        $validated = $request->validate([
            'item_id' => ['required', 'integer', 'exists:item_masterlist,id'],
            'supplier_id' => ['nullable', 'integer', 'exists:suppliers,id'],
            'property_id' => ['required', 'integer', 'exists:properties,id'],
            'location_id' => [
                'nullable',
                'integer',
                Rule::exists('locations', 'id')->where(function ($query) use ($normalized) {
                    if (!empty($normalized['property_id'])) {
                        $query->where('property_id', $normalized['property_id']);
                    }
                }),
            ],
            'quantity' => ['required', 'integer', 'min:1'],
            'rf_number' => ['required', 'string', 'max:100'],
            'invoice_number' => ['nullable', 'string', 'max:100'],
            'received_date' => ['required', 'date'],
            'remarks' => ['nullable', 'string', 'max:2000'],
            'warranty_expiration' => ['nullable', 'date'],
            'software_license_id' => ['nullable', 'integer', 'exists:software_licenses,id'],
            'new_software_name' => ['nullable', 'string', 'max:150'],
            'license_key' => ['nullable', 'string', 'max:255'],
            'license_type' => ['nullable', 'string', 'max:50'],
            'billing_cycle' => ['nullable', 'string', 'max:30'],
            'license_seats' => ['nullable', 'integer', 'min:1'],
            'license_renewal_date' => ['nullable', 'date'],
            'selected_asset_unit_ids' => ['nullable', 'array'],
            'selected_asset_unit_ids.*' => [
                'integer',
                Rule::exists('asset_units', 'id')->where(function ($query) use ($normalized) {
                    $query->where('item_id', $normalized['item_id'])
                        ->where('status', 'Available')
                        ->whereNull('stock_in_log_id');
                }),
            ],
            'new_serial_numbers' => ['nullable', 'array'],
            'new_serial_numbers.*' => ['string', 'max:100'],
        ]);

        // Prevent stocking in more property quantity than the selected software license's seat count
        if (!empty($validated['software_license_id'])) {
            $license = DB::table('software_licenses')
                ->where('id', (int) $validated['software_license_id'])
                ->first();

            if ($license && (int) $validated['quantity'] > (int) $license->seats_total) {
                throw ValidationException::withMessages([
                    'quantity' => [
                        "Quantity cannot exceed the selected software license's {$license->seats_total} seat(s).",
                    ],
                ]);
            }
        }

        // Also cap quantity against license_seats when creating a new software license
        if (empty($validated['software_license_id']) && !empty($validated['license_seats'])) {
            if ((int) $validated['quantity'] > (int) $validated['license_seats']) {
                throw ValidationException::withMessages([
                    'quantity' => [
                        "Quantity cannot exceed the new software license's {$validated['license_seats']} seat(s).",
                    ],
                ]);
            }
        }

        // Reject duplicate license keys when registering a new software license
        if (filled($validated['license_key'] ?? null)) {
            $normalizedKey = mb_strtolower(trim((string) $validated['license_key']));

            $duplicateLicenseExists = DB::table('software_licenses')
                ->whereRaw('lower(btrim(license_key)) = ?', [$normalizedKey])
                ->exists();

            if ($duplicateLicenseExists) {
                throw ValidationException::withMessages([
                    'license_key' => ['This license key is already registered in software licenses.'],
                ]);
            }
        }

        // Reject duplicate serials entered in the same submission
        $rawSerials = $normalized['raw_new_serial_numbers'] ?? [];
        if (count($rawSerials) !== count($validated['new_serial_numbers'] ?? [])) {
            throw ValidationException::withMessages([
                'new_serial_numbers' => ['Duplicate serial numbers were entered in the same stock-in.'],
            ]);
        }

        // Reject serial numbers that already exist in asset_units
        if (!empty($validated['new_serial_numbers'])) {
            $lowerSerials = array_map(fn ($s) => mb_strtolower($s), $validated['new_serial_numbers']);

            $existingSerials = DB::table('asset_units')
                ->whereIn(DB::raw('lower(trim(serial_number))'), $lowerSerials)
                ->pluck('serial_number')
                ->all();

            if (!empty($existingSerials)) {
                throw ValidationException::withMessages([
                    'new_serial_numbers' => [
                        'These serial numbers already exist in asset units: ' . implode(', ', $existingSerials),
                    ],
                ]);
            }
        }

        // Ensure quantity matches serial count whenever serial numbers are used
        $serialCount = count($validated['selected_asset_unit_ids'] ?? []) + count($validated['new_serial_numbers'] ?? []);
        if ($serialCount > 0 && (int) $validated['quantity'] !== $serialCount) {
            throw ValidationException::withMessages([
                'quantity' => ["Quantity must match the {$serialCount} serial number(s) selected or entered."],
            ]);
        }

        return $validated;
    }

    // Subtract quantity from property_inventory when editing or deleting a stock-in
    private function reversePropertyInventoryEffect(?int $propertyId, int $itemId, int $qty): void
    {
        if ($propertyId === null) {
            return;
        }

        $propStock = DB::table('property_inventory')
            ->where('property_id', $propertyId)
            ->where('item_id', $itemId)
            ->lockForUpdate()
            ->first();

        if (!$propStock || (int) $propStock->qty < $qty) {
            throw ValidationException::withMessages([
                'quantity' => ['Cannot modify or delete this stock-in because property inventory stock would go below zero.'],
            ]);
        }

        DB::table('property_inventory')
            ->where('property_id', $propertyId)
            ->where('item_id', $itemId)
            ->update([
                'qty' => DB::raw('qty - ' . $qty),
                'last_updated' => now(),
            ]);
    }

    // Upsert property_inventory quantity and shift rf_num to previous_rf_num when RF changes
    private function applyPropertyInventoryEffect(
        int $propertyId,
        int $itemId,
        int $qty,
        string $rfNumber,
        bool $updateRfNum = true
    ): void {
        if ($updateRfNum) {
            DB::statement(
                'INSERT INTO public.property_inventory (property_id, item_id, qty, rf_num, previous_rf_num, last_updated)
                 VALUES (?, ?, ?, ?, NULL, CURRENT_TIMESTAMP)
                 ON CONFLICT (property_id, item_id)
                 DO UPDATE SET
                     previous_rf_num = CASE
                         WHEN EXCLUDED.rf_num IS NOT NULL
                              AND public.property_inventory.rf_num IS DISTINCT FROM EXCLUDED.rf_num
                         THEN public.property_inventory.rf_num
                         ELSE public.property_inventory.previous_rf_num
                     END,
                     rf_num = COALESCE(EXCLUDED.rf_num, public.property_inventory.rf_num),
                     qty = public.property_inventory.qty + EXCLUDED.qty,
                     last_updated = CURRENT_TIMESTAMP',
                [$propertyId, $itemId, $qty, $rfNumber]
            );
        } else {
            DB::statement(
                'INSERT INTO public.property_inventory (property_id, item_id, qty, rf_num, previous_rf_num, last_updated)
                 VALUES (?, ?, ?, NULL, NULL, CURRENT_TIMESTAMP)
                 ON CONFLICT (property_id, item_id)
                 DO UPDATE SET
                     qty = public.property_inventory.qty + EXCLUDED.qty,
                     last_updated = CURRENT_TIMESTAMP',
                [$propertyId, $itemId, $qty]
            );
        }
    }

    // Recompute rf_num and previous_rf_num from remaining stock_in_logs after a delete
    private function syncPropertyRfAfterDelete(?int $propertyId, int $itemId): void
    {
        if ($propertyId === null) {
            return;
        }

        $recentRfs = DB::table('stock_in_logs')
            ->where('property_id', $propertyId)
            ->where('item_id', $itemId)
            ->whereNotNull('rf_number')
            ->orderByDesc('received_date')
            ->orderByDesc('id')
            ->pluck('rf_number')
            ->filter(fn ($rf) => trim((string) $rf) !== '')
            ->unique()
            ->values();

        DB::table('property_inventory')
            ->where('property_id', $propertyId)
            ->where('item_id', $itemId)
            ->update([
                'rf_num' => $recentRfs->get(0),
                'previous_rf_num' => $recentRfs->get(1),
                'last_updated' => now(),
            ]);
    }

    // Build a plain, easy-to-read stock-in audit description for create and delete actions
    private function formatStockInAuditDescription(
        string $mode,
        int $stockInId,
        int $itemId,
        ?int $propertyId,
        ?int $locationId,
        int $qty,
        string $rfNumber,
        ?string $invoiceNumber = null,
        ?string $prevRfNumber = null,
        array $serials = [],
        ?array $softwareSummary = null
    ): string {
        $itemName = $this->getItemName($itemId);
        $propertyName = $this->getLocationName($propertyId);
        $roomName = $this->getRoomName($locationId);
        $rfLabel = $this->formatRfNumber($rfNumber);
        $qtyLabel = $this->formatQuantityWithUom($itemId, $qty, false);
        $serialSuffix = $this->formatSerialSuffix($serials);

        $placeLabel = $roomName !== null
            ? "{$propertyName} in {$roomName}"
            : $propertyName;

        $details = [$rfLabel];
        if (filled($prevRfNumber) && $this->formatRfNumber((string) $prevRfNumber) !== $rfLabel) {
            $details[] = 'previous ' . $this->formatRfNumber((string) $prevRfNumber);
        }
        if (filled($invoiceNumber)) {
            $details[] = 'Invoice #' . trim((string) $invoiceNumber);
        }
        if (!empty($softwareSummary['license_name'])) {
            $details[] = $this->formatSoftwareLicenseAuditSegment(
                $softwareSummary,
                (int) $itemId,
                $propertyId !== null ? (int) $propertyId : null
            );
        }

        $detailText = implode(', ', $details);

        return match ($mode) {
            'delete' => "Deleted stock in for {$qtyLabel} of {$itemName}{$serialSuffix} at {$placeLabel} under {$detailText}",
            default => "Added {$qtyLabel} of {$itemName}{$serialSuffix} to {$placeLabel} under {$detailText}",
        };
    }

    // Build a plain before and after audit description when updating a stock-in record
    private function formatStockInUpdateAuditDescription(
        int $stockInId,
        int $oldItemId,
        ?int $oldPropertyId,
        int $oldQty,
        string $oldRfNumber,
        array $oldSerials,
        array $validated,
        array $newSerials,
        ?array $softwareSummary = null
    ): string {
        $oldSummary = sprintf(
            '%s of %s%s at %s (%s)',
            $this->formatQuantityWithUom($oldItemId, $oldQty),
            $this->getItemName($oldItemId),
            $this->formatSerialSuffix($oldSerials),
            $this->getLocationName($oldPropertyId),
            $this->formatRfNumber($oldRfNumber)
        );

        $newPlace = $this->getRoomName($validated['location_id'] ?? null) !== null
            ? $this->getLocationName((int) $validated['property_id']) . ' in ' . $this->getRoomName($validated['location_id'] ?? null)
            : $this->getLocationName((int) $validated['property_id']);

        $newDetails = [$this->formatRfNumber((string) $validated['rf_number'])];
        if (!empty($validated['invoice_number'])) {
            $newDetails[] = 'Invoice #' . trim((string) $validated['invoice_number']);
        }
        if (!empty($softwareSummary['license_name'])) {
            $newDetails[] = $this->formatSoftwareLicenseAuditSegment(
                $softwareSummary,
                (int) $validated['item_id'],
                isset($validated['property_id']) ? (int) $validated['property_id'] : null
            );
        }

        $newSummary = sprintf(
            '%s of %s%s at %s (%s)',
            $this->formatQuantityWithUom((int) $validated['item_id'], (int) $validated['quantity'], false),
            $this->getItemName((int) $validated['item_id']),
            $this->formatSerialSuffix($newSerials),
            $newPlace,
            implode(', ', $newDetails)
        );

        if ($oldSummary === $newSummary) {
            return "Updated stock in details for {$newSummary}";
        }

        return "Updated stock in from {$oldSummary} to {$newSummary}";
    }

    // Format software license seat usage consistently across create, update, and delete audit logs
    private function formatSoftwareLicenseAuditSegment(array $softwareSummary, ?int $itemId = null, ?int $propertyId = null): string
    {
        $licenseName = trim((string) ($softwareSummary['license_name'] ?? ''));
        if ($licenseName === '') {
            return '';
        }

        if ($itemId !== null && $propertyId !== null) {
            $totalQty = (int) DB::table('property_inventory')
                ->where('property_id', $propertyId)
                ->where('item_id', $itemId)
                ->value('qty');
            $deployedQty = (int) DB::table('asset_units')
                ->where('property_id', $propertyId)
                ->where('item_id', $itemId)
                ->where('status', 'Deployed')
                ->count();
            $seatWord = $totalQty === 1 ? 'seat used' : 'seats used';

            return "software license {$licenseName}, total of {$deployedQty}/{$totalQty} {$seatWord}";
        }

        if (isset($softwareSummary['seats_used'], $softwareSummary['seats_total'])) {
            $seatsUsed = (int) $softwareSummary['seats_used'];
            $seatsTotal = (int) $softwareSummary['seats_total'];
            $seatWord = $seatsTotal === 1 ? 'seat used' : 'seats used';

            return "software license {$licenseName}, total of {$seatsUsed}/{$seatsTotal} {$seatWord}";
        }

        return "software license {$licenseName}";
    }

    // Look up software license details linked to a stock-in record for delete audit descriptions
    private function findLinkedSoftwareSummary(int $stockInId, int $itemId, ?int $propertyId): ?array
    {
        $query = DB::table('software_licenses')
            ->where(function ($q) use ($stockInId, $itemId, $propertyId) {
                $q->where('stock_in_log_id', $stockInId)
                    ->orWhere(function ($sub) use ($stockInId, $itemId, $propertyId) {
                        $sub->where('item_id', $itemId)
                            ->where('notes', 'like', "Stock-in #{$stockInId}%");
                        if ($propertyId !== null) {
                            $sub->where(function ($p) use ($propertyId) {
                                $p->where('property_id', $propertyId)
                                    ->orWhereNull('property_id');
                            });
                        }
                    });
            })
            ->orderByDesc('id')
            ->first();

        if (!$query) {
            return null;
        }

        return [
            'license_name' => $query->software_name,
            'seats_used' => (int) $query->seats_used,
            'seats_total' => (int) $query->seats_total,
        ];
    }

    // Format quantity using software seats or the item's unit of measure
    private function formatQuantityWithUom(int $itemId, int $qty, bool $isSoftwareSeats = false): string
    {
        if ($isSoftwareSeats) {
            return $qty . ($qty === 1 ? ' seat' : ' seats');
        }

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

    // Look up optional room/location name when provided
    private function getRoomName(?int $locationId): ?string
    {
        if ($locationId === null) {
            return null;
        }

        return DB::table('locations')
            ->where('id', $locationId)
            ->value('name');
    }

    // Fetch serial numbers linked to a stock-in record
    private function getStockInSerialNumbers(int $stockInId): array
    {
        return DB::table('asset_units')
            ->where('stock_in_log_id', $stockInId)
            ->orderBy('id')
            ->pluck('serial_number')
            ->filter()
            ->values()
            ->all();
    }

    // Format serial numbers cleanly for everyday reading
    private function formatSerialSuffix(array $serials): string
    {
        if (empty($serials)) {
            return '';
        }

        $formatted = array_map(function ($serial) {
            $clean = trim((string) $serial);
            if (preg_match('/^SN[:\s]/i', $clean)) {
                return preg_replace('/^SN[:\s]+/i', 'serial ', $clean);
            }
            return 'serial ' . $clean;
        }, $serials);

        return ' with ' . implode(', ', $formatted);
    }

    // Look up item name by ID
    private function getItemName(int $itemId): string
    {
        return DB::table('item_masterlist')
            ->where('id', $itemId)
            ->value('item_name') ?? "Item #{$itemId}";
    }

    // Look up property name by ID
    private function getLocationName(?int $propertyId): string
    {
        if ($propertyId === null) {
            return 'Central Warehouse';
        }

        return DB::table('properties')
            ->where('id', $propertyId)
            ->value('name') ?? "Property #{$propertyId}";
    }

    // Normalize RF display format for readable audit descriptions
    private function formatRfNumber(string $rfNumber): string
    {
        $trimmed = trim($rfNumber);
        if ($trimmed === '') {
            return 'RF N/A';
        }

        $stripped = preg_replace('/^RF\s*[-#]?\s*/i', '', $trimmed);
        return 'RF #' . ($stripped !== '' ? $stripped : $trimmed);
    }

    // Write an audit log row for the current property stock-in action
    private function writeAuditLog(string $actionType, int $recordId, string $description): void
    {
        DB::table('audit_logs')->insert([
            'user_id' => Auth::id(),
            'action_type' => $actionType,
            'table_name' => 'stock_in_logs',
            'record_id' => $recordId,
            'description' => $description,
            'created_at' => now(),
        ]);
    }
}