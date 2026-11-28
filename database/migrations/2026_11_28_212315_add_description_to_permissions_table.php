<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    // Add nullable description column to permissions table
    public function up(): void
    {
        Schema::table('permissions', function (Blueprint $table) {$table->text('description')->nullable()->after('guard_name');
        });
    }

    // Roll back description column if needed
    public function down(): void
    {
        Schema::table('permissions', function (Blueprint $table) {$table->dropColumn('description');
        });
    }
};