import { useState, useEffect } from "react";

import { api, Logo, Trace, useTask, Data } from "./ui";
import { ArrowRight } from "lucide-react";
export default function Auth() {
  const [mode, change] = useState("login"),
    [token, save] = useState("");
  const [factor, requireFactor] = useState(false);
  const [email, setEmail] = useState("");
  const { notice, busy, run, set } = useTask();
  useEffect(() => {
    const [action, value] = location.hash.slice(1).split("=");
    if (["verify", "reset"].includes(action)) {
      change(action);
      save(value);
    }
  }, []);
  const title: Data = {
    register: "Send verification link",
    login: "Sign in",
    adminCode: "Verify administrator code",
    forgot: "Send email link",
    reset: "Reset password",
    verify: "Finish registration",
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
          key={mode}
          onSubmit={(event) => {
            event.preventDefault();
            const data = Object.fromEntries(new FormData(event.currentTarget));
            run(async () => {
              const r = await api(mode, { ...data, token });
              if (r.challenge) {
                requireFactor(!!r.authenticator);
                save(r.challenge);
                change("adminCode");
                return;
              }
              if (r.message) {
                set(r.message);
                change("login");
                setEmail(r.email || String(data.email || ""));
                save("");
                history.replaceState(null, "", location.pathname);
              } else location.replace(r.admin ? "/admin" : "/");
            });
          }}
        >
          <div>
            <span className="eyebrow">MediChronicle</span>
            <h2 className="text-3xl mt-2">
              {mode === "login" ? "Welcome back" : title[mode]}
            </h2>
          </div>
          {notice}
          {mode === "register" && (
            <p>
              We’ll email a link so you can choose your name and password. No
              account is created until you finish.
            </p>
          )}
          {mode === "forgot" && (
            <p>
              Use this link to set a new password and verify an existing
              account.
            </p>
          )}
          {mode === "verify" && (
            <label>
              Full name
              <input required name="name" autoComplete="name" maxLength={80} />
            </label>
          )}
          {mode === "login" || mode === "forgot" || mode === "register" ? (
            <label>
              Email address
              <input
                required
                type="email"
                placeholder="you@example.com"
                name="email"
                autoComplete="username"
                defaultValue={email}
              />
            </label>
          ) : null}
          {mode === "adminCode" && (
            <label>
              Enter the eight-digit code sent to your administrator email. It
              expires in five minutes.
              <input
                name="code"
                required
                autoComplete="one-time-code"
                inputMode="numeric"
                pattern="[0-9]{8}"
                maxLength={8}
              />
            </label>
          )}
          {mode === "adminCode" && factor && (
            <label>
              Authenticator app code
              <input
                required
                name="authenticator"
                inputMode="numeric"
                pattern="[0-9]{6}"
                maxLength={6}
              />
            </label>
          )}
          {!["forgot", "register", "adminCode"].includes(mode) && (
            <label>
              Password
              <input
                required
                type="password"
                minLength={6}
                maxLength={128}
                placeholder="At least 6 characters"
                name="password"
                autoComplete={
                  mode === "login" ? "current-password" : "new-password"
                }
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
              Password recovery or email verification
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
                save("");
                history.replaceState(null, "", location.pathname);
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
