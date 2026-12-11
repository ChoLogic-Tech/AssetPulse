<?php

namespace App\Http\Controllers;

use App\Models\ItemMasterlist;
use App\Models\Property;
use App\Models\SoftwareLicense;
use App\Models\Supplier;
use Carbon\Carbon;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Inertia\Inertia;
use Inertia\Response;

class SoftwareLicenseController extends Controller
{
    // Loads software subscriptions and dropdown options for the create/edit modal
    public function index(): Response
    {
        $licenses = SoftwareLicense::query()
            ->leftJoin('item_masterlist as im', 'software_licenses.item_id', '=', 'im.id')
            ->leftJoin('sku as s', 'im.sku_id', '=', 's.id')
            ->with(['property:id,name', 'supplier:id,name'])
            ->select([
                'software_licenses.*',
                'im.item_name as item_name',
                's.sku_code as item_sku',
            ])
            ->orderByDesc('software_licenses.id')
            ->get()
            ->map(function (SoftwareLicense $license) {
                return [
                    'id' => $license->id,
                    'item_id' => $license->item_id,
                    'item_name' => $license->item_name,
                    'item_sku' => $license->item_sku,
                    'supplier_id' => $license->supplier_id,
                    'supplier_name' => $license->supplier?->name,
                    'property_id' => $license->property_id,
                    'property_name' => $license->property?->name,
                    'software_name' => $license->software_name,
                    'license_key' => $license->license_key,
                    'license_type' => $license->license_type,
                    'billing_cycle' => $license->billing_cycle,
                    'seats_total' => $license->seats_total,
                    'seats_used' => $license->seats_used,
                    'start_date' => $license->start_date?->format('Y-m-d'),
                    'renewal_date' => $license->renewal_date?->format('Y-m-d'),
                    'status' => $license->status,
                    'notes' => $license->notes,
                ];
            });

        $items = ItemMasterlist::query()
            ->leftJoin('sku as s', 'item_masterlist.sku_id', '=', 's.id')
            ->select([
                'item_masterlist.id',
                'item_masterlist.sku_id',
                'item_masterlist.item_name',
                's.sku_code as sku_code',
                's.sku_code as sku',
            ])
            ->orderBy('item_masterlist.item_name')
            ->get();

        return Inertia::render('MasterData/SoftwareLicenses', [
            'softwareLicenses' => $licenses,
            'items' => $items,
            'properties' => Property::query()->select('id', 'name')->orderBy('name')->get(),
            'suppliers' => Supplier::query()->select('id', 'name')->orderBy('name')->get(),
        ]);
    }

    // Validates and creates a multi-seat software subscription and records a readable audit log
    public function store(Request $request): RedirectResponse
    {
        $validated = $request->validate([
            'item_id' => ['nullable', 'integer', 'exists:item_masterlist,id'],
            'supplier_id' => ['nullable', 'integer', 'exists:suppliers,id'],
            'property_id' => ['nullable', 'integer', 'exists:properties,id'],
            'software_name' => ['required', 'string', 'max:150'],
            'license_key' => ['nullable', 'string', 'max:255'],
            'license_type' => ['required', 'string', 'max:50'],
            'billing_cycle' => ['nullable', 'string', 'max:30'],
            'seats_total' => ['required', 'integer', 'min:1'],
            'seats_used' => ['required', 'integer', 'min:0', 'lte:seats_total'],
            'start_date' => ['nullable', 'date'],
            'renewal_date' => ['nullable', 'date', 'after_or_equal:start_date'],
            'status' => ['required', 'string', 'max:30'],
            'notes' => ['nullable', 'string'],
        ]);

        $validated['status'] = $this->resolveEffectiveStatus(
            status: (string) ($validated['status'] ?? 'Active'),
            renewalDate: $validated['renewal_date'] ?? null
        );

        DB::transaction(function () use ($validated) {
            $license = SoftwareLicense::create($validated);

            $softwareName = trim((string) $license->software_name);
            $renewalDateStr = $license->renewal_date?->format('Y-m-d');
            $renewalText = $license->renewal_date
                ? 'renewal date ' . Carbon::parse($license->renewal_date)->format('M j, Y')
                : 'no renewal date set';

            $this->writeAuditLog(
                actionType: 'LICENSE_CREATE',
                recordId: (int) $license->id,
                description: sprintf(
                    'Created %s with %d of %d seats used, %s, and status %s',
                    $softwareName,
                    (int) $license->seats_used,
                    (int) $license->seats_total,
                    $renewalText,
                    (string) $license->status
                ),
                tag: $this->resolveLicenseTag(
                    status: (string) $license->status,
                    renewalDate: $renewalDateStr,
                    renewalUpdated: false
                )
            );
        });

        return redirect()->back();
    }

