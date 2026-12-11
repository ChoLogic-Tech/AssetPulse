<?php

namespace App\Http\Controllers;

use App\Models\AssetUnits;
use App\Models\ItemDeployment;
use App\Models\Property_inventory;
use Illuminate\Contracts\Auth\Authenticatable;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

class BorrowController extends Controller
{
    // Toggle flag for future use: set to true to allow software license borrowing.
    private const ALLOW_LICENSE_BORROWING = false;

    private const FULL_ACCESS_ROLES = [
        'super admin',
        'administrator',
    ];

    private const WAREHOUSE_AND_OWN_PROPERTY_ROLES = [
        'system administrator',
    ];

    // Check whether software license borrowing is currently enabled.
    private function isLicenseBorrowingEnabled(): bool
    {
        return self::ALLOW_LICENSE_BORROWING;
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

        $seatSchema = $this->resolveLicenseSeatSchema();
        if ($seatSchema !== null && Schema::hasColumn($seatSchema['table'], 'item_id')) {
            return DB::table($seatSchema['table'])
                ->where('item_id', $itemId)
                ->exists();
        }

        return false;
    }

    // Resolve the software license table and its seat usage/capacity columns if present.
    private function resolveLicenseSeatSchema(): ?array
    {
        $table = Schema::hasTable('software_licenses')
            ? 'software_licenses'
            : (Schema::hasTable('license_keys') ? 'license_keys' : null);

        if ($table === null) {
            return null;
        }

        $usedCol = collect(['seats_used', 'used_seats', 'assigned_seats', 'active_seats'])
            ->first(fn ($col) => Schema::hasColumn($table, $col));
        $totalCol = collect(['seats_total', 'total_seats', 'seats', 'max_seats', 'seat_limit'])
            ->first(fn ($col) => Schema::hasColumn($table, $col));

        return [
            'table' => $table,
            'used_col' => $usedCol,
            'total_col' => $totalCol,
        ];
    }

    // Check if a license record has all seats occupied (e.g. 2/2 seats), even when Active.
    private function isLicenseSeatFull(object $license, ?string $usedCol, ?string $totalCol): bool
    {
        if ($totalCol === null || ! isset($license->{$totalCol}) || $license->{$totalCol} === null) {
            return false;
        }

        $total = (int) $license->{$totalCol};
        if ($total <= 0) {
            return false;
        }

        $used = ($usedCol !== null && isset($license->{$usedCol}) && $license->{$usedCol} !== null)
            ? (int) $license->{$usedCol}
            : 0;

        return $used >= $total;
    }

    // Check if a license record has enough remaining seats for the requested borrow quantity.
    private function hasEnoughLicenseSeats(object $license, int $qty, ?string $usedCol, ?string $totalCol): bool
    {
        if ($this->isLicenseSeatFull($license, $usedCol, $totalCol)) {
            return false;
        }

        if ($totalCol === null || ! isset($license->{$totalCol}) || $license->{$totalCol} === null) {
            return true;
        }

        $total = (int) $license->{$totalCol};
        if ($total <= 0) {
            return true;
        }

        $used = ($usedCol !== null && isset($license->{$usedCol}) && $license->{$usedCol} !== null)
            ? (int) $license->{$usedCol}
            : 0;

        return ($used + max(1, $qty)) <= $total;
    }

    // Validate license borrowing flag and seat occupancy when a license_key_id is supplied.
    private function validateLicenseBorrowLine(int $licenseKeyId, int $qty, string $errorKey): void
    {
        if (! $this->isLicenseBorrowingEnabled()) {
            throw ValidationException::withMessages([
                $errorKey => 'Software license borrowing is currently disabled.',
            ]);
        }

        $seatSchema = $this->resolveLicenseSeatSchema();
        if ($seatSchema === null) {
            return;
        }

        $license = DB::table($seatSchema['table'])
            ->where('id', $licenseKeyId)
            ->lockForUpdate()
            ->first();

        if (! $license || ! $this->hasEnoughLicenseSeats($license, $qty, $seatSchema['used_col'], $seatSchema['total_col'])) {
            throw ValidationException::withMessages([
                $errorKey => 'All seats for this software license are already occupied or insufficient for the requested quantity.',
            ]);
        }
    }

