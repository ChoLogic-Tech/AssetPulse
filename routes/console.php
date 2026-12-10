<?php

use Illuminate\Support\Facades\Schedule;

Schedule::command('audit:expired-items')->dailyAt('00:05');