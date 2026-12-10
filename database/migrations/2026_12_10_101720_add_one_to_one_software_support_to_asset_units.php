<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // Fetch the view's current SELECT query before dropping it
        $viewDef = DB::selectOne("
            SELECT pg_get_viewdef('public.vw_serialized_asset_directory'::regclass, true) AS definition
        ");

        if (! $viewDef || empty($viewDef->definition)) {
            throw new RuntimeException('Could not retrieve definition for view public.vw_serialized_asset_directory.');
        }

        // Drop the dependent view so PostgreSQL allows altering asset_units.serial_number
        DB::statement('DROP VIEW IF EXISTS public.vw_serialized_asset_directory;');

        Schema::table('asset_units', function (Blueprint $table) {
            // Distinguishes 'hardware' units from 1-to-1 'software' records on asset_units
            $table->string('asset_type', 20)->default('hardware')->after('serial_number');

            // Allows 1-to-1 software records without a hardware serial number to leave serial_number null
            $table->string('serial_number', 100)->nullable()->change();
        });

        // Replace unique index so multiple null serial numbers on software rows are allowed
        DB::statement('DROP INDEX IF EXISTS public.asset_units_serial_lower_unique;');
        DB::statement('
            CREATE UNIQUE INDEX asset_units_serial_lower_unique
            ON public.asset_units (lower(TRIM(BOTH FROM serial_number)))
            WHERE serial_number IS NOT NULL AND TRIM(BOTH FROM serial_number) <> \'\';
        ');

        // Recreate the view with its original definition
        DB::statement('CREATE VIEW public.vw_serialized_asset_directory AS ' . rtrim(trim($viewDef->definition), ';'));
    }

    public function down(): void
    {
        $viewDef = DB::selectOne("
            SELECT pg_get_viewdef('public.vw_serialized_asset_directory'::regclass, true) AS definition
        ");

        if (! $viewDef || empty($viewDef->definition)) {
            throw new RuntimeException('Could not retrieve definition for view public.vw_serialized_asset_directory.');
        }

        DB::statement('DROP VIEW IF EXISTS public.vw_serialized_asset_directory;');

        // Restore original serial index and non-null constraint on rollback
        DB::statement('DROP INDEX IF EXISTS public.asset_units_serial_lower_unique;');
        DB::statement('
            CREATE UNIQUE INDEX asset_units_serial_lower_unique
            ON public.asset_units USING btree (lower(TRIM(BOTH FROM serial_number)));
        ');

        Schema::table('asset_units', function (Blueprint $table) {
            $table->dropColumn('asset_type');
            $table->string('serial_number', 100)->nullable(false)->change();
        });

        DB::statement('CREATE VIEW public.vw_serialized_asset_directory AS ' . rtrim(trim($viewDef->definition), ';'));
    }
};