import React, { useState } from "react";
import { Link } from "react-router-dom";

import { useAuth } from "../context/AuthContext";

function ForgotAccountPage() {
  const {
    sendEmailVerificationCode,
    recoverUsername,
    resetPasswordByEmail,
  } = useAuth();
  const [mode, setMode] = useState("username");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [codeSent, setCodeSent] = useState(false);
  const [username, setUsername] = useState("");
  const [complete, setComplete] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function requestCode() {
    const purpose = mode === "username" ? "recover_username" : "reset_password";
    const response = await sendEmailVerificationCode(email.trim(), purpose);
    setCodeSent(true);
    setCode("");
    setNotice(response.data.message);
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setError("");
    setNotice("");
    setSubmitting(true);
    try {
      if (!codeSent) {
        await requestCode();
      } else if (mode === "username") {
        const response = await recoverUsername(email.trim(), code.trim());
        setUsername(response.data.username);
        setComplete(true);
      } else {
        const response = await resetPasswordByEmail(
          email.trim(),
          code.trim(),
          newPassword
        );
        setNotice(response.data.message);
        setComplete(true);
      }
    } catch (requestError) {
      setError(requestError.response?.data?.message || "Could not complete account recovery");
    } finally {
      setSubmitting(false);
    }
  }

  function chooseMode(nextMode) {
    setMode(nextMode);
    setCode("");
    setNewPassword("");
    setCodeSent(false);
    setUsername("");
    setComplete(false);
    setError("");
    setNotice("");
  }

  return (
    <div className="auth-page">
      <form className="auth-card" onSubmit={handleSubmit}>
        <h1>Recover your account</h1>
        <div className="signup-method-switch" role="group" aria-label="Recovery option">
          <button
            type="button"
            className={mode === "username" ? "active" : ""}
            aria-pressed={mode === "username"}
            onClick={() => chooseMode("username")}
          >
            Find username
          </button>
          <button
            type="button"
            className={mode === "password" ? "active" : ""}
            aria-pressed={mode === "password"}
            onClick={() => chooseMode("password")}
          >
            Reset password
          </button>
        </div>
        {error && <p className="error" role="alert">{error}</p>}
        {notice && <p className="settings-notice" role="status">{notice}</p>}
        {!complete ? (
          <>
            <label htmlFor="recovery-email">Account email</label>
            <input
              id="recovery-email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(event) => {
                setEmail(event.target.value);
                setCodeSent(false);
                setCode("");
                setComplete(false);
                setNotice("");
              }}
              required
              disabled={codeSent}
            />
            {codeSent && (
              <>
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => {
                    setCodeSent(false);
                    setCode("");
                    setNotice("");
                  }}
                >
                  Change email
                </button>
                <label htmlFor="recovery-code">Email verification code</label>
                <input
                  id="recovery-code"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  pattern="[0-9]{6}"
                  maxLength={6}
                  value={code}
                  onChange={(event) => setCode(event.target.value)}
                  required
                />
                {mode === "password" && (
                  <>
                    <label htmlFor="recovery-password">New password</label>
                    <input
                      id="recovery-password"
                      type="password"
                      autoComplete="new-password"
                      minLength={8}
                      value={newPassword}
                      onChange={(event) => setNewPassword(event.target.value)}
                      required
                    />
                  </>
                )}
              </>
            )}
            <button type="submit" disabled={submitting}>
              {submitting
                ? "Please wait…"
                : !codeSent
                  ? "Send verification code"
                  : mode === "username"
                    ? "Find username"
                    : "Reset password"}
            </button>
            {codeSent && (
              <button
                type="button"
                className="secondary-button"
                disabled={submitting}
                onClick={async () => {
                  setError("");
                  setNotice("");
                  setSubmitting(true);
                  try {
                    await requestCode();
                  } catch (requestError) {
                    setError(
                      requestError.response?.data?.message ||
                        "Could not send a new verification code"
                    );
                  } finally {
                    setSubmitting(false);
                  }
                }}
              >
                Resend code
              </button>
            )}
          </>
        ) : (
          <>
            {mode === "username" && (
              <p role="status">Your username is <strong>@{username}</strong>.</p>
            )}
            <p>
              <Link to="/login">Return to log in</Link>
            </p>
          </>
        )}
        {!complete && (
          <p>
            Remembered it? <Link to="/login">Log in</Link>
          </p>
        )}
      </form>
    </div>
  );
}

export default ForgotAccountPage;
