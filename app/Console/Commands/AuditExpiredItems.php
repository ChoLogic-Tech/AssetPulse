<?php

namespace App\Console\Commands;

use Carbon\Carbon;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;

class AuditExpiredItems extends Command
{
    protected $signature = 'audit:expired-items';

    protected $description = 'Record audit logs for asset units with expired warranties and software licenses with expired renewal dates';

    public function handle(): int
    {
        $today = now()->startOfDay();
        $userId = $this->resolveSystemUserId();

        if ($userId === null) {
            $this->warn('No user found in users table; skipping audit log insertion.');
            return self::SUCCESS;
        }

        $loggedAssets = $this->auditExpiredAssetUnits($today, $userId);
        $loggedLicenses = $this->auditExpiredSoftwareLicenses($today, $userId);

        $this->info("Logged {$loggedAssets} expired asset warranty entry(ies) and {$loggedLicenses} expired software license entry(ies).");

        return self::SUCCESS;
    }

    private function auditExpiredAssetUnits(Carbon $today, int $userId): int
    {
        $units = DB::table('asset_units as au')
            ->leftJoin('item_masterlist as im', 'au.item_id', '=', 'im.id')
            ->leftJoin('uom as u', 'im.uom_id', '=', 'u.id')
            ->whereNotNull('au.warranty_expiration')
            ->whereDate('au.warranty_expiration', '<', $today->toDateString())
            ->select([
                'au.id',
                'au.serial_number',
                'au.warranty_expiration',
                'im.item_name',
                'u.name as uom_name',
            ])
            ->orderBy('au.id')
            ->get();

        $count = 0;

        foreach ($units as $unit) {
            $warrantyDate = Carbon::parse($unit->warranty_expiration)->startOfDay();
            $formattedDate = $warrantyDate->format('M j, Y');
            $itemName = trim((string) ($unit->item_name ?? '')) ?: "item {$unit->id}";
            $uomLabel = trim((string) ($unit->uom_name ?? '')) !== ''
                ? strtolower(trim((string) $unit->uom_name))
                : 'unit';
            $serial = (string) $unit->serial_number;

            $description = sprintf(
                '[WARRANTY EXPIRED] 1 %s of %s with serial number %s warranty expired on %s',
                $uomLabel,
                $itemName,
                $serial,
                $formattedDate
            );

            // Prevent duplicate entries for the same warranty expiration date
            $alreadyLogged = DB::table('audit_logs')
                ->where('table_name', 'asset_units')
                ->where('record_id', (int) $unit->id)
                ->where('action_type', 'ASSET_UNIT_WARRANTY_EXPIRED')
                ->where('description', $description)
                ->exists();

            if ($alreadyLogged) {
                continue;
            }

            DB::table('audit_logs')->insert([
                'user_id'     => $userId,
                'action_type' => 'ASSET_UNIT_WARRANTY_EXPIRED',
                'table_name'  => 'asset_units',
                'record_id'   => (int) $unit->id,
                'description' => $description,
                'created_at'  => now(),
            ]);

            $count++;
        }

        return $count;
    }

    private function auditExpiredSoftwareLicenses(Carbon $today, int $userId): int
    {
        $licenses = DB::table('software_licenses')
            ->whereNotNull('renewal_date')
            ->whereDate('renewal_date', '<', $today->toDateString())
            ->select([
                'id',
                'software_name',
                'renewal_date',
            ])
            ->orderBy('id')
            ->get();

        $count = 0;

        foreach ($licenses as $license) {
            $renewalDate = Carbon::parse($license->renewal_date)->startOfDay();
            $formattedDate = $renewalDate->format('M j, Y');
            $softwareName = trim((string) ($license->software_name ?? '')) ?: "license {$license->id}";

            $description = sprintf(
                '[EXPIRED] %s license expired on %s',
                $softwareName,
                $formattedDate
            );

            // Prevent duplicate entries for the same renewal/expiration date
            $alreadyLogged = DB::table('audit_logs')
                ->where('table_name', 'software_licenses')
                ->where('record_id', (int) $license->id)
                ->where('action_type', 'LICENSE_EXPIRED')
                ->where('description', $description)
                ->exists();

            if ($alreadyLogged) {
                continue;
            }

            DB::table('audit_logs')->insert([
                'user_id'     => $userId,
                'action_type' => 'LICENSE_EXPIRED',
                'table_name'  => 'software_licenses',
                'record_id'   => (int) $license->id,
                'description' => $description,
                'created_at'  => now(),
            ]);

            $count++;
        }

        return $count;
    }

    private function resolveSystemUserId(): ?int
    {
        $id = DB::table('users')->orderBy('id')->value('id');

        return $id !== null ? (int) $id : null;
    }
}