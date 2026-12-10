<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('software_licenses', function (Blueprint $table) {
            $table->id();

            // Optional foreign keys linking subscriptions to catalog items, suppliers, and properties
            $table->integer('item_id')->nullable();
            $table->integer('supplier_id')->nullable();
            $table->integer('property_id')->nullable();

            // Core software subscription details and key/account reference
            $table->string('software_name', 150);
            $table->string('license_key', 255)->nullable();
            $table->string('license_type', 50)->default('Subscription'); // e.g., Subscription, Perpetual, Volume
            $table->string('billing_cycle', 30)->nullable();             // e.g., Monthly, Annual, One-Time

            // Seat allocation and renewal dates for multi-seat tracking
            $table->integer('seats_total')->default(1);
            $table->integer('seats_used')->default(0);
            $table->date('start_date')->nullable();
            $table->date('renewal_date')->nullable();

            // Status and extra notes
            $table->string('status', 30)->default('Active');
            $table->text('notes')->nullable();
            $table->timestampTz('created_at')->useCurrent();

            // Set foreign key fields to null if referenced master records are removed
            $table->foreign('item_id')->references('id')->on('item_masterlist')->nullOnDelete();
            $table->foreign('supplier_id')->references('id')->on('suppliers')->nullOnDelete();
            $table->foreign('property_id')->references('id')->on('properties')->nullOnDelete();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('software_licenses');
    }
};