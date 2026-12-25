import React, { useState } from "react";
import { Link } from "react-router-dom";

import { useAuth } from "../context/AuthContext";

function RegisterPage() {
  const {
    register,
    sendEmailVerificationCode,
    sendPhoneRegistrationCode,
    registerWithPhone,
  } = useAuth();
  const [signupMethod, setSignupMethod] = useState("email");
  const [name, setName] = useState("");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [phoneNumber, setPhoneNumber] = useState("");
  const [verificationCode, setVerificationCode] = useState("");
  const [emailCodeSent, setEmailCodeSent] = useState(false);
  const [phoneCodeSent, setPhoneCodeSent] = useState(false);
  const [phoneDiscoverable, setPhoneDiscoverable] = useState(false);
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event) {
    event.preventDefault();
    setError("");
    setNotice("");
    setSubmitting(true);
    try {
      if (signupMethod === "email") {
        if (!emailCodeSent) {
          const response = await sendEmailVerificationCode(email.trim(), "signup");
          setEmailCodeSent(true);
          setNotice(response.data.message);
        } else {
          await register(
            name,
            username,
            email.trim(),
            password,
            verificationCode.trim()
          );
        }
      } else if (!phoneCodeSent) {
        const response = await sendPhoneRegistrationCode(phoneNumber.trim());
        setPhoneCodeSent(true);
        setNotice(response.data.message);
      } else {
        await registerWithPhone({
          name,
          username,
          phoneNumber: phoneNumber.trim(),
          password,
          code: verificationCode.trim(),
          phoneDiscoverable,
        });
      }
    } catch (error) {
      setError(error.response?.data?.message || "Could not create account");
    } finally {
      setSubmitting(false);
    }
  }

  async function resendVerificationCode() {
    setError("");
    setNotice("");
    setSubmitting(true);
    try {
      const response =
        signupMethod === "email"
          ? await sendEmailVerificationCode(email.trim(), "signup")
          : await sendPhoneRegistrationCode(phoneNumber.trim());
      setVerificationCode("");
      setNotice(response.data.message);
    } catch (requestError) {
      setError(requestError.response?.data?.message || "Could not send a new verification code");
    } finally {
      setSubmitting(false);
    }
  }

  function chooseSignupMethod(method) {
    setSignupMethod(method);
    setError("");
    setNotice("");
    setEmailCodeSent(false);
    setPhoneCodeSent(false);
    setVerificationCode("");
    if (method === "phone" && !username.trim()) {
      setUsername(`meow_${Math.random().toString(36).slice(2, 8)}`);
    }
  }

  return (
    <div className="auth-page">
      <form className="auth-card" onSubmit={handleSubmit}>
        <h1>Create account</h1>
        {error && <p className="error">{error}</p>}
        {notice && <p className="settings-notice">{notice}</p>}
        <div className="signup-method-switch" role="group" aria-label="Sign-up method">
          <button
            type="button"
            className={signupMethod === "email" ? "active" : ""}
            aria-pressed={signupMethod === "email"}
            onClick={() => chooseSignupMethod("email")}
          >
            Email
          </button>
          <button
            type="button"
            className={signupMethod === "phone" ? "active" : ""}
            aria-pressed={signupMethod === "phone"}
            onClick={() => chooseSignupMethod("phone")}
          >
            Phone
          </button>
        </div>
        <label htmlFor="register-name">Name</label>
        <input
          id="register-name"
          value={name}
          onChange={(event) => setName(event.target.value)}
          required
        />
        <label htmlFor="register-username">Username</label>
        <input
          id="register-username"
          value={username}
          onChange={(event) => setUsername(event.target.value.toLowerCase())}
          minLength={3}
          maxLength={24}
          pattern="[a-zA-Z0-9_]{3,24}"
          placeholder="e.g. aarav_sharma"
          required
        />
        <small>3–24 letters, numbers, or underscores. Usernames are unique and searchable.</small>
        {signupMethod === "email" ? (
          <>
            <label htmlFor="register-email">Email (Gmail or another email address)</label>
            <input
              id="register-email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(event) => {
                setEmail(event.target.value);
                if (emailCodeSent) {
                  setEmailCodeSent(false);
                  setVerificationCode("");
                  setNotice("");
                }
              }}
              required
            />
            <small>A one-time code is required before your account is created.</small>
            {emailCodeSent && (
              <>
                <label htmlFor="register-email-code">Email verification code</label>
                <input
                  id="register-email-code"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  pattern="[0-9]{6}"
                  maxLength={6}
                  value={verificationCode}
                  onChange={(event) => setVerificationCode(event.target.value)}
                  required
                />
                <small>The code expires in 10 minutes.</small>
                <button
                  type="button"
                  className="secondary-button"
                  disabled={submitting}
                  onClick={resendVerificationCode}
                >
                  Resend code
                </button>
              </>
            )}
          </>
        ) : (
          <>
            <label htmlFor="register-phone">Phone number with country code</label>
            <input
              id="register-phone"
              type="tel"
              autoComplete="tel"
              value={phoneNumber}
              onChange={(event) => {
                setPhoneNumber(event.target.value);
                if (phoneCodeSent) {
                  setPhoneCodeSent(false);
                  setVerificationCode("");
                  setNotice("");
                }
              }}
              placeholder="+14155550123"
              pattern="\+[1-9][0-9]{7,14}"
              required
            />
            <small>Use international format with +country code. SMS delivery depends on Twilio Verify coverage in that country.</small>
            {phoneCodeSent && (
              <>
                <label htmlFor="register-phone-code">SMS verification code</label>
                <input
                  id="register-phone-code"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  pattern="[0-9]{4,10}"
                  maxLength={10}
                  value={verificationCode}
                  onChange={(event) => setVerificationCode(event.target.value)}
                  required
                />
                <button
                  type="button"
                  className="secondary-button"
                  disabled={submitting}
                  onClick={resendVerificationCode}
                >
                  Resend SMS code
                </button>
                <label className="signup-phone-discoverable">
                  <input
                    type="checkbox"
                    checked={phoneDiscoverable}
                    onChange={(event) => setPhoneDiscoverable(event.target.checked)}
                  />
                  Let people find me by this verified number
                </label>
                <small>Your number is searchable only if you opt in.</small>
              </>
            )}
          </>
        )}
        <label htmlFor="register-password">Password</label>
        <input
          id="register-password"
          type="password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          required
          minLength={8}
        />
        <button type="submit" disabled={submitting}>
          {submitting
            ? "Please wait…"
            : signupMethod === "phone"
              ? phoneCodeSent
                ? "Verify & create account"
                : "Send verification code"
              : emailCodeSent
                ? "Verify & create account"
                : "Send verification code"}
        </button>
        <p>
          Already have an account? <Link to="/login">Log in</Link>
        </p>
      </form>
    </div>
  );
}

export default RegisterPage;
