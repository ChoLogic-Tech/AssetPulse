<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('item_deployments', function (Blueprint $table) {
            $table->id();
            $table->string('reference_no', 50)->unique();
            $table->foreignId('property_id')->nullable()->constrained('properties')->nullOnDelete();
            $table->foreignId('location_id')->constrained('locations')->restrictOnDelete();
            $table->string('assigned_to', 150)->nullable();
            $table->foreignId('deployed_by')->nullable()->constrained('users')->nullOnDelete();
            $table->string('record_type', 20)->default('Deployment'); // 'Deployment' or 'Borrowing'
            $table->string('status', 30)->default('Deployed'); // 'Pending', 'Deployed', 'Returned'
            $table->date('expected_return_date')->nullable();
            $table->timestampTz('returned_at')->nullable();
            $table->text('remarks')->nullable();
            $table->timestampTz('created_at')->useCurrent();

            $table->index('property_id');
            $table->index('location_id');
            $table->index('status');
            $table->index('created_at');
        });

        Schema::create('item_deployment_items', function (Blueprint $table) {
            $table->id();
            $table->foreignId('deployment_id')->constrained('item_deployments')->cascadeOnDelete();
            $table->foreignId('item_id')->constrained('item_masterlist')->restrictOnDelete();
            $table->foreignId('asset_unit_id')->nullable()->constrained('asset_units')->nullOnDelete();
            $table->integer('quantity')->default(1);
            $table->integer('returned_qty')->default(0);

            $table->index('deployment_id');
            $table->index('item_id');
            $table->index('asset_unit_id');
        });

        DB::statement('ALTER TABLE item_deployment_items ADD CONSTRAINT chk_deployment_items_qty_positive CHECK (quantity > 0)');
        DB::statement('ALTER TABLE item_deployment_items ADD CONSTRAINT chk_deployment_items_returned_nonneg CHECK (returned_qty >= 0)');
    }

    public function down(): void
    {
        Schema::dropIfExists('item_deployment_items');
        Schema::dropIfExists('item_deployments');
    }
};