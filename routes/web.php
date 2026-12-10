<?php

use App\Http\Controllers\AssetUnitController;
use App\Http\Controllers\BorrowController;
use App\Http\Controllers\BrandController;
use App\Http\Controllers\CategoryController;
use App\Http\Controllers\DashboardController;
use App\Http\Controllers\DeploymentController;
use App\Http\Controllers\InventoryAdjustmentController;
use App\Http\Controllers\ItemMasterController;
use App\Http\Controllers\LocationController;
use App\Http\Controllers\MaintenanceModeController;
use App\Http\Controllers\ModelController;
use App\Http\Controllers\PermissionController;
use App\Http\Controllers\PropertyController;
use App\Http\Controllers\PropertyInventoryController;
use App\Http\Controllers\PropertyStockInController;
use App\Http\Controllers\RoleController;
use App\Http\Controllers\SkuController;
use App\Http\Controllers\SoftwareLicenseController;
use App\Http\Controllers\SupplierController;
use App\Http\Controllers\UomController;
use App\Http\Controllers\UserController;
use App\Http\Controllers\WarehouseController;
use App\Http\Controllers\WarehouseStockInController;
use App\Models\User;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Route;
use Inertia\Inertia;

// Redirect authenticated users to dashboard and guests to login
Route::get('/', function () {
    return Auth::check() ? redirect()->route('dashboard') : redirect()->route('login');
});

// Guest-only routes
Route::middleware('guest')->group(function () {
    // Standard login page
    Route::get('/login', function () {
        return Inertia::render('Auth/Login');
    })->name('login');

    // Login page opened from maintenance mode screen
    Route::get('/maintenance-login', function () {
        return Inertia::render('Auth/Login', [
            'maintenanceMode' => filter_var(config('app.maintenance_mode', false), FILTER_VALIDATE_BOOLEAN),
        ]);
    })->name('maintenance.login');

    // Authenticate using email or username
    Route::post('/login', function (Request $request) {
        $credentials = $request->validate([
            'login' => ['required', 'string'],
            'password' => ['required', 'string'],
        ]);

        // Detect whether login input is an email address or username
        $loginValue = trim($credentials['login']);
        $fieldType = filter_var($loginValue, FILTER_VALIDATE_EMAIL) ? 'email' : 'username';

        $maintenanceEnabled = filter_var(
            config('app.maintenance_mode', false),
            FILTER_VALIDATE_BOOLEAN
        );

        // Enforce Super Admin, Manage Maintenance Mode permission, or allowlisted email during maintenance
        if ($maintenanceEnabled) {
            $candidate = User::where($fieldType, $loginValue)->first();

            $allowedRoleIds = [1, 11];
            $allowedEmails = array_map(
                static fn (string $email): string => strtolower(trim($email)),
                array_filter(explode(',', (string) config('app.maintenance_allowed_emails', '')))
            );

            $isAllowed = $candidate
                && (
                    (isset($candidate->role_id) && in_array((int) $candidate->role_id, $allowedRoleIds, true))
                    || (method_exists($candidate, 'hasRole') && $candidate->hasRole('Super Admin', 'Authorized User'))
                    || (method_exists($candidate, 'can') && $candidate->can('Manage Maintenance Mode'))
                    || (! empty($candidate->email) && in_array(strtolower($candidate->email), $allowedEmails, true))
                );

            Log::info('Maintenance POST /login attempt', [
                'fieldType' => $fieldType,
                'loginValue' => $loginValue,
                'candidate_id' => $candidate?->id,
                'candidate_role_id' => $candidate?->role_id,
                'candidate_email' => $candidate?->email,
                'allowedEmails' => $allowedEmails,
                'isAllowed' => $isAllowed,
            ]);

            if (! $isAllowed) {
                return back()->withErrors([
                    'login' => 'System is under maintenance. Only Super Admin and authorized users can sign in right now.',
                ]);
            }
        }

        if (Auth::attempt([$fieldType => $loginValue, 'password' => $credentials['password']], $request->boolean('remember'))) {
            $request->session()->regenerate();
            return Inertia::location(route('dashboard'));
        }

        return back()->withErrors([
            'login' => 'The provided credentials do not match our records.',
        ]);
    });
});

