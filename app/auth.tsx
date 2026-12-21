import { useState, useEffect } from "react";
import { useForm } from "react-hook-form";
import { api, Logo, Trace, useTask, Data } from "./ui";
import { ArrowRight } from "lucide-react";
export default function Auth() {
  const [mode, change] = useState("login"),
    [token, save] = useState("");
  const { register, handleSubmit, reset } = useForm<Data>({
    shouldUnregister: true,
  });
  const { notice, busy, run, set } = useTask();
  useEffect(() => {
    const [action, value] = location.hash.slice(1).split("=");
    if (["verify", "reset"].includes(action)) {
      change(action);
      save(value);
    }
  }, []);
  const title: Data = {
    register: "Create account",
    login: "Sign in",
    forgot: "Send email link",
    reset: "Reset password",
    verify: "Verify email",
  };
  return (
    <div className="auth">
      <section className="hero">
        <Logo />
        <Trace />
        <h1>
          One Patient.
          <br />
          One Medical History.
          <br />
          <span className="text-teal-200">Every Doctor Connected.</span>
        </h1>
        <p className="mt-6 max-w-md text-lg">
          Keep your family’s visits, lab reports and medications together. Share
          selected records with a doctor for as long as you choose.
        </p>
      </section>
      <section>
        <form
          className="stack"
          onSubmit={handleSubmit((data) =>
            run(async () => {
              const r = await api(mode, { ...data, token });
              if (r.message) {
                set(r.message);
                change("login");
                reset();
                history.replaceState(null, "", location.pathname);
              } else location.replace(r.admin ? "/admin" : "/");
            }),
          )}
        >
          <div>
            <span className="eyebrow">MediChronicle</span>
            <h2 className="text-3xl mt-2">
              {mode === "login" ? "Welcome back" : title[mode]}
            </h2>
          </div>
          {notice}
          {mode === "register" && (
            <label>
              Full name
              <input required {...register("name")} />
            </label>
          )}
          {!token ||
          mode === "login" ||
          mode === "forgot" ||
          mode === "register" ? (
            <label>
              Email address
              <input
                required
                type="email"
                placeholder="you@example.com"
                {...register("email")}
              />
            </label>
          ) : null}
          {!["forgot", "verify"].includes(mode) && (
            <label>
              Password
              <input
                required
                type="password"
                minLength={12}
                maxLength={128}
                placeholder="At least 12 characters"
                {...register("password")}
              />
            </label>
          )}
          <button className="primary" disabled={busy}>
            {title[mode]} <ArrowRight size={18} />
          </button>
          {mode === "login" && (
            <button
              type="button"
              className="border-0"
              onClick={() => change("forgot")}
            >
              Forgot password or need verification?
            </button>
          )}
          <div className="line spread">
            <p>
              {mode === "login"
                ? "New to MediChronicle?"
                : "Already registered?"}
            </p>
            <button
              type="button"
              onClick={() => {
                change(mode === "login" ? "register" : "login");
                reset();
                set("");
              }}
            >
              {mode === "login" ? "Create account" : "Sign in"}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
