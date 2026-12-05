import { useState } from 'react';
import { Head, useForm, usePage } from '@inertiajs/react';
import InputLabel from '@/Components/InputLabel';
import PrimaryButton from '@/Components/PrimaryButton';
import InputError from '@/Components/InputError';

export default function Login() {
    const { appVersion } = usePage().props;
    const [showPassword, setShowPassword] = useState(false);

    const formattedVersion = appVersion
        ? String(appVersion).startsWith('v')
            ? appVersion
            : `v${appVersion}`
        : null;

    const { data, setData, post, processing, errors, reset } = useForm({
        login: '',
        password: '',
        remember: false,
    });

    const submit = (e) => {
        e.preventDefault();
        setShowPassword(false);
        post(route('login'), {
            onFinish: () => reset('password'),
        });
    };

    return (
        <>
            <Head title="Login" />

            <div className="min-h-screen bg-gradient-to-br from-indigo-50 via-slate-50 to-sky-50 flex flex-col justify-center items-center px-4 py-12 sm:px-6 lg:px-8">
                <div className="w-full max-w-md">
                    {/* Floating Brand & Version Pill */}
                    <div className="flex flex-col items-center text-center mb-6">
                        <div className="inline-flex items-center gap-2 rounded-full bg-white px-4 py-1.5 shadow-sm ring-1 ring-slate-200/80">
                            <span className="h-2.5 w-2.5 rounded-full bg-indigo-600" />
                            <span className="text-sm font-bold tracking-tight text-slate-900">
                                AssetPulse
                            </span>
                            {formattedVersion && (
                                <>
                                    <span className="text-slate-300">/</span>
                                    <span className="font-mono text-xs font-medium text-indigo-600">
                                        {formattedVersion}
                                    </span>
                                </>
                            )}
                        </div>
                        <p className="mt-2.5 text-sm font-medium text-slate-600">
                            IT Inventory &amp; Asset Management System
                        </p>
                    </div>

                    {/* Main Form Card */}
                    <div className="rounded-3xl bg-white/95 backdrop-blur p-7 sm:p-9 shadow-xl shadow-slate-200/70 ring-1 ring-slate-200/80">
                        <div className="mb-6">
                            <h1 className="text-xl font-bold tracking-tight text-slate-900">
                                Sign in to your account
                            </h1>
                            <p className="mt-1 text-xs text-slate-500">
                                Manage hardware stock, asset assignments, and inventory records.
                            </p>
                        </div>

                        <form className="space-y-5" onSubmit={submit} noValidate>
                            {/* Username or Email */}
                            <div>
                                <InputLabel
                                    htmlFor="login"
                                    value="Username or Email"
                                    className="text-xs font-semibold uppercase tracking-wide text-slate-600"
                                />
                                <input
                                    id="login"
                                    type="text"
                                    value={data.login}
                                    placeholder="Enter username or email"
                                    autoComplete="username"
                                    required
                                    disabled={processing}
                                    onChange={(e) => setData('login', e.target.value)}
                                    className="mt-1.5 block w-full rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-2.5 text-sm text-slate-900 placeholder-slate-400 transition focus:bg-white focus:border-indigo-500 focus:outline-none focus:ring-4 focus:ring-indigo-500/10 disabled:opacity-60"
                                />
                                <InputError message={errors.login} className="mt-1.5 text-xs text-red-600" />
                            </div>

                            {/* Password with Eye Toggle */}
                            <div>
                                <InputLabel
                                    htmlFor="password"
                                    value="Password"
                                    className="text-xs font-semibold uppercase tracking-wide text-slate-600"
                                />
                                <div className="relative mt-1.5">
                                    <input
                                        id="password"
                                        type={showPassword ? 'text' : 'password'}
                                        value={data.password}
                                        placeholder="Enter password"
                                        autoComplete="current-password"
                                        required
                                        disabled={processing}
                                        onChange={(e) => setData('password', e.target.value)}
                                        className="block w-full rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-2.5 pr-11 text-sm text-slate-900 placeholder-slate-400 transition focus:bg-white focus:border-indigo-500 focus:outline-none focus:ring-4 focus:ring-indigo-500/10 disabled:opacity-60"
                                    />
                                    <button
                                        type="button"
                                        onClick={() => setShowPassword((prev) => !prev)}
                                        disabled={processing}
                                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                                        aria-pressed={showPassword}
                                        className="absolute inset-y-0 right-0 flex items-center pr-3.5 text-slate-400 hover:text-slate-700 focus:outline-none focus:text-indigo-600 disabled:pointer-events-none"
                                    >
                                        {showPassword ? (
                                            <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                                                <path strokeLinecap="round" strokeLinejoin="round" d="M3.98 8.223A10.477 10.477 0 001.934 12C3.226 16.338 7.244 19.5 12 19.5c.993 0 1.953-.138 2.863-.395M6.228 6.228A10.45 10.45 0 0112 4.5c4.756 0 8.773 3.162 10.065 7.498a10.523 10.523 0 01-4.293 5.774M6.228 6.228L3 3m3.228 3.228l3.65 3.65m7.894 7.894L21 21m-3.228-3.228l-3.65-3.65m0 0a3 3 0 10-4.243-4.243m4.242 4.242L9.88 9.88" />
                                            </svg>
                                        ) : (
                                            <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                                                <path strokeLinecap="round" strokeLinejoin="round" d="M2.036 12.322a1.012 1.012 0 010-.639C3.423 7.51 7.36 4.5 12 4.5c4.638 0 8.573 3.007 9.963 7.178.07.207.07.431 0 .639C20.577 16.49 16.64 19.5 12 19.5c-4.638 0-8.573-3.007-9.963-7.178z" />
                                                <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                                            </svg>
                                        )}
                                    </button>
                                </div>
                                <InputError message={errors.password} className="mt-1.5 text-xs text-red-600" />
                            </div>

                            {/* Remember Me */}
                            <div className="flex items-center">
                                <label htmlFor="remember-me" className="flex items-center gap-2.5 cursor-pointer select-none">
                                    <input
                                        id="remember-me"
                                        type="checkbox"
                                        checked={data.remember}
                                        disabled={processing}
                                        onChange={(e) => setData('remember', e.target.checked)}
                                        className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                                    />
                                    <span className="text-sm text-slate-600">Remember me</span>
                                </label>
                            </div>

                            {/* Submit Button with Loader */}
                            <PrimaryButton
                                type="submit"
                                disabled={processing}
                                aria-busy={processing}
                                className="w-full flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-3 text-sm font-semibold text-white shadow-md shadow-indigo-600/20 transition hover:bg-indigo-700 focus:outline-none focus:ring-4 focus:ring-indigo-500/25 disabled:cursor-not-allowed disabled:bg-indigo-400"
                            >
                                {processing ? (
                                    <>
                                        <svg
                                            className="h-4 w-4 animate-spin text-white"
                                            xmlns="http://www.w3.org/2000/svg"
                                            fill="none"
                                            viewBox="0 0 24 24"
                                            aria-hidden="true"
                                        >
                                            <circle
                                                className="opacity-25"
                                                cx="12"
                                                cy="12"
                                                r="10"
                                                stroke="currentColor"
                                                strokeWidth="4"
                                            />
                                            <path
                                                className="opacity-75"
                                                fill="currentColor"
                                                d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
                                            />
                                        </svg>
                                        <span>Logging in...</span>
                                    </>
                                ) : (
                                    <span>Login</span>
                                )}
                            </PrimaryButton>
                        </form>
                    </div>

                    {/* Footer */}
                    <footer className="mt-6 text-center text-xs text-slate-500 space-y-1">
                        <p>&copy; 2026 John Jerald Eriman. All rights reserved.</p>
                        <p>
                            Developed by{' '}
                            <a
                                href="https://github.com/ChoLogic-Tech"
                                target="_blank"
                                rel="noopener noreferrer"
                                className="font-medium text-indigo-600 hover:text-indigo-700 hover:underline"
                            >
                                ChoLogic-Tech
                            </a>
                        </p>
                    </footer>
                </div>
            </div>
        </>
    );
}