// Authenticated and verified routes
Route::middleware(['auth', 'verified'])->group(function () {

    // Main dashboard
    Route::get('/dashboard', [DashboardController::class, 'index'])->name('dashboard');

    // Inventory monitor, stock-in, and transaction routes
    Route::prefix('inventory')->name('inventory.')->group(function () {
        // Warehouse views (renders Inventory/Warehouse/*)
        Route::get('/warehouse', [WarehouseController::class, 'index'])
            ->middleware('permission:View Warehouse Stock')
            ->name('warehouse');
        Route::get('/warehousestockin', [WarehouseStockInController::class, 'index'])
            ->middleware('permission:View Warehouse Stock-In')
            ->name('warehousestockin.index');

        // Property views (renders Inventory/Property/*)
        Route::get('/propertyinventory', [PropertyInventoryController::class, 'index'])
            ->name('propertyinventory');
        Route::get('/propertystockin', [PropertyStockInController::class, 'index'])
            ->middleware('permission:View Property Stock-In')
            ->name('propertystockin.index');

        // Transaction views (renders Inventory/Transaction/*)
        Route::get('/inventoryadjustments', [InventoryAdjustmentController::class, 'index'])
            ->middleware('permission:View Inventory Adjustments')
            ->name('inventoryadjustments');
        Route::get('/itemdeploymentsandborrowing', [DeploymentController::class, 'index'])
            ->middleware('permission:View Item Deployments & Borrowing')
            ->name('itemdeploymentsandborrowing');
    });

    // Inventory adjustment store action
    Route::post('/inventory-adjustments', [InventoryAdjustmentController::class, 'store'])
        ->middleware('permission:Manage Inventory Adjustments')
        ->name('inventory-adjustments.store');

    // Deployment & Borrowing actions (single controller)
    Route::prefix('deployments')->name('deployments.')->group(function () {
        Route::post('/', [DeploymentController::class, 'store'])
            ->middleware('permission:Manage Deployments')
            ->name('store');
        Route::put('/{deployment}', [DeploymentController::class, 'update'])
            ->middleware('permission:Manage Deployments')
            ->name('update');
        Route::post('/{deployment}/return', [DeploymentController::class, 'returnItems'])
            ->middleware('permission:Manage Deployments')
            ->name('return');
        Route::delete('/{deployment}', [DeploymentController::class, 'destroy'])
            ->middleware('permission:Manage Deployments')
            ->name('destroy');
    });

    Route::prefix('borrowings')->name('borrowings.')->group(function () {
        Route::post('/', [BorrowController::class, 'store'])
            ->middleware('permission:Manage Borrowings')
            ->name('store');
        Route::put('/{borrowing}', [BorrowController::class, 'update'])
            ->middleware('permission:Manage Borrowings')
            ->name('update');
        Route::post('/{borrowing}/return', [BorrowController::class, 'returnItems'])
            ->middleware('permission:Manage Borrowings')
            ->name('return');
        Route::delete('/{borrowing}', [BorrowController::class, 'destroy'])
            ->middleware('permission:Manage Borrowings')
            ->name('destroy');
    });

    // Requisitions pages
    Route::prefix('requisitions')->name('requisitions.')->group(function () {
        Route::get('/index', function () {
            return Inertia::render('Requisitions/Index');
        })->name('index');

        Route::get('/show', function () {
            return Inertia::render('Requisitions/Show');
        })->name('show');

        Route::get('/create', function () {
            return Inertia::render('Requisitions/Create');
        })->name('create');
    });

    // Reports page
    Route::get('/reports', function () {
        return Inertia::render('Reports/Index');
    })->name('reports.index');

    // Master data pages
    Route::prefix('master-data')->name('master-data.')->group(function () {
        Route::get('/itemmaster', [ItemMasterController::class, 'index'])
            ->middleware('permission:View Item Masterlist')
            ->name('item_masterlist.index');
        Route::get('/assetunits', [AssetUnitController::class, 'index'])
            ->middleware('permission:View Asset Units')
            ->name('assetunits.index');
        Route::get('/softwarelicenses', [SoftwareLicenseController::class, 'index'])
            ->middleware('permission:View Software Licenses')
            ->name('softwarelicenses.index');
        Route::get('/skus', [SkuController::class, 'index'])
            ->middleware('permission:View SKUs')
            ->name('skus.index');
        Route::get('/unitofmeasures', [UomController::class, 'index'])
            ->middleware('permission:View Unit of Measures')
            ->name('unitofmeasures.index');
        Route::get('/categories', [CategoryController::class, 'index'])
            ->middleware('permission:View Categories')
            ->name('categories.index');
        Route::get('/brands', [BrandController::class, 'index'])
            ->middleware('permission:View Brands')
            ->name('brands.index');
        Route::get('/models', [ModelController::class, 'index'])
            ->middleware('permission:View Models')
            ->name('models.index');
        Route::get('/suppliers', [SupplierController::class, 'index'])
            ->middleware('permission:View Vendors & Suppliers')
            ->name('suppliers.index');
        Route::get('/locations', [LocationController::class, 'index'])
            ->middleware('permission:View Locations')
            ->name('locations.index');
    });

    // Audit trail page
    Route::get('/audit-trail', function () {
        return Inertia::render('AuditTrail/Index');
    })->name('audit-trail');

    // Settings pages & property CRUD actions
    Route::prefix('settings')->name('settings.')->group(function () {
        Route::get('/users', [UserController::class, 'index'])
            ->middleware('permission:View Users')
            ->name('users.index');

        Route::get('/rolesandpermissions', [RoleController::class, 'index'])
            ->middleware('permission:View Roles and Permissions')
            ->name('roles.index');

        Route::get('/properties', [PropertyController::class, 'index'])
            ->middleware('permission:View Properties')
            ->name('properties.index');

        Route::put('/maintenance-mode', [MaintenanceModeController::class, 'update'])
            ->middleware('role_or_permission:Super Admin|Staff|Manage Maintenance Mode')
            ->name('maintenance-mode.update');
    });

    // Logout handler
    Route::post('/logout', function (Request $request) {
        Auth::logout();

        $request->session()->invalidate();
        $request->session()->regenerateToken();

        return redirect()->route('login');
    })->name('logout');

    // Warehouse parstock update action
    Route::prefix('warehouseparstocks')->name('warehouseparstocks.')->group(function () {
        Route::put('/{mainInventoryId}', [WarehouseController::class, 'updateParstock'])
            ->middleware('permission:Manage Warehouse Parstock')
            ->name('update');
    });

    // Warehouse stock-in CRUD actions
    Route::prefix('warehousestockins')->name('warehousestockins.')->group(function () {
        Route::post('/', [WarehouseStockInController::class, 'store'])
            ->middleware('permission:Manage Warehouse Stock-In')
            ->name('store');
        Route::put('/{warehousestockin}', [WarehouseStockInController::class, 'update'])
            ->middleware('permission:Manage Warehouse Stock-In')
            ->name('update');
        Route::delete('/{warehousestockin}', [WarehouseStockInController::class, 'destroy'])
            ->middleware('permission:Manage Warehouse Stock-In')
            ->name('destroy');
    });

    // Property parstock update action
    Route::put('/propertyparstocks/{propertyInventoryId}', [PropertyInventoryController::class, 'updateParstock'])
        ->middleware('permission:Manage Property Parstock')
        ->name('propertyparstocks.update');

    // Property stock-in CRUD actions
    Route::prefix('propertystockins')->name('propertystockins.')->group(function () {
        Route::post('/', [PropertyStockInController::class, 'store'])
            ->middleware('permission:Manage Property Stock-In')
            ->name('store');
        Route::put('/{propertystockin}', [PropertyStockInController::class, 'update'])
            ->middleware('permission:Manage Property Stock-In')
            ->name('update');
        Route::delete('/{propertystockin}', [PropertyStockInController::class, 'destroy'])
            ->middleware('permission:Manage Property Stock-In')
            ->name('destroy');
    });

    // Users CRUD actions
    Route::prefix('users')->name('users.')->group(function () {
        Route::post('/', [UserController::class, 'store'])
            ->middleware('permission:Manage Users')
            ->name('store');
        Route::put('/{user}', [UserController::class, 'update'])
            ->middleware('permission:Manage Users')
            ->name('update');
        Route::delete('/{user}', [UserController::class, 'destroy'])
            ->middleware('permission:Manage Users')
            ->name('destroy');
    });

    // Roles CRUD actions & role permission syncing
    Route::prefix('roles')->name('roles.')->group(function () {
        Route::post('/', [RoleController::class, 'store'])
            ->middleware('permission:Manage Roles')
            ->name('store');
        Route::put('/{role}', [RoleController::class, 'update'])
            ->middleware('permission:Manage Roles')
            ->name('update');
        Route::delete('/{role}', [RoleController::class, 'destroy'])
            ->middleware('permission:Manage Roles')
            ->name('destroy');
        Route::put('/{role}/permissions', [RoleController::class, 'syncPermissions'])
            ->middleware('permission:Manage Roles')
            ->name('permissions.sync');
    });

    // Permissions CRUD actions
    Route::prefix('permissions')->name('permissions.')->group(function () {
        Route::post('/', [PermissionController::class, 'store'])
            ->middleware('permission:Manage Permissions')
            ->name('store');
        Route::put('/{permission}', [PermissionController::class, 'update'])
            ->middleware('permission:Manage Permissions')
            ->name('update');
        Route::delete('/{permission}', [PermissionController::class, 'destroy'])
            ->middleware('permission:Manage Permissions')
            ->name('destroy');
    });

    // Property CRUD actions
    Route::prefix('properties')->name('properties.')->group(function () {
        Route::post('/', [PropertyController::class, 'store'])
            ->middleware('permission:Manage Properties')
            ->name('store');
        Route::put('/{property}', [PropertyController::class, 'update'])
            ->middleware('permission:Manage Properties')
            ->name('update');
        Route::delete('/{property}', [PropertyController::class, 'destroy'])
            ->middleware('permission:Manage Properties')
            ->name('destroy');
    });

    // Item masterlist CRUD actions
    Route::prefix('itemmaster')->name('itemmaster.')->group(function () {
        Route::post('/', [ItemMasterController::class, 'store'])
            ->middleware('permission:Manage Item Masterlist')
            ->name('store');
        Route::put('/{itemmaster}', [ItemMasterController::class, 'update'])
            ->middleware('permission:Manage Item Masterlist')
            ->name('update');
        Route::delete('/{itemmaster}', [ItemMasterController::class, 'destroy'])
            ->middleware('permission:Manage Item Masterlist')
            ->name('destroy');
    });

    // Serialized asset units CRUD actions
    Route::prefix('assetunits')->name('assetunits.')->group(function () {
        Route::get('/', [AssetUnitController::class, 'index'])
            ->middleware('permission:Manage Asset Units')
            ->name('index');
        Route::post('/', [AssetUnitController::class, 'store'])
            ->middleware('permission:Manage Asset Units')
            ->name('store');
        Route::put('/{assetunit}', [AssetUnitController::class, 'update'])
            ->middleware('permission:Manage Asset Units')
            ->name('update');
        Route::delete('/{assetunit}', [AssetUnitController::class, 'destroy'])
            ->middleware('permission:Manage Asset Units')
            ->name('destroy');
    });

    // Software subscriptions / multi-seat licenses CRUD actions
    Route::prefix('softwarelicenses')->name('softwarelicenses.')->group(function () {
        Route::post('/', [SoftwareLicenseController::class, 'store'])
            ->middleware('permission:Manage Software Licenses')
            ->name('store');
        Route::put('/{id}', [SoftwareLicenseController::class, 'update'])
            ->middleware('permission:Manage Software Licenses')
            ->name('update');
    });

    // SKU CRUD actions
    Route::prefix('skus')->name('skus.')->group(function () {
        Route::post('/', [SkuController::class, 'store'])
            ->middleware('permission:Manage SKUs')
            ->name('store');
        Route::put('/{sku}', [SkuController::class, 'update'])
            ->middleware('permission:Manage SKUs')
            ->name('update');
        Route::delete('/{sku}', [SkuController::class, 'destroy'])
            ->middleware('permission:Manage SKUs')
            ->name('destroy');
    });

    // Unit of measure CRUD actions
    Route::prefix('unitofmeasures')->name('unitofmeasures.')->group(function () {
        Route::post('/', [UomController::class, 'store'])
            ->middleware('permission:Manage Unit of Measures')
            ->name('store');
        Route::put('/{unitofmeasure}', [UomController::class, 'update'])
            ->middleware('permission:Manage Unit of Measures')
            ->name('update');
        Route::delete('/{unitofmeasure}', [UomController::class, 'destroy'])
            ->middleware('permission:Manage Unit of Measures')
            ->name('destroy');
    });

    // Categories CRUD actions
    Route::prefix('categories')->name('categories.')->group(function () {
        Route::post('/', [CategoryController::class, 'store'])
            ->middleware('permission:Manage Categories')
            ->name('store');
        Route::put('/{category}', [CategoryController::class, 'update'])
            ->middleware('permission:Manage Categories')
            ->name('update');
        Route::delete('/{category}', [CategoryController::class, 'destroy'])
            ->middleware('permission:Manage Categories')
            ->name('destroy');
    });

    // Brands CRUD actions
    Route::prefix('brands')->name('brands.')->group(function () {
        Route::post('/', [BrandController::class, 'store'])
            ->middleware('permission:Manage Brands')
            ->name('store');
        Route::put('/{brand}', [BrandController::class, 'update'])
            ->middleware('permission:Manage Brands')
            ->name('update');
        Route::delete('/{brand}', [BrandController::class, 'destroy'])
            ->middleware('permission:Manage Brands')
            ->name('destroy');
    });

    // Models CRUD actions
    Route::prefix('models')->name('models.')->group(function () {
        Route::post('/', [ModelController::class, 'store'])
            ->middleware('permission:Manage Models')
            ->name('store');
        Route::put('/{model}', [ModelController::class, 'update'])
            ->middleware('permission:Manage Models')
            ->name('update');
        Route::delete('/{model}', [ModelController::class, 'destroy'])
            ->middleware('permission:Manage Models')
            ->name('destroy');
    });

    // Suppliers CRUD actions
    Route::prefix('suppliers')->name('suppliers.')->group(function () {
        Route::post('/', [SupplierController::class, 'store'])
            ->middleware('permission:Manage Suppliers')
            ->name('store');
        Route::put('/{supplier}', [SupplierController::class, 'update'])
            ->middleware('permission:Manage Suppliers')
            ->name('update');
        Route::delete('/{supplier}', [SupplierController::class, 'destroy'])
            ->middleware('permission:Manage Suppliers')
            ->name('destroy');
    });

    // Locations CRUD actions
    Route::prefix('locations')->name('locations.')->group(function () {
        Route::post('/', [LocationController::class, 'store'])
            ->middleware('permission:Manage Locations')
            ->name('store');
        Route::put('/{location}', [LocationController::class, 'update'])
            ->middleware('permission:Manage Locations')
            ->name('update');
        Route::delete('/{location}', [LocationController::class, 'destroy'])
            ->middleware('permission:Manage Locations')
            ->name('destroy');
    });
});