<?php

namespace App\Http\Controllers;

use Illuminate\Http\Request;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Config;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use RuntimeException;

class MaintenanceModeController extends Controller
{
    public function update(Request $request)
    {
        $actor = Auth::user();

        $isAuthorized = $actor && (
            ((int) ($actor->role_id ?? 0) === 1)
            || (method_exists($actor, 'hasRole') && $actor->hasRole('Super Admin'))
            || (method_exists($actor, 'can') && $actor->can('Manage Maintenance Mode'))
        );

        if (! $isAuthorized) {
            abort(403, 'User does not have any of the necessary access rights.');
        }

        $validated = $request->validate([
            'enabled' => ['required', 'boolean'],
        ]);

        $enabled = (bool) $validated['enabled'];
        $envPath = base_path('.env');
        $newLine = 'APP_MAINTENANCE_MODE=' . ($enabled ? 'true' : 'false');

        if (! file_exists($envPath) || ! is_writable($envPath)) {
            throw new RuntimeException('.env file is missing or not writable.');
        }

        $content = file_get_contents($envPath);
        if ($content === false) {
            throw new RuntimeException('Unable to read .env file.');
        }

        if (preg_match('/^APP_MAINTENANCE_MODE=.*$/m', $content)) {
            $updatedContent = preg_replace('/^APP_MAINTENANCE_MODE=.*$/m', $newLine, $content);
        } else {
            $updatedContent = rtrim($content) . PHP_EOL . $newLine . PHP_EOL;
        }

        if ($updatedContent === null || file_put_contents($envPath, $updatedContent, LOCK_EX) === false) {
            throw new RuntimeException('Failed to write APP_MAINTENANCE_MODE to .env.');
        }

        // Keep the current request/process config in sync as well as clearing cached config
        Config::set('app.maintenance_mode', $enabled);
        Artisan::call('config:clear');

        try {
            DB::table('audit_logs')->insert([
                'user_id' => $actor->id,
                'action_type' => $enabled ? 'MAINTENANCE_MODE_ENABLED' : 'MAINTENANCE_MODE_DISABLED',
                'table_name' => 'system',
                'record_id' => 0,
                'description' => sprintf('Set APP_MAINTENANCE_MODE=%s', $enabled ? 'true' : 'false'),
                'created_at' => now(),
            ]);
        } catch (\Throwable $e) {
            Log::warning('Failed to write maintenance mode audit log', [
                'user_id' => $actor->id,
                'enabled' => $enabled,
                'error' => $e->getMessage(),
            ]);
        }

        return redirect()->back()->with(
            'success',
            $enabled ? 'Maintenance mode enabled.' : 'Maintenance mode disabled.'
        );
    }
}