    // Apply the latest audit log actor (and action-specific actors) to deployment/borrow records.
    public static function attachLatestAuditActors(mixed $records): void
    {
        if (empty($records)) {
            return;
        }

        $items = $records instanceof \Illuminate\Contracts\Pagination\Paginator
            ? collect($records->items())
            : collect($records);

        if ($items->isEmpty()) {
            return;
        }

        $recordIds = $items
            ->map(function ($rec) {
                if (is_array($rec)) {
                    return $rec['deployment_id'] ?? $rec['id'] ?? null;
                }
                return $rec->deployment_id ?? $rec->id ?? null;
            })
            ->filter()
            ->unique()
            ->values()
            ->all();

        $latestActors = self::getLatestAuditActors($recordIds);
        $actionActors = self::getActionActorsByRecord($recordIds);

        foreach ($items as $rec) {
            if (is_array($rec)) {
                $recId = (int) ($rec['deployment_id'] ?? $rec['id'] ?? 0);
                $fallback = $rec['processed_by_name'] ?? 'System';
                $latest = $latestActors[$recId] ?? $fallback;
                $byAction = $actionActors[$recId] ?? [];

                $rec['processed_by_name'] = $latest;
                $rec['returned_by_name'] = $byAction['return'] ?? ($rec['returned_by_name'] ?? null);
                $rec['cancelled_by_name'] = $byAction['cancel'] ?? ($rec['cancelled_by_name'] ?? null);
                $rec['approved_by_name'] = $byAction['approve'] ?? ($rec['approved_by_name'] ?? null);
                $rec['deployed_by_name'] = $byAction['approve'] ?? $latest;
            } elseif (is_object($rec)) {
                $recId = (int) ($rec->deployment_id ?? $rec->id ?? 0);
                $fallback = $rec->processed_by_name ?? 'System';
                $latest = $latestActors[$recId] ?? $fallback;
                $byAction = $actionActors[$recId] ?? [];

                $rec->processed_by_name = $latest;
                $rec->returned_by_name = $byAction['return'] ?? ($rec->returned_by_name ?? null);
                $rec->cancelled_by_name = $byAction['cancel'] ?? ($rec->cancelled_by_name ?? null);
                $rec->approved_by_name = $byAction['approve'] ?? ($rec->approved_by_name ?? null);
                $rec->deployed_by_name = $byAction['approve'] ?? $latest;
            }
        }
    }

    // Fetch the latest audit log actor name per item_deployments record ID.
    public static function getLatestAuditActors(array $recordIds): array
    {
        $cleanIds = collect($recordIds)
            ->map(fn ($id) => (int) $id)
            ->filter(fn ($id) => $id > 0)
            ->unique()
            ->values()
            ->all();

        if (empty($cleanIds)) {
            return [];
        }

        $rows = DB::table('audit_logs as al')
            ->leftJoin('users as u', 'u.id', '=', 'al.user_id')
            ->where('al.table_name', 'item_deployments')
            ->whereIn('al.record_id', $cleanIds)
            ->orderByDesc('al.id')
            ->select(
                'al.record_id',
                'u.fname',
                'u.lname',
                'u.email'
            )
            ->get();

        $actorsByRecord = [];
        foreach ($rows as $row) {
            $recId = (int) $row->record_id;
            if (array_key_exists($recId, $actorsByRecord)) {
                continue;
            }

            $name = self::formatAuditUserName($row);
            if ($name !== '') {
                $actorsByRecord[$recId] = $name;
            }
        }

        return $actorsByRecord;
    }