    // Validates and updates an existing software subscription and records readable changes
    public function update(Request $request, int $id): RedirectResponse
    {
        $license = SoftwareLicense::findOrFail($id);

        $validated = $request->validate([
            'item_id' => ['nullable', 'integer', 'exists:item_masterlist,id'],
            'supplier_id' => ['nullable', 'integer', 'exists:suppliers,id'],
            'property_id' => ['nullable', 'integer', 'exists:properties,id'],
            'software_name' => ['required', 'string', 'max:150'],
            'license_key' => ['nullable', 'string', 'max:255'],
            'license_type' => ['required', 'string', 'max:50'],
            'billing_cycle' => ['nullable', 'string', 'max:30'],
            'seats_total' => ['required', 'integer', 'min:1'],
            'seats_used' => ['required', 'integer', 'min:0', 'lte:seats_total'],
            'start_date' => ['nullable', 'date'],
            'renewal_date' => ['nullable', 'date', 'after_or_equal:start_date'],
            'status' => ['required', 'string', 'max:30'],
            'notes' => ['nullable', 'string'],
        ]);

        $validated['status'] = $this->resolveEffectiveStatus(
            status: (string) ($validated['status'] ?? 'Active'),
            renewalDate: $validated['renewal_date'] ?? null
        );

        DB::transaction(function () use ($license, $validated) {
            $oldName = (string) $license->software_name;
            $oldKey = (string) ($license->license_key ?? '');
            $oldType = (string) $license->license_type;
            $oldCycle = (string) ($license->billing_cycle ?? '');
            $oldSeatsUsed = (int) $license->seats_used;
            $oldSeatsTotal = (int) $license->seats_total;
            $oldStartDate = $license->start_date?->format('Y-m-d') ?? '';
            $oldRenewalDate = $license->renewal_date?->format('Y-m-d') ?? '';
            $oldStatus = (string) $license->status;
            $oldItemId = (string) ($license->item_id ?? '');
            $oldPropertyId = (string) ($license->property_id ?? '');
            $oldSupplierId = (string) ($license->supplier_id ?? '');
            $oldNotes = (string) ($license->notes ?? '');

            $license->update($validated);

            $newName = trim((string) $license->software_name);
            $newKey = (string) ($license->license_key ?? '');
            $newType = (string) $license->license_type;
            $newCycle = (string) ($license->billing_cycle ?? '');
            $newSeatsUsed = (int) $license->seats_used;
            $newSeatsTotal = (int) $license->seats_total;
            $newStartDate = $license->start_date?->format('Y-m-d') ?? '';
            $newRenewalDate = $license->renewal_date?->format('Y-m-d') ?? '';
            $newStatus = (string) $license->status;
            $newItemId = (string) ($license->item_id ?? '');
            $newPropertyId = (string) ($license->property_id ?? '');
            $newSupplierId = (string) ($license->supplier_id ?? '');
            $newNotes = (string) ($license->notes ?? '');

            $changes = [];
            $renewalUpdated = false;

            if ($oldName !== $newName) {
                $changes[] = sprintf('software name from %s to %s', $oldName, $newName);
            }
            if ($oldStatus !== $newStatus) {
                $changes[] = sprintf('status from %s to %s', $oldStatus, $newStatus);
            }
            if ($oldType !== $newType) {
                $changes[] = sprintf('license type from %s to %s', $oldType, $newType);
            }
            if ($oldCycle !== $newCycle) {
                $changes[] = sprintf(
                    'billing cycle from %s to %s',
                    $oldCycle !== '' ? $oldCycle : 'none',
                    $newCycle !== '' ? $newCycle : 'none'
                );
            }
            if ($oldKey !== $newKey) {
                $changes[] = sprintf(
                    'license key from %s to %s',
                    $oldKey !== '' ? $oldKey : 'none',
                    $newKey !== '' ? $newKey : 'none'
                );
            }
            if ($oldSeatsUsed !== $newSeatsUsed || $oldSeatsTotal !== $newSeatsTotal) {
                $changes[] = sprintf(
                    'seats from %d of %d to %d of %d',
                    $oldSeatsUsed,
                    $oldSeatsTotal,
                    $newSeatsUsed,
                    $newSeatsTotal
                );
            }
            if ($oldStartDate !== $newStartDate) {
                $changes[] = sprintf(
                    'start date from %s to %s',
                    $oldStartDate !== '' ? Carbon::parse($oldStartDate)->format('M j, Y') : 'none',
                    $newStartDate !== '' ? Carbon::parse($newStartDate)->format('M j, Y') : 'none'
                );
            }
            if ($oldRenewalDate !== $newRenewalDate) {
                $renewalUpdated = true;
                $changes[] = sprintf(
                    'renewal date from %s to %s',
                    $oldRenewalDate !== '' ? Carbon::parse($oldRenewalDate)->format('M j, Y') : 'none',
                    $newRenewalDate !== '' ? Carbon::parse($newRenewalDate)->format('M j, Y') : 'none'
                );
            }
            if ($oldItemId !== $newItemId) {
                $newItemName = $license->item_id
                    ? (ItemMasterlist::find($license->item_id)?->item_name ?? "item {$license->item_id}")
                    : 'none';
                $changes[] = sprintf('catalog item to %s', $newItemName);
            }
            if ($oldPropertyId !== $newPropertyId) {
                $newPropertyName = $license->property_id
                    ? (Property::find($license->property_id)?->name ?? "property {$license->property_id}")
                    : 'all or shared';
                $changes[] = sprintf('property to %s', $newPropertyName);
            }
            if ($oldSupplierId !== $newSupplierId) {
                $newSupplierName = $license->supplier_id
                    ? (Supplier::find($license->supplier_id)?->name ?? "supplier {$license->supplier_id}")
                    : 'none';
                $changes[] = sprintf('supplier to %s', $newSupplierName);
            }
            if ($oldNotes !== $newNotes) {
                $changes[] = 'notes';
            }

            $summary = count($changes) > 0
                ? sprintf('%s updated %s', $newName, $this->joinPhrases($changes))
                : sprintf('%s updated with no field changes', $newName);

            $tag = $this->resolveLicenseTag(
                status: $newStatus,
                renewalDate: $newRenewalDate !== '' ? $newRenewalDate : null,
                renewalUpdated: $renewalUpdated
            );

            $this->writeAuditLog(
                actionType: 'LICENSE_UPDATE',
                recordId: (int) $license->id,
                description: $summary,
                tag: $tag
            );
        });

        return redirect()->back();
    }

