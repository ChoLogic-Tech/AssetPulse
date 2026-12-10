<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('software_licenses', function (Blueprint $table) {
            $table->foreignId('stock_in_log_id')
                ->nullable()
                ->after('property_id')
                ->constrained('stock_in_logs')
                ->nullOnDelete();
        });

        // Backfill from existing "Stock-in #<id>" notes where present
        DB::statement("
            UPDATE software_licenses sl
            SET stock_in_log_id = CAST(
                substring(sl.notes FROM 'Stock-in #([0-9]+)') AS bigint
            )
            WHERE sl.stock_in_log_id IS NULL
              AND sl.notes ~ '^Stock-in #[0-9]+'
              AND EXISTS (
                  SELECT 1 FROM stock_in_logs logs
                  WHERE logs.id = CAST(substring(sl.notes FROM 'Stock-in #([0-9]+)') AS bigint)
              )
        ");

        // Backfill unlinked licenses that match a stock_in_logs entry on item, property, supplier, and seat/quantity count
        DB::statement("
            UPDATE software_licenses sl
            SET stock_in_log_id = matched.log_id,
                notes = COALESCE(sl.notes, 'Stock-in #' || matched.log_id)
            FROM (
                SELECT DISTINCT ON (sl_inner.id)
                    sl_inner.id AS license_id,
                    logs.id AS log_id
                FROM software_licenses sl_inner
                JOIN stock_in_logs logs
                    ON logs.item_id = sl_inner.item_id
                   AND (logs.property_id = sl_inner.property_id OR sl_inner.property_id IS NULL)
                   AND (logs.supplier_id = sl_inner.supplier_id OR sl_inner.supplier_id IS NULL OR logs.supplier_id IS NULL)
                   AND logs.quantity = sl_inner.seats_total
                WHERE sl_inner.stock_in_log_id IS NULL
                ORDER BY sl_inner.id, logs.id DESC
            ) AS matched
            WHERE sl.id = matched.license_id
        ");
    }

    public function down(): void
    {
        Schema::table('software_licenses', function (Blueprint $table) {
            $table->dropConstrainedForeignId('stock_in_log_id');
        });
    }
};