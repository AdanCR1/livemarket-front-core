import { useState, type FormEvent } from "react";
import {
    FiEye,
    FiEyeOff,
    FiMail,
    FiLock,
    FiUser,
} from "react-icons/fi";
import { AuthService } from "../../lib/types/services";
import type { RegisterB2CPayload } from "../../lib/types/types";

export default function RegisterB2CForm() {
    const [form, setForm] = useState<RegisterB2CPayload>({
        email: "",
        password: "",
        display_name: "",
    });

    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [success, setSuccess] = useState(false);
    const [showPassword, setShowPassword] = useState(false);

    async function handleSubmit(e: FormEvent) {
        e.preventDefault();
        setError(null);
        setLoading(true);

        const { error: registerError } = await AuthService.registerB2C({
            ...form,
            display_name: form.display_name?.trim() || undefined,
        });

        setLoading(false);

        if (registerError) {
            setError(registerError);
            return;
        }

        setSuccess(true);
    }

    if (success) {
        return (
            <div className="auth-success">
                <div className="auth-success-icon">
                    <FiMail size={22} />
                </div>

                <p>
                    Te enviamos un correo de confirmación a{" "}
                    <strong>{form.email}</strong>. Revisa tu bandeja de entrada
                    (o spam) y confirma tu cuenta antes de iniciar sesión.
                </p>

                <a href="/login" className="auth-button">
                    Ir a iniciar sesión
                </a>
            </div>
        );
    }

    return (
        <form onSubmit={handleSubmit} className="auth-form">
            <div className="auth-field">
                <label
                    htmlFor="display_name"
                    className="auth-label"
                >
                    Nombre
                </label>

                <div className="auth-input-wrapper">
                    <span className="auth-input-icon">
                        <FiUser size={15} />
                    </span>

                    <input
                        id="display_name"
                        type="text"
                        className="auth-input has-icon"
                        placeholder="Tu nombre"
                        value={form.display_name}
                        onChange={(e) =>
                            setForm({
                                ...form,
                                display_name: e.target.value,
                            })
                        }
                    />
                </div>
            </div>

            <div className="auth-field">
                <label htmlFor="email" className="auth-label">
                    Correo electrónico
                </label>

                <div className="auth-input-wrapper">
                    <span className="auth-input-icon">
                        <FiMail size={15} />
                    </span>

                    <input
                        id="email"
                        type="email"
                        required
                        autoComplete="email"
                        className="auth-input has-icon"
                        placeholder="correo@ejemplo.com"
                        value={form.email}
                        onChange={(e) =>
                            setForm({
                                ...form,
                                email: e.target.value,
                            })
                        }
                    />
                </div>
            </div>

            <div className="auth-field">
                <label htmlFor="password" className="auth-label">
                    Contraseña
                </label>

                <div className="auth-input-wrapper">
                    <span className="auth-input-icon">
                        <FiLock size={15} />
                    </span>

                    <input
                        id="password"
                        type={showPassword ? "text" : "password"}
                        required
                        minLength={6}
                        autoComplete="new-password"
                        className="auth-input has-icon has-action"
                        placeholder="••••••••"
                        value={form.password}
                        onChange={(e) =>
                            setForm({
                                ...form,
                                password: e.target.value,
                            })
                        }
                    />

                    <button
                        type="button"
                        className="auth-input-action"
                        onClick={() =>
                            setShowPassword(!showPassword)
                        }
                        aria-label={
                            showPassword
                                ? "Ocultar contraseña"
                                : "Mostrar contraseña"
                        }
                    >
                        {showPassword ? (
                            <FiEyeOff size={15} />
                        ) : (
                            <FiEye size={15} />
                        )}
                    </button>
                </div>

                <p className="auth-help">
                    Mínimo 6 caracteres.
                </p>
            </div>

            {error && (
                <p role="alert" className="auth-error">
                    {error}
                </p>
            )}

            <button
                type="submit"
                disabled={loading}
                className="auth-button"
            >
                {loading ? "Creando cuenta…" : "Crear cuenta"}
            </button>

            <p className="auth-register">
                ¿Ya tienes una cuenta?{" "}
                <a className="inline-block px-1 py-2 text-sm" href="/login">Inicia sesión</a>
            </p>

            <p className="auth-register" style={{ marginTop: "-10px" }}>
                ¿Tenés una tienda?{" "}
                <a className="inline-block px-1 py-2 text-sm" href="/registro/negocio">
                    Regístrate como negocio
                </a>
            </p>
        </form>
    );
}