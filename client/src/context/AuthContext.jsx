import React, { createContext, useContext, useEffect, useState } from "react";
import axios from "axios";

const AuthContext = createContext();
const API_URL = import.meta.env.VITE_API_URL || "http://localhost:5000";

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const token = sessionStorage.getItem("chatToken");

    if (!token) {
      setLoading(false);
      return;
    }

    axios
      .get(`${API_URL}/api/auth/me`, {
        headers: { Authorization: `Bearer ${token}` },
      })
      .then((response) => setUser(response.data.user))
      .catch((error) => {
        console.log("Could not restore login:", error.message);
        sessionStorage.removeItem("chatToken");
      })
      .finally(() => setLoading(false));
  }, []);

  async function register(name, username, email, password, code) {
    const response = await axios.post(`${API_URL}/api/auth/register`, {
      name,
      username,
      email,
      password,
      code,
    });
    sessionStorage.setItem("chatToken", response.data.token);
    setUser(response.data.user);
  }

  async function sendEmailVerificationCode(email, purpose) {
    return axios.post(`${API_URL}/api/auth/email/verification`, { email, purpose });
  }

  async function recoverUsername(email, code) {
    return axios.post(`${API_URL}/api/auth/recover/username`, { email, code });
  }

  async function resetPasswordByEmail(email, code, newPassword) {
    return axios.post(`${API_URL}/api/auth/recover/password`, {
      email,
      code,
      newPassword,
    });
  }

  async function sendPhoneRegistrationCode(phoneNumber) {
    return axios.post(`${API_URL}/api/auth/phone/verification`, { phoneNumber });
  }

  async function registerWithPhone({
    name,
    username,
    phoneNumber,
    password,
    code,
    phoneDiscoverable,
  }) {
    const response = await axios.post(`${API_URL}/api/auth/register/phone`, {
      name,
      username,
      phoneNumber,
      password,
      code,
      phoneDiscoverable,
    });
    sessionStorage.setItem("chatToken", response.data.token);
    setUser(response.data.user);
  }

  async function login(email, password) {
    const response = await axios.post(`${API_URL}/api/auth/login`, {
      email,
      password,
    });
    sessionStorage.setItem("chatToken", response.data.token);
    setUser(response.data.user);
  }

  async function updateProfile(updates) {
    const token = sessionStorage.getItem("chatToken");
    const response = await axios.patch(`${API_URL}/api/users/me`, updates, {
      headers: { Authorization: `Bearer ${token}` },
    });
    setUser(response.data.user);
    return response.data.user;
  }

  async function updatePassword(currentPassword, newPassword) {
    const token = sessionStorage.getItem("chatToken");
    const response = await axios.patch(
      `${API_URL}/api/auth/password`,
      { currentPassword, newPassword },
      { headers: { Authorization: `Bearer ${token}` } }
    );
    sessionStorage.setItem("chatToken", response.data.token);
    setUser(response.data.user);
    return response.data.user;
  }

  function applyUserUpdate(updatedUser) {
    setUser((current) => ({ ...current, ...updatedUser }));
  }

  function logout() {
    sessionStorage.removeItem("chatToken");
    setUser(null);
  }

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        register,
        sendEmailVerificationCode,
        recoverUsername,
        resetPasswordByEmail,
        sendPhoneRegistrationCode,
        registerWithPhone,
        login,
        logout,
        updateProfile,
        updatePassword,
        applyUserUpdate,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