    // Derives status from renewal_date (Expired if past, Expiring Soon if today or within 30 days)
    private function resolveEffectiveStatus(string $status, ?string $renewalDate): string
    {
        if (in_array($status, ['Cancelled', 'Suspended'], true)) {
            return $status;
        }

        if ($renewalDate !== null && $renewalDate !== '') {
            $today = now()->startOfDay();
            $parsed = Carbon::parse($renewalDate)->startOfDay();

            if ($parsed->lt($today)) {
                return 'Expired';
            }

            if ($parsed->lte($today->copy()->addDays(30))) {
                return 'Expiring Soon';
            }

            if (in_array($status, ['Expired', 'Expiring Soon'], true)) {
                return 'Active';
            }
        }

        return $status;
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

    // Resolves license lifecycle tag for audit logs (e.g., EXPIRED, SOON EXPIRING, RENEWAL, LICENSE)
    private function resolveLicenseTag(string $status, ?string $renewalDate, bool $renewalUpdated = false): string
    {
        if (strcasecmp($status, 'Expired') === 0) {
            return 'EXPIRED';
        }

        $today = now()->startOfDay();

        if ($renewalDate !== null && $renewalDate !== '') {
            $parsed = Carbon::parse($renewalDate)->startOfDay();

            if ($parsed->lt($today)) {
                return 'EXPIRED';
            }

            if (strcasecmp($status, 'Expiring Soon') === 0 || $parsed->lte($today->copy()->addDays(30))) {
                return 'SOON EXPIRING';
            }
        } elseif (strcasecmp($status, 'Expiring Soon') === 0) {
            return 'SOON EXPIRING';
        }

        if ($renewalUpdated) {
            return 'RENEWAL';
        }

        return 'LICENSE';
    }

    // Inserts a readable row into audit_logs from the application layer
    private function writeAuditLog(
        string $actionType,
        int $recordId,
        string $description,
        string $tag = 'LICENSE'
    ): void {
        $actor = Auth::user();
        if (! $actor) {
            return;
        }

        DB::table('audit_logs')->insert([
            'user_id'     => $actor->id,
            'action_type' => $actionType,
            'table_name'  => 'software_licenses',
            'record_id'   => $recordId,
            'description' => sprintf('[%s] %s', $tag, $description),
            'created_at'  => now(),
        ]);
    }
}