    // Fetch the most recent audit log user per action type (return, cancel, approve/borrow) per record.
    public static function getActionActorsByRecord(array $recordIds): array
    {
        $cleanIds = collect($recordIds)
            ->map(fn ($id) => (int) $id)
            ->filter(fn ($id) => $id > 0)
            ->unique()
            ->values()
            ->all();

        if (empty($cleanIds)) {
            return [];
        }

        $logs = DB::table('audit_logs as al')
            ->leftJoin('users as u', 'u.id', '=', 'al.user_id')
            ->where('al.table_name', 'item_deployments')
            ->whereIn('al.record_id', $cleanIds)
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
            $actorName = self::formatAuditUserName($log);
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
                    || str_contains($haystack, 'borrow')
                    || str_contains($haystack, 'deploy')
                )
            ) {
                $result[$recId]['approve'] = $actorName;
            }
        }

        return $result;
    }

    private static function formatAuditUserName(object $row): string
    {
        $fullName = trim(implode(' ', array_filter([
            $row->fname ?? null,
            $row->lname ?? null,
        ])));

        return $fullName !== '' ? $fullName : trim((string) ($row->email ?? ''));
    }

    // Create a new borrow request in Pending state using only the provided location_id (or null).
    public function store(Request $request)
    {
        $validated = $request->validate([
            'reference_no' => ['required', 'string', 'max:50', 'unique:item_deployments,reference_no'],
            'property_id' => ['nullable', 'integer', 'exists:properties,id'],
            'source_property_id' => ['nullable', 'integer', 'exists:properties,id'],
            'target_property_id' => ['nullable', 'integer', 'exists:properties,id'],
            'location_id' => ['nullable', 'integer', 'exists:locations,id'],
            'assigned_to' => ['required', 'string', 'max:150'],
            'expected_return_date' => ['nullable', 'date'],
            'remarks' => ['required', 'string', 'max:1000'],
            'items' => ['required', 'array', 'min:1'],
            'items.*.item_id' => ['required', 'integer', 'exists:item_masterlist,id'],
            'items.*.asset_unit_id' => ['nullable', 'integer', 'exists:asset_units,id'],
            'items.*.license_key_id' => ['nullable', 'integer'],
            'items.*.quantity' => ['required', 'integer', 'min:1'],
        ]);

        // Block borrowing any licensed item or license key when license borrowing is disabled.
        foreach ($validated['items'] as $index => $line) {
            $lineItemId = ! empty($line['item_id']) ? (int) $line['item_id'] : 0;
            if (! $this->isLicenseBorrowingEnabled() && (! empty($line['license_key_id']) || $this->isLicensedMasterItem($lineItemId))) {
                return back()->withErrors([
                    "items.$index.item_id" => 'Licensed items cannot be borrowed.',
                ]);
            }
        }

        $user = $request->user() ?? Auth::user();

        // Borrowing property (requestor) vs. lending property (source holding the item/unit).
        $borrowingPropertyId = isset($validated['property_id'])
            ? (int) $validated['property_id']
            : (isset($validated['target_property_id']) ? (int) $validated['target_property_id'] : null);

        $lendingPropertyId = isset($validated['source_property_id'])
            ? (int) $validated['source_property_id']
            : null;

        if ($lendingPropertyId === null) {
            return back()->withErrors([
                'source_property_id' => 'Please select a target property to borrow from.',
            ]);
        }

        if ($borrowingPropertyId !== null && $borrowingPropertyId === $lendingPropertyId) {
            return back()->withErrors([
                'source_property_id' => 'Target property must be different from your source property.',
            ]);
        }

        // Verify the user can submit borrow requests for the borrowing property.
        if ($errorResponse = $this->authorizePropertyScope($user, $borrowingPropertyId ?? $lendingPropertyId)) {
            return $errorResponse;
        }

        // Keep location_id null unless explicitly supplied.
        $locationId = ! empty($validated['location_id'])
            ? (int) $validated['location_id']
            : null;

        DB::transaction(function () use ($validated, $user, $borrowingPropertyId, $lendingPropertyId, $locationId) {
            // Lock and verify stock, license seat availability, or serialized unit availability on the lending property.
            foreach ($validated['items'] as $index => $line) {
                $qty = (int) $line['quantity'];
                $itemId = (int) $line['item_id'];
                $assetUnitId = ! empty($line['asset_unit_id']) ? (int) $line['asset_unit_id'] : null;
                $licenseKeyId = ! empty($line['license_key_id']) ? (int) $line['license_key_id'] : null;

                if (! $this->isLicenseBorrowingEnabled() && ($licenseKeyId !== null || $this->isLicensedMasterItem($itemId))) {
                    throw ValidationException::withMessages([
                        "items.$index.item_id" => 'Licensed items cannot be borrowed.',
                    ]);
                }

                if ($licenseKeyId !== null) {
                    $this->validateLicenseBorrowLine($licenseKeyId, $qty, "items.$index.license_key_id");
                }

                if ($assetUnitId !== null) {
                    $unit = AssetUnits::where('id', $assetUnitId)
                        ->lockForUpdate()
                        ->first();

                    if (! $unit || (int) $unit->property_id !== $lendingPropertyId) {
                        throw ValidationException::withMessages([
                            "items.$index.asset_unit_id" => 'Selected serial unit does not belong to the target lending property.',
                        ]);
                    }

                    if (! in_array($unit->status, ['Available', 'In Property', 'In Property (Available)'], true) || ! empty($unit->location_id)) {
                        throw ValidationException::withMessages([
                            "items.$index.asset_unit_id" => 'Selected serial unit is not available to borrow.',
                        ]);
                    }

                    $hasPending = DB::table('item_deployment_items as idi')
                        ->join('item_deployments as idp', 'idi.deployment_id', '=', 'idp.id')
                        ->where('idi.asset_unit_id', $assetUnitId)
                        ->where('idp.status', 'Pending')
                        ->exists();

                    if ($hasPending) {
                        throw ValidationException::withMessages([
                            "items.$index.asset_unit_id" => 'Selected serial unit already has a pending transaction.',
                        ]);
                    }
                } else {
                    $propStock = Property_inventory::where('property_id', $lendingPropertyId)
                        ->where('item_id', $itemId)
                        ->lockForUpdate()
                        ->first();

                    if (! $propStock || (int) $propStock->qty < $qty) {
                        throw ValidationException::withMessages([
                            "items.$index.quantity" => 'Insufficient stock in the target lending property.',
                        ]);
                    }
                }
            }

            $lendingPropertyName = $this->resolvePropertyName($lendingPropertyId);
            $borrowingPropertyName = $borrowingPropertyId !== null
                ? $this->resolvePropertyName($borrowingPropertyId)
                : null;
            $locationName = $this->resolveLocationName($locationId);

            // Build readable remarks for item history.
            $combinedRemarks = $this->buildBorrowRemarks(
                userRemarks: $validated['remarks'] ?? null
            );

            // Store property_id as the lending property so ownership and return target remain clear.
            $borrowRecord = ItemDeployment::create([
                'reference_no' => $validated['reference_no'],
                'property_id' => $lendingPropertyId,
                'location_id' => $locationId,
                'assigned_to' => trim($validated['assigned_to']),
                'deployed_by' => $user?->id,
                'record_type' => 'Borrowing',
                'status' => 'Pending',
                'expected_return_date' => $validated['expected_return_date'] ?? null,
                'remarks' => $combinedRemarks !== '' ? $combinedRemarks : null,
            ]);

            foreach ($validated['items'] as $line) {
                $borrowRecord->items()->create([
                    'item_id' => (int) $line['item_id'],
                    'asset_unit_id' => ! empty($line['asset_unit_id']) ? (int) $line['asset_unit_id'] : null,
                    'quantity' => (int) $line['quantity'],
                    'returned_qty' => 0,
                ]);
            }

            $borrowerName = $borrowRecord->assigned_to ?: 'an unassigned borrower';
            $destinationText = $borrowingPropertyName
                ? " for {$borrowerName} at {$borrowingPropertyName} ({$locationName})"
                : " for {$borrowerName} at {$locationName}";
            $itemsSummary = $this->formatLineItemsSummary($validated['items']);

            $this->writeAuditLog(
                actionType: 'Borrowing Requested',
                recordId: (int) $borrowRecord->id,
                description: sprintf(
                    'Requested borrowing %s from %s%s: %s',
                    $borrowRecord->reference_no,
                    $lendingPropertyName,
                    $destinationText,
                    $itemsSummary
                ),
                userId: $user?->id
            );
        });

        return redirect()->back()->with('success', 'Borrow request submitted successfully.');
    }

    // Approve or update a borrow record and sync unit/stock state.
    public function update(Request $request, ItemDeployment $borrowing)
    {
        if ($borrowing->record_type !== 'Borrowing') {
            abort(404);
        }

        $validated = $request->validate([
            'status' => ['required', Rule::in(['Pending', 'Approved', 'Borrowed', 'Partially Returned', 'Returned', 'Cancelled'])],
            'line_item_id' => ['nullable', 'integer', 'exists:item_deployment_items,id'],
            'approve_qty' => ['nullable', 'integer', 'min:1'],
            'location_id' => ['nullable', 'integer', 'exists:locations,id'],
            'assigned_to' => ['nullable', 'string', 'max:150'],
            'expected_return_date' => ['nullable', 'date'],
            'remarks' => ['nullable', 'string'],
        ]);

        $borrowing->loadMissing(['deployedBy', 'location', 'items']);
        $user = $request->user() ?? Auth::user();
        $lendingPropertyId = $borrowing->property_id !== null ? (int) $borrowing->property_id : null;
        $requestorPropertyId = $this->resolveRequestorPropertyId($borrowing, $lendingPropertyId);

        // Allow requestor property to cancel pending or unreturned items, or update active location.
        $isRequestorAction = $requestorPropertyId !== null
            && in_array((string) $validated['status'], ['Cancelled', 'Approved', 'Borrowed', 'Partially Returned'], true);

        $authorized = ! $user
            || $this->hasFullPropertyAccess($user)
            || ($lendingPropertyId !== null && $user->property_id !== null && (int) $user->property_id === $lendingPropertyId)
            || ($isRequestorAction && $user->property_id !== null && (int) $user->property_id === $requestorPropertyId)
            || ($lendingPropertyId === null && $this->canUseWarehouseAndOwnProperty($user));

        if (! $authorized) {
            return back()->withErrors([
                'property_id' => 'You can only manage borrowings for your assigned property.',
            ]);
        }

        DB::transaction(function () use ($borrowing, $validated, $lendingPropertyId, $requestorPropertyId, $user) {
            $borrowing->load('items');
            $oldStatus = (string) $borrowing->status;
            $nextStatus = (string) $validated['status'];
            $oldLocationId = $borrowing->location_id !== null ? (int) $borrowing->location_id : null;
            $targetLineId = ! empty($validated['line_item_id']) ? (int) $validated['line_item_id'] : null;
            $hasLineStatusColumn = Schema::hasColumn('item_deployment_items', 'status');

            if ($nextStatus === 'Deployed') {
                $nextStatus = 'Borrowed';
            }

            $nextLocationId = array_key_exists('location_id', $validated) && $validated['location_id'] !== null
                ? (int) $validated['location_id']
                : $oldLocationId;

            $isApproving = in_array($nextStatus, ['Approved', 'Borrowed'], true);
            $lendingPropertyName = $this->resolvePropertyName($lendingPropertyId);
            $oldLocationName = $this->resolveLocationName($oldLocationId);
            $nextLocationName = $this->resolveLocationName($nextLocationId);
            $recordStatusToSave = $nextStatus === 'Approved' ? 'Borrowed' : $nextStatus;

            // Strictly scope to the targeted line item when line_item_id is sent.
            $targetLines = $targetLineId !== null
                ? $borrowing->items->filter(fn ($line) => (int) $line->id === $targetLineId)->values()
                : $borrowing->items;

            $activeCustodyPropertyId = $requestorPropertyId ?? $lendingPropertyId;
            $borrowedUnitStatus = $nextLocationId !== null ? 'Borrowed (In Use)' : 'Borrowed';

            if ($isApproving) {
                foreach ($targetLines as $index => $line) {
                    $lineCurrentStatus = $hasLineStatusColumn
                        ? (string) ($line->status ?? 'Pending')
                        : $oldStatus;

                    if ($hasLineStatusColumn && in_array($lineCurrentStatus, ['Approved', 'Borrowed', 'Partially Returned', 'Returned', 'Cancelled'], true)) {
                        continue;
                    }

                    $requestedQty = (int) $line->quantity;
                    $approvedQty = isset($validated['approve_qty'])
                        ? min($requestedQty, max(1, (int) $validated['approve_qty']))
                        : $requestedQty;
                    $itemId = (int) $line->item_id;
                    $assetUnitId = ! empty($line->asset_unit_id) ? (int) $line->asset_unit_id : null;

                    if ($lendingPropertyId !== null) {
                        $propStock = Property_inventory::where('property_id', $lendingPropertyId)
                            ->where('item_id', $itemId)
                            ->lockForUpdate()
                            ->first();

                        if (! $propStock || (int) $propStock->qty < $approvedQty) {
                            throw ValidationException::withMessages([
                                "items.$index.quantity" => 'Insufficient stock in lending property to fulfill borrow request.',
                            ]);
                        }

                        $propStock->update([
                            'qty' => (int) $propStock->qty - $approvedQty,
                            'last_updated' => now(),
                        ]);
                    }

                    if ($assetUnitId !== null) {
                        $unit = AssetUnits::where('id', $assetUnitId)
                            ->lockForUpdate()
                            ->first();

                        if (! $unit) {
                            throw ValidationException::withMessages([
                                "items.$index.asset_unit_id" => 'Serialized asset unit not found.',
                            ]);
                        }

                        $unit->update([
                            'property_id' => $activeCustodyPropertyId,
                            'location_id' => $nextLocationId,
                            'status' => $borrowedUnitStatus,
                        ]);
                    }

                    if ($assetUnitId === null && $approvedQty < $requestedQty) {
                        $remainingPendingQty = $requestedQty - $approvedQty;
                        $line->quantity = $approvedQty;
                        if ($hasLineStatusColumn) {
                            $line->status = $recordStatusToSave;
                        }
                        $line->save();

                        $newLinePayload = [
                            'item_id' => $line->item_id,
                            'asset_unit_id' => null,
                            'quantity' => $remainingPendingQty,
                            'returned_qty' => 0,
                        ];
                        if ($hasLineStatusColumn) {
                            $newLinePayload['status'] = 'Pending';
                        }
                        $borrowing->items()->create($newLinePayload);
                    } elseif ($hasLineStatusColumn) {
                        // Assign directly so status persists even if not listed in model $fillable.
                        $line->status = $recordStatusToSave;
                        $line->save();
                    }
                }
            } elseif (in_array($recordStatusToSave, ['Approved', 'Borrowed', 'Partially Returned'], true) && $oldLocationId !== $nextLocationId) {
                foreach ($targetLines as $line) {
                    if (empty($line->asset_unit_id) || (int) $line->returned_qty >= (int) $line->quantity) {
                        continue;
                    }

                    $unit = AssetUnits::where('id', $line->asset_unit_id)
                        ->lockForUpdate()
                        ->first();

                    if ($unit) {
                        $unit->update([
                            'property_id' => $activeCustodyPropertyId,
                            'location_id' => $nextLocationId,
                            'status' => $borrowedUnitStatus,
                        ]);
                    }
                }
            }

            if ($recordStatusToSave === 'Cancelled') {
                foreach ($targetLines as $line) {
                    $lineOldStatus = $hasLineStatusColumn
                        ? (string) ($line->status ?? $oldStatus)
                        : $oldStatus;
                    $wasLineActive = $hasLineStatusColumn
                        ? in_array($lineOldStatus, ['Approved', 'Borrowed', 'Partially Returned'], true)
                        : ($oldStatus === 'Pending');
                    $unreturnedQty = max(0, (int) $line->quantity - (int) $line->returned_qty);

                    if ($wasLineActive && $unreturnedQty > 0 && $lendingPropertyId !== null) {
                        $propStock = Property_inventory::where('property_id', $lendingPropertyId)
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

                    if ($wasLineActive && ! empty($line->asset_unit_id) && (int) $line->returned_qty < (int) $line->quantity) {
                        AssetUnits::where('id', $line->asset_unit_id)->update([
                            'property_id' => $lendingPropertyId,
                            'location_id' => null,
                            'status' => $lendingPropertyId !== null ? 'In Property' : 'Available',
                        ]);
                    }

                    if ($hasLineStatusColumn) {
                        // Assign directly so Cancelled persists even if not listed in model $fillable.
                        $line->status = 'Cancelled';
                        $line->save();
                    }
                }
            }

            // Derive header status when item_deployment_items.status exists; otherwise use record status.
            $borrowing->refresh()->load('items');
            $headerStatusToSave = $recordStatusToSave;
            if ($hasLineStatusColumn && $borrowing->items->isNotEmpty()) {
                $statuses = $borrowing->items->map(fn ($l) => (string) ($l->status ?? 'Pending'));
                $allCancelled = $statuses->every(fn ($s) => $s === 'Cancelled');
                $anyActive = $statuses->contains(fn ($s) => in_array($s, ['Approved', 'Borrowed', 'Partially Returned', 'Returned'], true));

                if ($allCancelled) {
                    $headerStatusToSave = 'Cancelled';
                } elseif ($anyActive) {
                    $headerStatusToSave = 'Borrowed';
                } else {
                    $headerStatusToSave = 'Pending';
                }
            }

            $borrowing->update([
                'status' => $headerStatusToSave,
                'location_id' => $nextLocationId,
                'assigned_to' => $validated['assigned_to'] ?? $borrowing->assigned_to,
                'expected_return_date' => $validated['expected_return_date'] ?? $borrowing->expected_return_date,
                'remarks' => $validated['remarks'] ?? $borrowing->remarks,
            ]);

            $statusChanged = $oldStatus !== $headerStatusToSave || $targetLineId !== null;
            $locationChanged = $oldLocationId !== $nextLocationId;

            $actionType = $isApproving
                ? 'Borrowing Approved'
                : ($recordStatusToSave === 'Cancelled' ? 'Borrowing Cancelled' : 'Borrowing Updated');

            $summarySource = $targetLineId !== null ? $targetLines : $borrowing->items;
            $itemsSummary = $this->formatLineItemsSummary(
                $summarySource
                    ->map(fn ($line) => [
                        'item_id' => $line->item_id,
                        'asset_unit_id' => $line->asset_unit_id,
                        'quantity' => $line->quantity,
                    ])
                    ->all()
            );

            if ($statusChanged && $locationChanged) {
                $description = sprintf(
                    'Changed borrowing %s at %s from %s to %s and moved location from %s to %s: %s',
                    $borrowing->reference_no,
                    $lendingPropertyName,
                    $oldStatus,
                    $recordStatusToSave,
                    $oldLocationName,
                    $nextLocationName,
                    $itemsSummary
                );
            } elseif ($statusChanged) {
                $description = sprintf(
                    'Changed borrowing %s at %s from %s to %s: %s',
                    $borrowing->reference_no,
                    $lendingPropertyName,
                    $oldStatus,
                    $recordStatusToSave,
                    $itemsSummary
                );
            } elseif ($locationChanged) {
                $description = sprintf(
                    'Moved borrowing %s at %s from %s to %s: %s',
                    $borrowing->reference_no,
                    $lendingPropertyName,
                    $oldLocationName,
                    $nextLocationName,
                    $itemsSummary
                );
            } else {
                $description = sprintf(
                    'Updated borrowing %s at %s: %s',
                    $borrowing->reference_no,
                    $lendingPropertyName,
                    $itemsSummary
                );
            }

            $this->writeAuditLog(
                actionType: $actionType,
                recordId: (int) $borrowing->id,
                description: $description,
                userId: $user?->id
            );
        });

        return redirect()->back()->with('success', 'Borrowing updated successfully.');
    }

    // Process full or partial returns and restore stock and unit custody.
    public function returnItems(Request $request, ItemDeployment $borrowing)
    {
        if ($borrowing->record_type !== 'Borrowing') {
            abort(404);
        }

        $validated = $request->validate([
            'returned_at' => ['nullable', 'date'],
            'items' => ['required', 'array', 'min:1'],
            'items.*.id' => ['required', 'integer', 'exists:item_deployment_items,id'],
            'items.*.return_qty' => ['required', 'integer', 'min:1'],
        ]);

        $borrowing->loadMissing(['deployedBy', 'location', 'items']);
        $user = $request->user() ?? Auth::user();
        $lendingPropertyId = $borrowing->property_id !== null ? (int) $borrowing->property_id : null;
        $requestorPropertyId = $this->resolveRequestorPropertyId($borrowing, $lendingPropertyId);

        // Allow both lending and requestor property users (plus full-access roles) to process returns.
        $authorized = ! $user
            || $this->hasFullPropertyAccess($user)
            || ($lendingPropertyId !== null && $user->property_id !== null && (int) $user->property_id === $lendingPropertyId)
            || ($requestorPropertyId !== null && $user->property_id !== null && (int) $user->property_id === $requestorPropertyId)
            || ($lendingPropertyId === null && $this->canUseWarehouseAndOwnProperty($user));

        if (! $authorized) {
            return back()->withErrors([
                'property_id' => 'You can only manage borrowings for your assigned property.',
            ]);
        }

        DB::transaction(function () use ($validated, $borrowing, $lendingPropertyId, $user) {
            $borrowing->load('items');
            $itemsById = $borrowing->items->keyBy('id');
            $hasLineStatusColumn = Schema::hasColumn('item_deployment_items', 'status');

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

                if ($lendingPropertyId !== null) {
                    $propStock = Property_inventory::where('property_id', $lendingPropertyId)
                        ->where('item_id', $line->item_id)
                        ->lockForUpdate()
                        ->first();

                    if ($propStock) {
                        $propStock->update([
                            'qty' => (int) ($propStock->qty ?? 0) + $returnQty,
                            'last_updated' => now(),
                        ]);
                    } else {
                        Property_inventory::create([
                            'property_id' => $lendingPropertyId,
                            'item_id' => $line->item_id,
                            'qty' => $returnQty,
                            'last_updated' => now(),
                        ]);
                    }
                }

                if (! empty($line->asset_unit_id) && (int) $line->returned_qty >= (int) $line->quantity) {
                    AssetUnits::where('id', $line->asset_unit_id)->update([
                        'property_id' => $lendingPropertyId,
                        'location_id' => null,
                        'status' => $lendingPropertyId !== null ? 'In Property' : 'Available',
                    ]);
                }

                if ($hasLineStatusColumn) {
                    // Assign directly so Returned / Partially Returned persists even if not in $fillable.
                    $line->status = (int) $line->returned_qty >= (int) $line->quantity
                        ? 'Returned'
                        : 'Partially Returned';
                    $line->save();
                }
            }

            $borrowing->refresh()->load('items');
            $allReturned = $borrowing->items->every(
                fn ($line) => (int) $line->returned_qty >= (int) $line->quantity
            );
            $anyReturned = $borrowing->items->some(
                fn ($line) => (int) $line->returned_qty > 0
            );

            $borrowing->update([
                'status' => $allReturned
                    ? 'Returned'
                    : ($anyReturned ? 'Partially Returned' : $borrowing->status),
                'returned_at' => $allReturned
                    ? ($validated['returned_at'] ?? now())
                    : $borrowing->returned_at,
            ]);

            $lendingPropertyName = $this->resolvePropertyName($lendingPropertyId);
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

            $this->writeAuditLog(
                actionType: 'Borrowed Item Returned',
                recordId: (int) $borrowing->id,
                description: sprintf(
                    'Returned %s to %s for borrowing %s, now %s',
                    $returnedLinesSummary,
                    $lendingPropertyName,
                    $borrowing->reference_no,
                    $borrowing->status
                ),
                userId: $user?->id
            );
        });

        return redirect()->back()->with('success', 'Borrowed item return processed successfully.');
    }

    // Delete a borrow record and restore stock or custody if items were active.
    public function destroy(ItemDeployment $borrowing)
    {
        if ($borrowing->record_type !== 'Borrowing') {
            abort(404);
        }

        $borrowing->loadMissing(['deployedBy', 'location', 'items']);
        $user = Auth::user();
        $lendingPropertyId = $borrowing->property_id !== null ? (int) $borrowing->property_id : null;
        $requestorPropertyId = $this->resolveRequestorPropertyId($borrowing, $lendingPropertyId);

        $isPendingByRequestor = (string) $borrowing->status === 'Pending' && $requestorPropertyId !== null;
        $authorized = ! $user
            || $this->hasFullPropertyAccess($user)
            || ($lendingPropertyId !== null && $user->property_id !== null && (int) $user->property_id === $lendingPropertyId)
            || ($isPendingByRequestor && $user->property_id !== null && (int) $user->property_id === $requestorPropertyId)
            || ($lendingPropertyId === null && $this->canUseWarehouseAndOwnProperty($user));

        if (! $authorized) {
            return back()->withErrors([
                'property_id' => 'You can only manage borrowings for your assigned property.',
            ]);
        }

        DB::transaction(function () use ($borrowing, $lendingPropertyId, $user) {
            $borrowing->load('items');
            $recordId = (int) $borrowing->id;
            $refNo = (string) $borrowing->reference_no;
            $lendingPropertyName = $this->resolvePropertyName($lendingPropertyId);
            $wasBorrowed = in_array((string) $borrowing->status, ['Approved', 'Borrowed', 'Partially Returned'], true);
            $itemsSummary = $this->formatLineItemsSummary(
                $borrowing->items
                    ->map(fn ($line) => [
                        'item_id' => $line->item_id,
                        'asset_unit_id' => $line->asset_unit_id,
                        'quantity' => $line->quantity,
                    ])
                    ->all()
            );

            foreach ($borrowing->items as $line) {
                $unreturnedQty = max(0, (int) $line->quantity - (int) $line->returned_qty);

                if ($wasBorrowed && $unreturnedQty > 0 && $lendingPropertyId !== null) {
                    $propStock = Property_inventory::where('property_id', $lendingPropertyId)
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

                if ($wasBorrowed && ! empty($line->asset_unit_id)) {
                    AssetUnits::where('id', $line->asset_unit_id)->update([
                        'property_id' => $lendingPropertyId,
                        'location_id' => null,
                        'status' => $lendingPropertyId !== null ? 'In Property' : 'Available',
                    ]);
                }
            }

            $borrowing->delete();

            $this->writeAuditLog(
                actionType: 'Borrowing Deleted',
                recordId: $recordId,
                description: sprintf('Deleted borrowing %s at %s: %s', $refNo, $lendingPropertyName, $itemsSummary),
                userId: $user?->id
            );
        });

        return redirect()->back()->with('success', 'Borrowing record deleted successfully.');
    }

    // Clean user-entered remarks without prepending "Borrowed from ... for ... Notes:".
    private function buildBorrowRemarks(?string $userRemarks): string
    {
        $raw = (string) ($userRemarks ?? '');

        $cleaned = preg_replace(
            '/^\s*Borrowed\s+from\s+.+?(?:\s+for\s+.+?)?\.\s*Notes:\s*/i',
            '',
            trim($raw)
        );
        $cleaned = preg_replace('/\s*\[From\s+.+?\]\s*/i', ' ', (string) $cleaned);
        $cleaned = preg_replace('/\s*\[req_prop:\d+\]\s*/i', ' ', (string) $cleaned);
        $cleaned = preg_replace('/\s*\(Borrowed\s+from\s+.+?\)\.?\s*/i', ' ', (string) $cleaned);
        $cleaned = preg_replace('/\s+/', ' ', trim((string) $cleaned));

        return (string) $cleaned;
    }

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

    private function resolveRequestorPropertyId(ItemDeployment $borrowing, ?int $lendingPropertyId): ?int
    {
        $fromRemarks = $this->extractRequestorPropertyId((string) ($borrowing->remarks ?? ''));
        if ($fromRemarks !== null) {
            return $fromRemarks;
        }

        if ($borrowing->location?->property_id !== null) {
            $locPropId = (int) $borrowing->location->property_id;
            if ($locPropId !== $lendingPropertyId) {
                return $locPropId;
            }
        }

        if ($borrowing->deployedBy?->property_id !== null) {
            $creatorPropId = (int) $borrowing->deployedBy->property_id;
            if ($creatorPropId !== $lendingPropertyId) {
                return $creatorPropId;
            }
        }

        // Fall back to custody property on attached serialized units when different from lending property.
        $unitIds = $borrowing->relationLoaded('items')
            ? $borrowing->items->pluck('asset_unit_id')->filter()->unique()->values()->all()
            : [];

        if (! empty($unitIds)) {
            $custodyPropId = DB::table('asset_units')
                ->whereIn('id', $unitIds)
                ->whereNotNull('property_id')
                ->where('property_id', '!=', $lendingPropertyId)
                ->value('property_id');

            if ($custodyPropId !== null) {
                return (int) $custodyPropId;
            }
        }

        return null;
    }

    private function extractRequestorPropertyId(string $remarks): ?int
    {
        if (preg_match('/\[req_prop:(\d+)\]/i', $remarks, $matches)) {
            return (int) $matches[1];
        }

        if (preg_match('/Borrowing Property ID:\s*(\d+)/i', $remarks, $matches)) {
            return (int) $matches[1];
        }

        if (preg_match('/Borrowed\s+from\s+.+?\s+for\s+([^.]+?)\.(?:\s+Notes:|$)/i', $remarks, $matches)) {
            $targetName = trim($matches[1]);
            $id = DB::table('properties')
                ->whereRaw('LOWER(TRIM(name)) = ?', [mb_strtolower($targetName)])
                ->value('id');
            if ($id !== null) {
                return (int) $id;
            }
        }

        if (preg_match('/\[From\s+.+?\s+to\s+([^\]]+)\]/i', $remarks, $matches)) {
            $targetName = trim(preg_replace('/\(Borrowing Property ID:\s*\d+\)/i', '', $matches[1]));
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