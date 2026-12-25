import React from "react";
import axios from "axios";
import { useEffect, useRef, useState } from "react";
import { io } from "socket.io-client";
import { useAuth } from "../context/AuthContext";

const API_URL = import.meta.env.VITE_API_URL || "http://localhost:5000";
const siteThemes = ["aurora", "starlight", "matcha", "sunset", "cyberpunk"];

function getDisplayName(profile) {
  return profile?.nickname?.trim() || profile?.name || "Chat member";
}

function getSharedNickname(conversation, memberId) {
  return conversation?.sharedNicknames?.[memberId]?.trim() || "";
}

function getPinnedMessageLabel(message) {
  if (message.text?.trim()) return message.text.trim();
  if (message.kind === "image") return "Photo";
  if (message.kind === "document") return message.attachmentName || "Document";
  if (message.kind === "audio") return "Voice note";
  if (message.kind === "location") return "Shared location";
  if (message.kind === "poll") return `Poll: ${message.poll?.question || "Poll"}`;
  return "Message";
}

function Avatar({ profile, size = "normal" }) {
  const label = getDisplayName(profile);
  return profile?.avatarUrl ? (
    <img
      className={`avatar avatar-${size}`}
      src={profile.avatarUrl}
      alt={`${label}'s profile`}
    />
  ) : (
    <span className={`avatar avatar-${size} avatar-fallback`} aria-label={label}>
      {label.slice(0, 1).toUpperCase()}
    </span>
  );
}

function DashboardPage() {
  const { user, logout, updateProfile, updatePassword, applyUserUpdate } = useAuth();
  const [search, setSearch] = useState("");
  const [users, setUsers] = useState([]);
  const [friends, setFriends] = useState([]);
  const [incomingRequests, setIncomingRequests] = useState([]);
  const [outgoingRequests, setOutgoingRequests] = useState([]);
  const [showFindPeople, setShowFindPeople] = useState(false);
  const [peopleNotice, setPeopleNotice] = useState("");
  const [conversations, setConversations] = useState([]);
  const [currentChat, setCurrentChat] = useState(null);
  const [messages, setMessages] = useState([]);
  const [messageText, setMessageText] = useState("");
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const socketRef = useRef(null);
  const [onlineUsers, setOnlineUsers] = useState([]);
  const [typingUsers, setTypingUsers] = useState([]);
  const [showGroupForm, setShowGroupForm] = useState(false);
  const [groupName, setGroupName] = useState("");
  const [groupMemberIds, setGroupMemberIds] = useState([]);
  const [addingGroupMembers, setAddingGroupMembers] = useState(false);
  const [newMemberIds, setNewMemberIds] = useState([]);
  const [uploading, setUploading] = useState(false);
  const [recordingVoice, setRecordingVoice] = useState(false);
  const [showNicknameEditor, setShowNicknameEditor] = useState(false);
  const [nicknameDraft, setNicknameDraft] = useState("");
  const [showPollForm, setShowPollForm] = useState(false);
  const [pollQuestion, setPollQuestion] = useState("");
  const [pollOptions, setPollOptions] = useState(["", ""]);
  const [pinnedMessages, setPinnedMessages] = useState([]);
  const [messageMenuId, setMessageMenuId] = useState(null);
  const [chatFullscreen, setChatFullscreen] = useState(false);
  const typingTimeoutRef = useRef(null);
  const currentChatRef = useRef(null);
  const messagePressRef = useRef(null);
  const recorderRef = useRef(null);
  const voiceStreamRef = useRef(null);
  const recordingTimeoutRef = useRef(null);
  const [chatError, setChatError] = useState("");
  const [socketConnected, setSocketConnected] = useState(false);
  const [activePanel, setActivePanel] = useState("messages");
  const [plans, setPlans] = useState([]);
  const [upcomingPlans, setUpcomingPlans] = useState([]);
  const [showPlanForm, setShowPlanForm] = useState(false);
  const [planTitle, setPlanTitle] = useState("");
  const [planDetails, setPlanDetails] = useState("");
  const [planDate, setPlanDate] = useState("");
  const [showProfile, setShowProfile] = useState(false);
  const [friendProfile, setFriendProfile] = useState(null);
  const [friendProfileContext, setFriendProfileContext] = useState(null);
  const [showSettings, setShowSettings] = useState(false);
  const [settingsSection, setSettingsSection] = useState("account");
  const [blockedAccounts, setBlockedAccounts] = useState([]);
  const [spamConversations, setSpamConversations] = useState([]);
  const [reports, setReports] = useState([]);
  const [blockTargetId, setBlockTargetId] = useState("");
  const [reportType, setReportType] = useState("account");
  const [reportUserId, setReportUserId] = useState("");
  const [reportReason, setReportReason] = useState("spam");
  const [reportDetails, setReportDetails] = useState("");
  const [reportSubmitting, setReportSubmitting] = useState(false);
  const [passwordDraft, setPasswordDraft] = useState({
    current: "",
    next: "",
    confirm: "",
  });
  const [passwordSaving, setPasswordSaving] = useState(false);
  const [settingsNotice, setSettingsNotice] = useState("");
  const [settingsError, setSettingsError] = useState("");
  const [phoneDraft, setPhoneDraft] = useState(user.phoneNumber || "");
  const [verificationCode, setVerificationCode] = useState("");
  const [phoneCodeSent, setPhoneCodeSent] = useState(false);
  const [phoneSending, setPhoneSending] = useState(false);
  const [phoneVerifying, setPhoneVerifying] = useState(false);
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [profileDraft, setProfileDraft] = useState({
    name: user.name || "",
    username: user.username || "",
    nickname: user.nickname || "",
    bio: user.bio || "",
    avatarUrl: user.avatarUrl || "",
  });
  const [profileSaving, setProfileSaving] = useState(false);
  const [theme, setTheme] = useState(() => {
    const savedTheme = localStorage.getItem("sapphire-site-theme");
    return siteThemes.includes(savedTheme) ? savedTheme : "aurora";
  });
  const [chatThemes, setChatThemes] = useState(() =>
    JSON.parse(localStorage.getItem(`sapphire-chat-themes-${user._id}`) || "{}")
  );
  const [pushEnabled, setPushEnabled] = useState(false);
  const reminderRefreshRef = useRef(null);

  const token = sessionStorage.getItem("chatToken");
  const headers = { Authorization: `Bearer ${token}` };

  async function loadSocialData() {
    try {
      const [friendsResponse, requestsResponse] = await Promise.all([
        axios.get(`${API_URL}/api/friends`, { headers }),
        axios.get(`${API_URL}/api/friends/requests`, { headers }),
      ]);
      setFriends(friendsResponse.data);
      setIncomingRequests(requestsResponse.data.incoming);
      setOutgoingRequests(requestsResponse.data.outgoing);
    } catch (error) {
      console.log("Could not load friends and requests:", error.message);
    }
  }

  async function loadConversations() {
    try {
      const response = await axios.get(`${API_URL}/api/conversations`, { headers });
      setConversations(response.data);
    } catch (error) {
      console.log("Could not load conversations:", error.message);
    }
  }

  async function loadPlans(conversationId) {
    if (!conversationId) {
      setPlans([]);
      return;
    }
    try {
      const response = await axios.get(
        `${API_URL}/api/plans/conversation/${conversationId}`,
        { headers }
      );
      if (currentChatRef.current?._id === conversationId) {
        setPlans(response.data);
      }
    } catch (error) {
      console.log("Could not load plans:", error.message);
    }
  }

  async function loadUpcomingPlans() {
    try {
      const response = await axios.get(`${API_URL}/api/plans/reminders`, {
        headers,
      });
      setUpcomingPlans(response.data);
    } catch (error) {
      console.log("Could not load upcoming plans:", error.message);
    }
  }

  useEffect(() => {
    loadConversations();
    loadUpcomingPlans();
    loadSocialData();
  }, []);

  useEffect(() => {
    if (!showSettings) return;
    setSettingsError("");
    if (settingsSection === "blocked") {
      axios
        .get(`${API_URL}/api/users/blocked`, { headers })
        .then((response) => setBlockedAccounts(response.data))
        .catch((error) =>
          setSettingsError(error.response?.data?.message || "Could not load blocked accounts.")
        );
    } else if (settingsSection === "spam") {
      axios
        .get(`${API_URL}/api/conversations`, {
          headers,
          params: { folder: "spam" },
        })
        .then((response) => setSpamConversations(response.data))
        .catch((error) =>
          setSettingsError(error.response?.data?.message || "Could not load spam.")
        );
    } else if (settingsSection === "reports") {
      axios
        .get(`${API_URL}/api/reports/mine`, { headers })
        .then((response) => setReports(response.data))
        .catch((error) =>
          setSettingsError(error.response?.data?.message || "Could not load reports.")
        );
    }
  }, [showSettings, settingsSection, token]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem("sapphire-site-theme", theme);
  }, [theme]);

  useEffect(() => {
    localStorage.setItem(`sapphire-chat-themes-${user._id}`, JSON.stringify(chatThemes));
  }, [chatThemes, user._id]);

  useEffect(
    () => () => {
      clearTimeout(recordingTimeoutRef.current);
      if (recorderRef.current) {
        recorderRef.current.onstop = null;
        if (recorderRef.current.state === "recording") recorderRef.current.stop();
      }
      voiceStreamRef.current?.getTracks().forEach((track) => track.stop());
    },
    []
  );

  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    navigator.serviceWorker
      .getRegistration("/service-worker.js")
      .then((registration) => registration?.pushManager.getSubscription())
      .then((subscription) => {
        setPushEnabled(Boolean(subscription));
        if (subscription) sessionStorage.setItem("pushEnabled", "true");
      })
      .catch((error) =>
        console.log("Could not check reminder subscription:", error.message)
      );
  }, []);

  useEffect(() => {
    loadPlans(currentChat?._id);
    setActivePanel("messages");
  }, [currentChat?._id]);

  useEffect(() => {
    const refresh = () => {
      loadUpcomingPlans();
      loadPlans(currentChatRef.current?._id);
    };
    reminderRefreshRef.current = window.setInterval(refresh, 60_000);
    window.addEventListener("focus", refresh);
    return () => {
      window.clearInterval(reminderRefreshRef.current);
      window.removeEventListener("focus", refresh);
    };
  }, []);

  useEffect(() => {
    if (!("Notification" in window) || Notification.permission !== "granted") {
      return;
    }
    if (sessionStorage.getItem("pushEnabled") === "true") return;

    const notified = new Set(
      JSON.parse(sessionStorage.getItem("shownPlanReminders") || "[]")
    );
    const now = Date.now();
    upcomingPlans.forEach((plan) => {
      if (
        new Date(plan.reminderAt).getTime() <= now &&
        new Date(plan.scheduledAt).getTime() > now &&
        !notified.has(plan._id)
      ) {
        new Notification(`Reminder: ${plan.title}`, {
          body: `Your plan starts ${new Date(plan.scheduledAt).toLocaleString()}.`,
          icon: "/icon.svg",
          tag: `plan-${plan._id}`,
        });
        notified.add(plan._id);
      }
    });
    sessionStorage.setItem("shownPlanReminders", JSON.stringify([...notified]));
  }, [upcomingPlans]);

  useEffect(() => {
    currentChatRef.current = currentChat;
  }, [currentChat]);

  useEffect(() => {
    const socket = io(API_URL, {
      auth: { token },
    });
    socketRef.current = socket;

    const joinCurrentConversation = () => {
      const conversationId = currentChatRef.current?._id;
      if (!conversationId) return;
      socket.emit("join_room", conversationId, (response) => {
        if (response?.error) {
          console.log("Could not join room:", response.error);
        }
      });
    };

    socket.on("receive_message", (message) => {
      const messageConversation =
        typeof message.conversation === "object"
          ? message.conversation._id
          : message.conversation;
      if (messageConversation !== currentChatRef.current?._id) return;
      socket.emit("mark_read", messageConversation);

      setMessages((current) => {
        if (current.some((item) => item._id === message._id)) {
          return current;
        }
        return [...current, message];
      });
    });

    socket.on("online_users", (ids) => setOnlineUsers(ids));

    socket.on("typing", ({ conversationId, userId, name }) => {
      if (conversationId === currentChatRef.current?._id && userId !== user._id) {
        setTypingUsers((current) => [...new Set([...current, name])]);
      }
    });

    socket.on("stop_typing", ({ conversationId, name }) => {
      if (conversationId === currentChatRef.current?._id) {
        setTypingUsers((current) => current.filter((item) => item !== name));
      }
    });

    socket.on("conversation_updated", (updatedConversation) => {
      if (updatedConversation?._id === currentChatRef.current?._id) {
        setCurrentChat(updatedConversation);
        currentChatRef.current = updatedConversation;
      }
      axios
        .get(`${API_URL}/api/conversations`, { headers })
        .then((response) => {
          setConversations(response.data);
          if (
            currentChatRef.current &&
            !response.data.some(
              (conversation) => conversation._id === currentChatRef.current?._id
            )
          ) {
            currentChatRef.current = null;
            setCurrentChat(null);
            setMessages([]);
            setPinnedMessages([]);
            setPlans([]);
          }
        })
        .catch((error) =>
          console.log("Could not refresh conversations:", error.message)
        );
      loadSocialData();
    });

    socket.on("friend_requests_updated", loadSocialData);
    socket.on("phone_settings_updated", (phoneSettings) => {
      applyUserUpdate(phoneSettings);
      setPhoneDraft(phoneSettings.phoneNumber || "");
    });

    socket.on("message_updated", (updatedMessage) => {
      setMessages((current) =>
        current.map((message) =>
          message._id === updatedMessage._id ? updatedMessage : message
        )
      );
      setPinnedMessages((current) =>
        updatedMessage.isPinned
          ? [
              updatedMessage,
              ...current.filter((message) => message._id !== updatedMessage._id),
            ]
          : current.filter((message) => message._id !== updatedMessage._id)
      );
    });

    socket.on("profile_updated", ({ userId, user: updatedUser }) => {
      if (userId === user._id) applyUserUpdate(updatedUser);
      setUsers((current) =>
        current.map((item) => (item._id === userId ? { ...item, ...updatedUser } : item))
      );
      setFriends((current) =>
        current.map((item) => (item._id === userId ? { ...item, ...updatedUser } : item))
      );
      setConversations((current) =>
        current.map((conversation) => ({
          ...conversation,
          members: conversation.members.map((member) =>
            member._id === userId ? { ...member, ...updatedUser } : member
          ),
        }))
      );
      setCurrentChat((current) =>
        current
          ? {
              ...current,
              members: current.members.map((member) =>
                member._id === userId ? { ...member, ...updatedUser } : member
              ),
            }
          : current
      );
    });

    socket.on("plans_updated", ({ conversationId }) => {
      loadPlans(conversationId);
      loadUpcomingPlans();
    });

    socket.on("connect", () => {
      setSocketConnected(true);
      joinCurrentConversation();
    });
    socket.on("disconnect", () => setSocketConnected(false));
    socket.on("connect_error", (error) => {
      console.log("Socket connection error:", error.message);
    });

    return () => {
      clearTimeout(typingTimeoutRef.current);
      socket.disconnect();
      socketRef.current = null;
      setSocketConnected(false);
    };
  }, [token, user._id]);

  useEffect(() => {
    if (!currentChat || !socketRef.current) return;
    setTypingUsers([]);
    if (socketRef.current.connected) {
      socketRef.current.emit("join_room", currentChat._id, (response) => {
        if (response?.error) {
          console.log("Could not join room:", response.error);
        }
      });
    }
  }, [currentChat]);

  useEffect(() => {
    if (!showFindPeople || !search.trim()) {
      setUsers([]);
      return undefined;
    }
    const timeout = setTimeout(async () => {
      try {
        const response = await axios.get(`${API_URL}/api/users`, {
          headers,
          params: { search },
        });
        setUsers(response.data);
      } catch (error) {
        console.log("Could not search users:", error.message);
      }
    }, 300);

    return () => clearTimeout(timeout);
  }, [search, showFindPeople]);

  useEffect(() => {
    if (!chatFullscreen) return undefined;
    function exitFullscreen(event) {
      if (event.key === "Escape") setChatFullscreen(false);
    }
    window.addEventListener("keydown", exitFullscreen);
    return () => window.removeEventListener("keydown", exitFullscreen);
  }, [chatFullscreen]);

  useEffect(() => {
    if (!friendProfileContext) return undefined;
    function dismissProfileContext(event) {
      if (
        event.target instanceof Element &&
        !event.target.closest(".friend-profile-context-menu")
      ) {
        setFriendProfileContext(null);
      }
    }
    function dismissOnEscape(event) {
      if (event.key === "Escape") setFriendProfileContext(null);
    }
    document.addEventListener("pointerdown", dismissProfileContext);
    window.addEventListener("keydown", dismissOnEscape);
    return () => {
      document.removeEventListener("pointerdown", dismissProfileContext);
      window.removeEventListener("keydown", dismissOnEscape);
    };
  }, [friendProfileContext]);

  useEffect(() => {
    if (!friendProfile) return undefined;
    function dismissProfile(event) {
      if (event.key === "Escape") setFriendProfile(null);
    }
    window.addEventListener("keydown", dismissProfile);
    return () => window.removeEventListener("keydown", dismissProfile);
  }, [friendProfile]);

  function openFriendProfile(profile) {
    setFriendProfileContext(null);
    setFriendProfile(profile);
  }

  function openFriendProfileContext(event, profile) {
    event.preventDefault();
    const menuWidth = 176;
    setFriendProfileContext({
      profile,
      x: Math.max(8, Math.min(event.clientX, window.innerWidth - menuWidth - 8)),
      y: Math.max(8, Math.min(event.clientY, window.innerHeight - 52)),
    });
  }

  function findDirectConversation(profileId) {
    const candidates = [currentChat, ...conversations];
    return candidates.find(
      (conversation) =>
        conversation &&
        !conversation.isGroup &&
        conversation.members?.some((member) => member._id === profileId)
    );
  }

  async function editFriendNickname(profile) {
    let conversation = findDirectConversation(profile._id);
    if (!conversation) conversation = await startConversation(profile);
    if (!conversation) return;
    if (currentChatRef.current?._id !== conversation._id) {
      await openConversation(conversation);
    }
    setNicknameDraft(getSharedNickname(conversation, profile._id));
    setShowNicknameEditor(true);
    setFriendProfile(null);
  }

  async function updateFriendChatTheme(profile, nextTheme) {
    let conversation = findDirectConversation(profile._id);
    if (!conversation) conversation = await startConversation(profile);
    if (!conversation) return;
    setChatThemes((current) => ({
      ...current,
      [conversation._id]: nextTheme,
    }));
  }

  function clearMessagePressTimer() {
    if (messagePressRef.current) {
      clearTimeout(messagePressRef.current.timeout);
      messagePressRef.current = null;
    }
  }

  function startMessageLongPress(message, event) {
    const touch = event.touches[0];
    if (!touch) return;
    clearMessagePressTimer();
    const press = { x: touch.clientX, y: touch.clientY, timeout: null };
    press.timeout = setTimeout(() => {
      setMessageMenuId(message._id);
      messagePressRef.current = null;
    }, 800);
    messagePressRef.current = press;
  }

  function moveMessageLongPress(event) {
    const touch = event.touches[0];
    const press = messagePressRef.current;
    if (
      touch &&
      press &&
      Math.hypot(touch.clientX - press.x, touch.clientY - press.y) > 10
    ) {
      clearMessagePressTimer();
    }
  }

  function showMessageMenu(message, event) {
    event.preventDefault();
    clearMessagePressTimer();
    setMessageMenuId(message._id);
  }

  async function openConversation(conversation) {
    const previousConversationId = currentChatRef.current?._id;
    if (previousConversationId && previousConversationId !== conversation._id) {
      clearTimeout(typingTimeoutRef.current);
      socketRef.current?.emit("stop_typing", previousConversationId);
      socketRef.current?.emit("leave_room", previousConversationId);
    }
    setCurrentChat(conversation);
    currentChatRef.current = conversation;
    setPage(1);
    setMessages([]);
    setPinnedMessages([]);
    setMessageMenuId(null);
    setChatFullscreen(false);
    setShowNicknameEditor(false);
    setShowPollForm(false);
    setChatError("");

    try {
      const [historyResponse, , pinnedResponse] = await Promise.all([
        axios.get(`${API_URL}/api/messages/${conversation._id}`, {
          headers,
          params: { page: 1, limit: 20 },
        }),
        axios.patch(`${API_URL}/api/conversations/${conversation._id}/read`, {}, {
          headers,
        }),
        axios.get(`${API_URL}/api/messages/${conversation._id}/pinned`, { headers }),
      ]);
      if (currentChatRef.current?._id !== conversation._id) return;
      setMessages(historyResponse.data.messages);
      setHasMore(historyResponse.data.hasMore);
      setPinnedMessages(pinnedResponse.data);
      await loadConversations();
    } catch (error) {
      console.log("Could not load messages:", error.message);
      setChatError("Could not load messages. Please try again.");
    }
  }

  async function startConversation(selectedUser) {
    try {
      const response = await axios.post(
        `${API_URL}/api/conversations`,
        { userId: selectedUser._id },
        { headers }
      );
      await loadConversations();
      setShowFindPeople(false);
      openConversation(response.data);
      return response.data;
    } catch (error) {
      console.log("Could not start conversation:", error.message);
      setChatError(error.response?.data?.message || "Could not start conversation.");
      return null;
    }
  }

  async function sendFriendRequest(profile) {
    setPeopleNotice("");
    setChatError("");
    try {
      await axios.post(
        `${API_URL}/api/friends/requests`,
        { userId: profile._id },
        { headers }
      );
      setPeopleNotice(`Request sent to ${getDisplayName(profile)}.`);
      await loadSocialData();
    } catch (error) {
      setChatError(error.response?.data?.message || "Could not send friend request.");
    }
  }

  async function respondToFriendRequest(request, action) {
    const person = request.sender;
    try {
      await axios.patch(
        `${API_URL}/api/friends/requests/${request._id}`,
        { action },
        { headers }
      );
      setPeopleNotice(
        action === "accept"
          ? `${getDisplayName(person)} is now your friend.`
          : `Request from ${getDisplayName(person)} declined.`
      );
      await loadSocialData();
      if (action === "accept") await loadConversations();
    } catch (error) {
      setChatError(error.response?.data?.message || "Could not update friend request.");
    }
  }

  function goHome() {
    currentChatRef.current = null;
    setCurrentChat(null);
    setMessages([]);
    setPinnedMessages([]);
    setMessageMenuId(null);
    setChatFullscreen(false);
    setPlans([]);
    setActivePanel("messages");
    setShowFindPeople(false);
    setShowSettings(false);
    setShowProfile(false);
  }

  async function sendPhoneVerification(event) {
    event.preventDefault();
    setPhoneSending(true);
    setSettingsError("");
    setSettingsNotice("");
    try {
      const response = await axios.post(
        `${API_URL}/api/users/me/phone/verification`,
        { phoneNumber: phoneDraft.trim() },
        { headers }
      );
      setSettingsNotice(response.data.message);
      setPhoneCodeSent(true);
    } catch (error) {
      setSettingsError(error.response?.data?.message || "Could not send a verification code.");
    } finally {
      setPhoneSending(false);
    }
  }

  async function verifyPhoneNumber(event) {
    event.preventDefault();
    setPhoneVerifying(true);
    setSettingsError("");
    setSettingsNotice("");
    try {
      const response = await axios.post(
        `${API_URL}/api/users/me/phone/verify`,
        { phoneNumber: phoneDraft.trim(), code: verificationCode },
        { headers }
      );
      applyUserUpdate(response.data);
      setVerificationCode("");
      setPhoneCodeSent(false);
      setSettingsNotice(response.data.message);
    } catch (error) {
      setSettingsError(error.response?.data?.message || "Could not verify this phone number.");
    } finally {
      setPhoneVerifying(false);
    }
  }

  async function removePhoneNumber() {
    setSettingsError("");
    try {
      await axios.delete(`${API_URL}/api/users/me/phone`, { headers });
      applyUserUpdate({
        phoneNumber: "",
        phoneVerifiedAt: null,
        phoneDiscoverable: false,
      });
      setPhoneDraft("");
      setVerificationCode("");
      setPhoneCodeSent(false);
      setSettingsNotice("Phone number removed.");
    } catch (error) {
      setSettingsError(error.response?.data?.message || "Could not remove your phone number.");
    }
  }

  async function setPhoneDiscoverability(enabled) {
    setSettingsError("");
    try {
      const updatedUser = await updateProfile({ phoneDiscoverable: enabled });
      setSettingsNotice(
        updatedUser.phoneDiscoverable
          ? "People who search your exact verified number can now find your profile."
          : "Phone lookup is turned off."
      );
    } catch (error) {
      setSettingsError(error.response?.data?.message || "Could not update phone lookup.");
    }
  }

  function submitAssistantQuestion(event) {
    event.preventDefault();
  }

  function openSettings(section = "account") {
    setSettingsSection(section);
    setSettingsNotice("");
    setSettingsError("");
    setShowSettings(true);
  }

  function openProfileEditor() {
    setShowSettings(false);
    setProfileDraft({
      name: user.name || "",
      username: user.username || "",
      nickname: user.nickname || "",
      bio: user.bio || "",
      avatarUrl: user.avatarUrl || "",
    });
    setShowProfile(true);
  }

  async function blockAccount(event) {
    event.preventDefault();
    if (!blockTargetId) return;
    try {
      await axios.post(`${API_URL}/api/users/${blockTargetId}/block`, {}, { headers });
      if (
        !currentChatRef.current?.isGroup &&
        currentChatRef.current?.members.some((member) => member._id === blockTargetId)
      ) {
        currentChatRef.current = null;
        setCurrentChat(null);
        setMessages([]);
        setPinnedMessages([]);
        setPlans([]);
      }
      setBlockTargetId("");
      setSettingsNotice("Account blocked. Their direct chat is hidden and they cannot message you.");
      const [blockedResponse, conversationsResponse, usersResponse] = await Promise.all([
        axios.get(`${API_URL}/api/users/blocked`, { headers }),
        axios.get(`${API_URL}/api/conversations`, { headers }),
        axios.get(`${API_URL}/api/users`, { headers }),
      ]);
      setBlockedAccounts(blockedResponse.data);
      setConversations(conversationsResponse.data);
      setUsers(usersResponse.data);
    } catch (error) {
      setSettingsError(error.response?.data?.message || "Could not block this account.");
    }
  }

  async function unblockAccount(account) {
    try {
      await axios.delete(`${API_URL}/api/users/${account._id}/block`, { headers });
      const [blockedResponse, usersResponse] = await Promise.all([
        axios.get(`${API_URL}/api/users/blocked`, { headers }),
        axios.get(`${API_URL}/api/users`, { headers }),
      ]);
      setBlockedAccounts(blockedResponse.data);
      setUsers(usersResponse.data);
      setSettingsNotice(`${getDisplayName(account)} is no longer blocked.`);
      await loadConversations();
    } catch (error) {
      setSettingsError(error.response?.data?.message || "Could not unblock this account.");
    }
  }

  async function updateSpamFolder(conversation, spam) {
    try {
      await axios.patch(
        `${API_URL}/api/conversations/${conversation._id}/spam`,
        { spam },
        { headers }
      );
      if (spam && currentChatRef.current?._id === conversation._id) {
        currentChatRef.current = null;
        setCurrentChat(null);
        setMessages([]);
        setPinnedMessages([]);
        setPlans([]);
      }
      const [spamResponse, conversationsResponse] = await Promise.all([
        axios.get(`${API_URL}/api/conversations`, {
          headers,
          params: { folder: "spam" },
        }),
        axios.get(`${API_URL}/api/conversations`, { headers }),
      ]);
      setSpamConversations(spamResponse.data);
      setConversations(conversationsResponse.data);
      setSettingsNotice(
        spam ? "Chat moved to Spam. You can restore it here." : "Chat restored to Chats."
      );
    } catch (error) {
      setSettingsError(error.response?.data?.message || "Could not update this chat.");
    }
  }

  async function submitReport(event) {
    event.preventDefault();
    setReportSubmitting(true);
    setSettingsError("");
    setSettingsNotice("");
    try {
      const response = await axios.post(
        `${API_URL}/api/reports`,
        {
          type: reportType,
          reason: reportReason,
          details: reportDetails,
          ...(reportType === "account" ? { reportedUserId: reportUserId } : {}),
        },
        { headers }
      );
      setReports((current) => [response.data.report, ...current]);
      setReportDetails("");
      setSettingsNotice("Report submitted privately for review.");
    } catch (error) {
      setSettingsError(error.response?.data?.message || "Could not submit your report.");
    } finally {
      setReportSubmitting(false);
    }
  }

  async function changePassword(event) {
    event.preventDefault();
    if (passwordDraft.next !== passwordDraft.confirm) {
      setSettingsError("The new passwords do not match.");
      return;
    }
    setPasswordSaving(true);
    setSettingsError("");
    setSettingsNotice("");
    try {
      await updatePassword(passwordDraft.current, passwordDraft.next);
      setPasswordDraft({ current: "", next: "", confirm: "" });
      setSettingsNotice("Password changed. Other signed-in sessions have been logged out.");
    } catch (error) {
      setSettingsError(error.response?.data?.message || "Could not change your password.");
    } finally {
      setPasswordSaving(false);
    }
  }

  async function loadOlderMessages() {
    if (!currentChat || !hasMore) return;

    const conversationId = currentChat._id;
    const nextPage = page + 1;
    try {
      const response = await axios.get(
        `${API_URL}/api/messages/${conversationId}`,
        { headers, params: { page: nextPage, limit: 20 } }
      );
      if (currentChatRef.current?._id !== conversationId) return;
      setMessages((current) => {
        const byId = new Map(
          [...response.data.messages, ...current].map((message) => [message._id, message])
        );
        return [...byId.values()].sort(
          (first, second) => new Date(first.createdAt) - new Date(second.createdAt)
        );
      });
      setPage(nextPage);
      setHasMore(response.data.hasMore);
    } catch (error) {
      console.log("Could not load older messages:", error.message);
      setChatError("Could not load older messages. Please try again.");
    }
  }

  function openPinnedMessage(message) {
    setMessages((current) => {
      if (current.some((item) => item._id === message._id)) return current;
      return [...current, message].sort(
        (first, second) => new Date(first.createdAt) - new Date(second.createdAt)
      );
    });
    window.setTimeout(
      () =>
        document
          .getElementById(`message-${message._id}`)
          ?.scrollIntoView({ behavior: "smooth", block: "center" }),
      50
    );
  }

  async function handleSendMessage(event) {
    event.preventDefault();
    if (!currentChat || !messageText.trim()) return;
    const text = messageText;
    setMessageText("");
    setChatError("");
    clearTimeout(typingTimeoutRef.current);
    socketRef.current?.emit("stop_typing", currentChat._id);

    if (!socketRef.current?.connected) {
      setMessageText(text);
      setChatError("Chat connection is unavailable. Reconnecting...");
      return;
    }

    socketRef.current.timeout(5000).emit(
      "send_message",
      { conversationId: currentChat._id, text },
      (error, response) => {
        if (error || response?.error) {
          const errorMessage = response?.error || "Message send timed out";
          console.log("Could not send message:", errorMessage);
          setMessageText(text);
          setChatError("Message was not sent. Please try again.");
        }
      }
    );
  }

  function handleMessageTextChange(event) {
    setMessageText(event.target.value);
    if (!currentChat) return;

    socketRef.current?.emit("typing", currentChat._id);
    clearTimeout(typingTimeoutRef.current);
    typingTimeoutRef.current = setTimeout(() => {
      socketRef.current?.emit("stop_typing", currentChat._id);
    }, 2000);
  }

  async function handleImageUpload(event) {
    const file = event.target.files[0];
    if (!file || !currentChat) return;
    const conversationId = currentChat._id;

    const formData = new FormData();
    formData.append("image", file);
    setUploading(true);

    try {
      const uploadResponse = await axios.post(
        `${API_URL}/api/upload/image`,
        formData,
        { headers: { ...headers, "Content-Type": "multipart/form-data" } }
      );
      if (!socketRef.current?.connected) {
        throw new Error("Chat connection is unavailable. Reconnecting...");
      }

      socketRef.current.timeout(5000).emit(
        "send_message",
        {
          conversationId,
          imageUrl: uploadResponse.data.imageUrl,
        },
        (error, response) => {
          if (error || response?.error) {
            const message = response?.error || "Message send timed out";
            setChatError(`Image uploaded but message was not sent: ${message}`);
          }
        }
      );
    } catch (error) {
      const message = error.response?.data?.message || error.message;
      console.log("Could not upload image:", message);
      setChatError(`Image upload failed: ${message}`);
    } finally {
      setUploading(false);
      event.target.value = "";
    }
  }

  async function sendRichMessage(conversationId, content) {
    const response = await axios.post(
      `${API_URL}/api/messages`,
      { conversationId, ...content },
      { headers }
    );
    if (currentChatRef.current?._id === conversationId) {
      setMessages((current) =>
        current.some((message) => message._id === response.data._id)
          ? current
          : [...current, response.data]
      );
    }
    setChatError("");
    return response.data;
  }

  async function uploadSharedFile(file, kind, conversationId = currentChat?._id) {
    if (!file || !conversationId) return;
    if (file.size > 15 * 1024 * 1024) {
      setChatError("Files must be 15 MB or smaller.");
      return;
    }

    const formData = new FormData();
    formData.append("file", file);
    setUploading(true);
    try {
      const uploadResponse = await axios.post(
        `${API_URL}/api/upload/file`,
        formData,
        { headers: { ...headers, "Content-Type": "multipart/form-data" } }
      );
      await sendRichMessage(conversationId, {
        kind,
        attachmentUrl: uploadResponse.data.fileUrl,
        attachmentName: uploadResponse.data.attachmentName,
        attachmentMimeType: uploadResponse.data.attachmentMimeType,
      });
    } catch (error) {
      const message = error.response?.data?.message || error.message;
      console.log("Could not share file:", message);
      setChatError(`Could not share file: ${message}`);
    } finally {
      setUploading(false);
    }
  }

  async function handleDocumentUpload(event) {
    const file = event.target.files[0];
    event.target.value = "";
    await uploadSharedFile(file, "document");
  }

  async function shareLocation() {
    if (!navigator.geolocation) {
      setChatError("Location sharing is not available in this browser.");
      return;
    }
    const conversationId = currentChat?._id;
    if (!conversationId) return;

    navigator.geolocation.getCurrentPosition(
      async ({ coords }) => {
        try {
          await sendRichMessage(conversationId, {
            kind: "location",
            location: {
              latitude: coords.latitude,
              longitude: coords.longitude,
            },
          });
        } catch (error) {
          setChatError(error.response?.data?.message || "Could not share this location.");
        }
      },
      (error) => {
        const message =
          error.code === error.PERMISSION_DENIED
            ? "Allow location access in your browser to share a one-time location."
            : "Could not get your location. Try again when you have a clear signal.";
        setChatError(message);
      },
      { enableHighAccuracy: false, timeout: 10_000, maximumAge: 30_000 }
    );
  }

  async function createPoll(event) {
    event.preventDefault();
    if (!currentChat) return;
    const options = pollOptions.map((option) => option.trim()).filter(Boolean);
    if (options.length < 2) {
      setChatError("Add at least two poll options.");
      return;
    }
    try {
      await sendRichMessage(currentChat._id, {
        kind: "poll",
        poll: { question: pollQuestion.trim(), options },
      });
      setPollQuestion("");
      setPollOptions(["", ""]);
      setShowPollForm(false);
    } catch (error) {
      setChatError(error.response?.data?.message || "Could not create this poll.");
    }
  }

  async function voteInPoll(message, optionId) {
    try {
      const response = await axios.post(
        `${API_URL}/api/messages/${message._id}/vote`,
        { optionId },
        { headers }
      );
      if (currentChatRef.current?._id === message.conversation) {
        setMessages((current) =>
          current.map((item) => (item._id === message._id ? response.data : item))
        );
      }
    } catch (error) {
      setChatError(error.response?.data?.message || "Could not save your vote.");
    }
  }

  async function togglePinnedMessage(message) {
    try {
      const response = await axios.patch(
        `${API_URL}/api/messages/${message._id}/pin`,
        { pinned: !message.isPinned },
        { headers }
      );
      if (currentChatRef.current?._id === message.conversation) {
        setMessages((current) =>
          current.map((item) => (item._id === message._id ? response.data : item))
        );
        setPinnedMessages((current) =>
          response.data.isPinned
            ? [response.data, ...current.filter((item) => item._id !== message._id)]
            : current.filter((item) => item._id !== message._id)
        );
      }
    } catch (error) {
      setChatError(error.response?.data?.message || "Could not update this pin.");
    }
  }

  async function toggleVoiceRecording() {
    if (recorderRef.current?.state === "recording") {
      recorderRef.current.stop();
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setChatError("Voice recording is not supported in this browser.");
      return;
    }

    const conversationId = currentChat?._id;
    if (!conversationId) return;
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      voiceStreamRef.current = stream;
      const mimeType =
        typeof MediaRecorder.isTypeSupported === "function"
          ? [
        "audio/webm;codecs=opus",
        "audio/webm",
        "audio/mp4",
        "audio/ogg",
            ].find((type) => MediaRecorder.isTypeSupported(type))
          : undefined;
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);
      const chunks = [];
      recorderRef.current = recorder;
      recorder.ondataavailable = (event) => {
        if (event.data.size) chunks.push(event.data);
      };
      recorder.onstop = async () => {
        clearTimeout(recordingTimeoutRef.current);
        stream.getTracks().forEach((track) => track.stop());
        voiceStreamRef.current = null;
        recorderRef.current = null;
        setRecordingVoice(false);
        const blob = new Blob(chunks, { type: recorder.mimeType || "audio/webm" });
        if (!blob.size) {
          setChatError("The voice recording was empty. Try again.");
          return;
        }
        const extension = blob.type.includes("mp4")
          ? ".m4a"
          : blob.type.includes("ogg")
            ? ".ogg"
            : ".webm";
        const file = new File([blob], `voice-note-${Date.now()}${extension}`, {
          type: blob.type,
        });
        await uploadSharedFile(file, "audio", conversationId);
      };
      recorder.start();
      setRecordingVoice(true);
      recordingTimeoutRef.current = window.setTimeout(() => {
        if (recorder.state === "recording") recorder.stop();
      }, 120_000);
    } catch (error) {
      stream?.getTracks().forEach((track) => track.stop());
      console.log("Could not start voice recording:", error.message);
      setChatError("Could not start recording. Check microphone permission and try again.");
    }
  }

  async function createGroup(event) {
    event.preventDefault();
    try {
      const response = await axios.post(
        `${API_URL}/api/conversations/group`,
        { name: groupName, memberIds: groupMemberIds },
        { headers }
      );
      setShowGroupForm(false);
      setGroupName("");
      setGroupMemberIds([]);
      await loadConversations();
      openConversation(response.data);
    } catch (error) {
      const message = error.response?.data?.message || error.message;
      console.log("Could not create group:", message);
      setChatError(`Could not create group: ${message}`);
    }
  }

  async function addGroupMembers(event) {
    event.preventDefault();
    try {
      const response = await axios.patch(
        `${API_URL}/api/conversations/${currentChat._id}/members`,
        { memberIds: newMemberIds },
        { headers }
      );
      setCurrentChat(response.data);
      setAddingGroupMembers(false);
      setNewMemberIds([]);
      await loadConversations();
    } catch (error) {
      const message = error.response?.data?.message || error.message;
      console.log("Could not add group members:", message);
      setChatError(`Could not add group members: ${message}`);
    }
  }

  async function createPlan(event) {
    event.preventDefault();
    if (!currentChat || !planDate) return;
    try {
      const response = await axios.post(
        `${API_URL}/api/plans/conversation/${currentChat._id}`,
        {
          title: planTitle,
          details: planDetails,
          scheduledAt: new Date(planDate).toISOString(),
        },
        { headers }
      );
      setPlans((current) =>
        [...current, response.data].sort(
          (first, second) =>
            new Date(first.scheduledAt) - new Date(second.scheduledAt)
        )
      );
      setPlanTitle("");
      setPlanDetails("");
      setPlanDate("");
      setShowPlanForm(false);
      setActivePanel("plans");
    } catch (error) {
      setChatError(error.response?.data?.message || "Could not suggest this plan.");
    }
  }

  async function respondToPlan(plan, responseType) {
    try {
      const response = await axios.patch(
        `${API_URL}/api/plans/${plan._id}/respond`,
        { response: responseType },
        { headers }
      );
      setPlans((current) =>
        current.map((item) => (item._id === plan._id ? response.data : item))
      );
      await loadUpcomingPlans();
    } catch (error) {
      setChatError(error.response?.data?.message || "Could not update the plan.");
    }
  }

  async function saveProfile(event) {
    event.preventDefault();
    setProfileSaving(true);
    setChatError("");
    try {
      await updateProfile(profileDraft);
      setShowProfile(false);
    } catch (error) {
      setChatError(error.response?.data?.message || "Could not save your profile.");
    } finally {
      setProfileSaving(false);
    }
  }

  async function saveSharedNickname(event) {
    event.preventDefault();
    const otherMember = currentChat?.members.find(
      (member) => member._id !== user._id
    );
    if (!currentChat || !otherMember) return;

    try {
      const response = await axios.patch(
        `${API_URL}/api/conversations/${currentChat._id}/nickname`,
        { userId: otherMember._id, nickname: nicknameDraft },
        { headers }
      );
      setCurrentChat(response.data);
      currentChatRef.current = response.data;
      setConversations((current) =>
        current.map((conversation) =>
          conversation._id === response.data._id ? response.data : conversation
        )
      );
      setShowNicknameEditor(false);
      setChatError("");
    } catch (error) {
      setChatError(
        error.response?.data?.message || "Could not save this shared nickname."
      );
    }
  }

  async function uploadProfileAvatar(event) {
    const file = event.target.files[0];
    if (!file) return;
    const formData = new FormData();
    formData.append("image", file);
    try {
      const response = await axios.post(`${API_URL}/api/upload/image`, formData, {
        headers: { ...headers, "Content-Type": "multipart/form-data" },
      });
      setProfileDraft((current) => ({
        ...current,
        avatarUrl: response.data.imageUrl,
      }));
    } catch (error) {
      setChatError(error.response?.data?.message || "Could not upload profile image.");
    } finally {
      event.target.value = "";
    }
  }

  async function enableReminders() {
    if (!("Notification" in window) || !("serviceWorker" in navigator)) {
      setChatError("This browser does not support notification reminders.");
      return;
    }
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setChatError("Allow notifications in your browser to receive reminders.");
        return;
      }

      const keyResponse = await axios.get(`${API_URL}/api/plans/push/public-key`, {
        headers,
      });
      const base64Key = keyResponse.data.publicKey
        .replace(/-/g, "+")
        .replace(/_/g, "/");
      const paddedKey = base64Key.padEnd(Math.ceil(base64Key.length / 4) * 4, "=");
      const applicationServerKey = Uint8Array.from(
        atob(paddedKey),
        (character) => character.charCodeAt(0)
      );
      const registration = await navigator.serviceWorker.register("/service-worker.js");
      const subscription =
        (await registration.pushManager.getSubscription()) ||
        (await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey,
        }));

      await axios.post(
        `${API_URL}/api/plans/push/subscription`,
        subscription.toJSON(),
        { headers }
      );
      sessionStorage.setItem("pushEnabled", "true");
      setPushEnabled(true);
      setChatError("");
    } catch (error) {
      setChatError(
        error.response?.data?.message ||
          "Could not enable reminders. Check notification permission and server push setup."
      );
    }
  }

  function getChatName(conversation) {
    if (conversation.isGroup) return conversation.name || "Group";
    const otherUser = conversation.members.find(
      (member) => member._id !== user._id
    );
    return (
      getSharedNickname(conversation, otherUser?._id) ||
      getSharedNickname(conversation, user._id) ||
      getDisplayName(otherUser)
    );
  }

  function getContactName(profile) {
    const conversation = conversations.find(
      (item) =>
        !item.isGroup &&
        item.members.some((member) => member._id === user._id) &&
        item.members.some((member) => member._id === profile._id)
    );
    return (
      getSharedNickname(conversation, profile._id) ||
      getSharedNickname(conversation, user._id) ||
      getDisplayName(profile)
    );
  }

  function getMessageAuthorName(profile) {
    return getSharedNickname(currentChat, profile?._id) || getDisplayName(profile);
  }

  function getCurrentChatTheme() {
    return currentChat ? chatThemes[currentChat._id] || "violet" : "violet";
  }

  function getFriendChatTheme(profile) {
    const conversation = findDirectConversation(profile._id);
    return conversation ? chatThemes[conversation._id] || "violet" : "violet";
  }

  function getLocalDateTimeMinimum() {
    const minimum = new Date(Date.now() + 5 * 60 * 1000);
    minimum.setMinutes(minimum.getMinutes() - minimum.getTimezoneOffset());
    return minimum.toISOString().slice(0, 16);
  }

  const accountChoices = [
    ...new Map(
      [...friends, ...users].map((profile) => [profile._id, profile])
    ).values(),
  ];
  const friendIds = new Set(friends.map((friend) => friend._id));
  const outgoingRequestIds = new Set(
    outgoingRequests.map((request) => request.recipient?._id)
  );
  const incomingRequestIds = new Set(
    incomingRequests.map((request) => request.sender?._id)
  );

  return (
    <main
      className={`chat-app${currentChat ? " mobile-chat-open" : ""}${chatFullscreen ? " chat-fullscreen" : ""}`}
      data-theme={theme}
    >
      <aside className="sidebar">
        <button
          className="brand-home"
          type="button"
          aria-label="Meow Meow home"
          onClick={goHome}
        >
          <span className="brand-mascots" aria-hidden="true">
            <img src="/cat-mascot.svg" alt="" />
          </span>
          <span className="brand-copy">
            <strong>MEOW MEOW</strong>
            <small>YOUR LITTLE CORNER OF THE INTERNET</small>
          </span>
        </button>
        <div className="sidebar-header">
          <button
            className="profile-button"
            type="button"
            onClick={openProfileEditor}
          >
            <Avatar profile={user} />
            <span className="profile-button-text">
              <strong>{getDisplayName(user)}</strong>
              <small>Your profile</small>
            </span>
          </button>
        </div>
        {chatError && <p className="error">{chatError}</p>}

        <div className="sidebar-discovery-actions">
          <button
            className="group-button"
            type="button"
            onClick={() => setShowGroupForm((current) => !current)}
          >
            + Group
          </button>
          <button
            className="users-toggle"
            type="button"
            aria-expanded={showFindPeople}
            onClick={() => {
              setShowFindPeople((current) => !current);
              setPeopleNotice("");
              if (showFindPeople) {
                setSearch("");
                setUsers([]);
              }
            }}
          >
            {showFindPeople ? "Close search" : "Find people"}
            <span aria-hidden="true">⌕</span>
          </button>
        </div>

        {showGroupForm && (
          <form className="group-form" onSubmit={createGroup}>
            <input
              value={groupName}
              onChange={(event) => setGroupName(event.target.value)}
              placeholder="Group name"
              required
            />
            {friends.map((item) => (
              <label className="member-option" key={item._id}>
                <input
                  type="checkbox"
                  checked={groupMemberIds.includes(item._id)}
                  onChange={(event) => {
                    setGroupMemberIds((current) =>
                      event.target.checked
                        ? [...current, item._id]
                        : current.filter((id) => id !== item._id)
                    );
                  }}
                />
                {getDisplayName(item)}
              </label>
            ))}
            {friends.length === 0 && (
              <p className="muted-copy">Accept a friend request before creating a group.</p>
            )}
            <button type="submit">Create</button>
          </form>
        )}

        {showFindPeople && (
          <section className="people-discovery">
            <label className="discovery-caption" htmlFor="people-search">
              Find people by profile, username, or opted-in phone
            </label>
            <input
              id="people-search"
              className="user-search"
              placeholder="Name, @username, or +country code"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
            <div className="user-list">
              {users.map((item) => {
                const isFriend = friendIds.has(item._id);
                const requestSent = outgoingRequestIds.has(item._id);
                const requestReceived = incomingRequestIds.has(item._id);
                return (
                  <article className="user-result" key={item._id}>
                    <Avatar profile={item} size="small" />
                    <div className="user-result-copy">
                      <strong>{getDisplayName(item)}</strong>
                      <small>@{item.username}</small>
                      {item.bio && <span>{item.bio}</span>}
                    </div>
                    {isFriend ? (
                      <button type="button" className="quiet-button" onClick={() => startConversation(item)}>
                        Message
                      </button>
                    ) : requestReceived ? (
                      <button type="button" onClick={() => respondToFriendRequest(
                        incomingRequests.find((request) => request.sender._id === item._id),
                        "accept"
                      )}>
                        Accept
                      </button>
                    ) : (
                      <button
                        type="button"
                        className={requestSent ? "quiet-button request-pending" : ""}
                        disabled={requestSent}
                        onClick={() => sendFriendRequest(item)}
                      >
                        {requestSent ? "Pending" : "Add"}
                      </button>
                    )}
                  </article>
                );
              })}
              {!search.trim() && (
                <p className="muted-copy">Search a name, username, or exact opted-in phone number.</p>
              )}
              {search.trim() && users.length === 0 && (
                <p className="muted-copy">No matching profiles. Check the spelling and try again.</p>
              )}
            </div>
          </section>
        )}

        {peopleNotice && <p className="people-notice">{peopleNotice}</p>}
        {incomingRequests.length > 0 && (
          <section className="friend-requests">
            <h3>Requests <span>{incomingRequests.length}</span></h3>
            {incomingRequests.map((request) => (
              <article className="request-item" key={request._id}>
                <Avatar profile={request.sender} size="small" />
                <div>
                  <strong>{getDisplayName(request.sender)}</strong>
                  <small>@{request.sender.username}</small>
                </div>
                <button type="button" onClick={() => respondToFriendRequest(request, "accept")}>Accept</button>
                <button className="quiet-button" type="button" onClick={() => respondToFriendRequest(request, "decline")}>×</button>
              </article>
            ))}
          </section>
        )}

        <h3>Friends <span>{friends.length}</span></h3>
        <div className="friend-list">
          {friends.map((friend) => (
            <div className="friend-item" key={friend._id}>
              <button
                type="button"
                className="friend-avatar-button"
                aria-label={`View ${getDisplayName(friend)} profile`}
                onClick={() => openFriendProfile(friend)}
                onContextMenu={(event) => openFriendProfileContext(event, friend)}
              >
                <Avatar profile={friend} size="small" />
              </button>
              <button
                type="button"
                className="friend-contact-button"
                onClick={() => startConversation(friend)}
              >
                <strong>{getContactName(friend)}</strong>
                <small>@{friend.username}</small>
              </button>
              <span className={onlineUsers.includes(friend._id) ? "online-dot online" : "online-dot"} />
            </div>
          ))}
          {friends.length === 0 && (
            <p className="muted-copy">Find people and accept requests to add friends here.</p>
          )}
        </div>

        {outgoingRequests.length > 0 && (
          <section className="outgoing-requests">
            <h3>Sent requests</h3>
            {outgoingRequests.map((request) => (
              <div className="outgoing-request" key={request._id}>
                <span>@{request.recipient.username}</span>
                <small>Pending</small>
              </div>
            ))}
          </section>
        )}

        <h3>Chats</h3>
        <div className="conversation-list">
          {conversations.map((conversation) => (
            <button
              className={
                currentChat?._id === conversation._id
                  ? "conversation-item active"
                  : "conversation-item"
              }
              key={conversation._id}
              onClick={() => openConversation(conversation)}
            >
              <span>{getChatName(conversation)}</span>
              {(conversation.unreadCounts?.[user._id] || 0) > 0 &&
                currentChat?._id !== conversation._id && (
                  <span className="unread-badge">
                    {conversation.unreadCounts[user._id]}
                  </span>
                )}
            </button>
          ))}
        </div>
        <footer className="sidebar-footer">
          <button
            className="sidebar-settings-button"
            type="button"
            onClick={() => openSettings()}
          >
            <span aria-hidden="true">⚙</span>
            Settings
          </button>
        </footer>
      </aside>

      <section className="chat-window" data-chat-theme={getCurrentChatTheme()}>
        {currentChat ? (
          <>
            <div className="chat-topbar">
              <div className="chat-header">
                <button
                  type="button"
                  className="mobile-chat-back"
                  aria-label="Back to chats"
                  onClick={goHome}
                >
                  ‹
                </button>
                <div className="chat-title">
                  {currentChat.isGroup ? (
                    <Avatar profile={{ name: currentChat.name }} />
                  ) : (
                    <button
                      type="button"
                      className="chat-profile-avatar"
                      aria-label={`View ${getDisplayName(currentChat.members.find((member) => member._id !== user._id))} profile`}
                      onClick={() =>
                        openFriendProfile(
                          currentChat.members.find((member) => member._id !== user._id)
                        )
                      }
                      onContextMenu={(event) =>
                        openFriendProfileContext(
                          event,
                          currentChat.members.find((member) => member._id !== user._id)
                        )
                      }
                    >
                      <Avatar
                        profile={currentChat.members.find(
                          (member) => member._id !== user._id
                        )}
                      />
                    </button>
                  )}
                  <div>
                    <strong>{getChatName(currentChat)}</strong>
                    <small>
                      {currentChat.isGroup
                        ? `${currentChat.members.length} members`
                        : onlineUsers.includes(
                            currentChat.members.find(
                              (member) => member._id !== user._id
                            )?._id
                          )
                          ? "Online now"
                          : "Conversation"}
                    </small>
                  </div>
                </div>
                <span className={socketConnected ? "connection-status connected" : "connection-status"}>
                  {socketConnected ? "Live" : "Reconnecting..."}
                </span>
                {!currentChat.isGroup && (
                  <>
                    <button
                      type="button"
                      className="nickname-trigger"
                      onClick={() => {
                        const otherMember = currentChat.members.find(
                          (member) => member._id !== user._id
                        );
                        setNicknameDraft(
                          getSharedNickname(currentChat, otherMember?._id)
                        );
                        setShowNicknameEditor((visible) => !visible);
                      }}
                    >
                      ✎ Rename friend
                    </button>
                    <label className="chat-theme-picker">
                      <span>Chat mood</span>
                      <select
                        value={getCurrentChatTheme()}
                        onChange={(event) =>
                          setChatThemes((current) => ({
                            ...current,
                            [currentChat._id]: event.target.value,
                          }))
                        }
                        aria-label="Theme for this conversation"
                      >
                        <option value="violet">Violet</option>
                        <option value="rose">Rose</option>
                        <option value="ocean">Ocean</option>
                        <option value="sage">Sage</option>
                      </select>
                    </label>
                  </>
                )}
                {currentChat.isGroup &&
                  currentChat.admin === user._id && (
                    <button
                      className="add-members-button"
                      type="button"
                      onClick={() => setAddingGroupMembers((current) => !current)}
                    >
                      Add members
                    </button>
                  )}
                <button
                  type="button"
                  className="chat-fullscreen-toggle"
                  aria-label={chatFullscreen ? "Exit full screen" : "Full screen chat"}
                  aria-pressed={chatFullscreen}
                  title={chatFullscreen ? "Exit full screen (Esc)" : "Full screen chat"}
                  onClick={() => setChatFullscreen((current) => !current)}
                >
                  <span aria-hidden="true">{chatFullscreen ? "⤢" : "⛶"}</span>
                  {chatFullscreen ? "Exit" : "Full screen"}
                </button>
              </div>
              <nav className="chat-tabs" aria-label="Conversation sections">
                <button
                  type="button"
                  className={activePanel === "messages" ? "chat-tab active" : "chat-tab"}
                  onClick={() => setActivePanel("messages")}
                >
                  Messages
                </button>
                <button
                  type="button"
                  className={activePanel === "plans" ? "chat-tab active" : "chat-tab"}
                  onClick={() => setActivePanel("plans")}
                >
                  Plans & calendar
                  {plans.some((plan) => plan.status === "proposed") && (
                    <span className="tab-dot" />
                  )}
                </button>
              </nav>
              {showNicknameEditor && !currentChat.isGroup && (
                <form className="shared-nickname-form" onSubmit={saveSharedNickname}>
                  <label>
                    A name you both see for this chat
                    <input
                      autoFocus
                      value={nicknameDraft}
                      maxLength={40}
                      onChange={(event) => setNicknameDraft(event.target.value)}
                      placeholder="For example, Cutie"
                    />
                  </label>
                  <button type="submit">Save shared name</button>
                  <button
                    type="button"
                    className="quiet-button"
                    onClick={() => setShowNicknameEditor(false)}
                  >
                    Cancel
                  </button>
                </form>
              )}
              {addingGroupMembers && (
                <form className="add-members-form" onSubmit={addGroupMembers}>
                  {friends
                    .filter(
                      (item) =>
                        !currentChat.members.some(
                          (member) => member._id === item._id
                        )
                    )
                    .map((item) => (
                      <label className="member-option" key={item._id}>
                        <input
                          type="checkbox"
                          checked={newMemberIds.includes(item._id)}
                          onChange={(event) => {
                            setNewMemberIds((current) =>
                              event.target.checked
                                ? [...current, item._id]
                                : current.filter((id) => id !== item._id)
                            );
                          }}
                        />
                        {getDisplayName(item)}
                      </label>
                    ))}
                  <button type="submit" disabled={!newMemberIds.length}>
                    Add selected
                  </button>
                </form>
              )}
            </div>
            {chatError && <p className="error chat-error">{chatError}</p>}
            {activePanel === "messages" ? (
              <>
                <div className="message-list">
                  {chatError && <p className="error">{chatError}</p>}
                  {pinnedMessages.length > 0 && (
                    <div className="pinned-strip" aria-label="Pinned messages">
                      <strong>📌 Pinned</strong>
                      {pinnedMessages.map((message) => (
                        <button
                          key={message._id}
                          type="button"
                          title={message.text}
                          onClick={() => openPinnedMessage(message)}
                        >
                          {getPinnedMessageLabel(message)}
                        </button>
                      ))}
                    </div>
                  )}
                  {hasMore && (
                    <button className="load-more" onClick={loadOlderMessages}>
                      Load older messages
                    </button>
                  )}
                  {messages.length === 0 && (
                    <div className="empty-messages">
                      <span className="empty-chat-icon">✦</span>
                      <strong>Your conversation starts here</strong>
                      <span>Send a message, share a photo, or plan something together.</span>
                    </div>
                  )}
                  {messages.map((message) => (
                    <div
                      id={`message-${message._id}`}
                      className={
                        `${message.sender._id === user._id ? "message own-message" : "message"}${messageMenuId === message._id ? " message-menu-open" : ""}`
                      }
                      key={message._id}
                      onContextMenu={(event) => showMessageMenu(message, event)}
                      onTouchStart={(event) => startMessageLongPress(message, event)}
                      onTouchMove={moveMessageLongPress}
                      onTouchEnd={clearMessagePressTimer}
                      onTouchCancel={clearMessagePressTimer}
                    >
                      <div className="message-author">
                        <Avatar profile={message.sender} size="tiny" />
                        <strong>{getMessageAuthorName(message.sender)}</strong>
                      </div>
                      {message.imageUrl && (
                        <img
                          className="chat-image"
                          src={message.imageUrl}
                          alt="Shared chat image"
                        />
                      )}
                      {message.kind === "audio" && (
                        <div className="audio-attachment">
                          <span>Voice note</span>
                          <audio controls preload="metadata" src={message.attachmentUrl}>
                            Your browser does not support audio playback.
                          </audio>
                        </div>
                      )}
                      {message.kind === "document" && (
                        <a
                          className="document-attachment"
                          href={message.attachmentUrl}
                          target="_blank"
                          rel="noreferrer"
                        >
                          <span aria-hidden="true">▤</span>
                          <span>
                            <strong>{message.attachmentName}</strong>
                            <small>{message.attachmentMimeType}</small>
                          </span>
                          <span aria-hidden="true">↗</span>
                        </a>
                      )}
                      {message.kind === "location" && message.location && (
                        <a
                          className="location-attachment"
                          href={`https://maps.google.com/?q=${message.location.latitude},${message.location.longitude}`}
                          target="_blank"
                          rel="noreferrer"
                        >
                          <span aria-hidden="true">⌖</span>
                          <span>
                            <strong>One-time location</strong>
                            <small>Open map · {message.location.latitude.toFixed(4)}, {message.location.longitude.toFixed(4)}</small>
                          </span>
                          <span aria-hidden="true">↗</span>
                        </a>
                      )}
                      {message.kind === "poll" && message.poll && (
                        <section className="poll-card">
                          <strong>{message.poll.question}</strong>
                          <span className="poll-vote-count">
                            {message.poll.options.reduce(
                              (total, option) => total + option.votes.length,
                              0
                            )}{" "}
                            votes · tap to change your vote
                          </span>
                          {(() => {
                            const totalVotes = message.poll.options.reduce(
                              (total, option) => total + option.votes.length,
                              0
                            );
                            return message.poll.options.map((option) => {
                              const votes = option.votes.length;
                              const percentage = totalVotes
                                ? Math.round((votes / totalVotes) * 100)
                                : 0;
                              const selected = option.votes.some(
                                (voterId) => voterId.toString() === user._id
                              );
                              return (
                                <button
                                  className={`poll-option${selected ? " selected" : ""}`}
                                  key={option._id}
                                  type="button"
                                  aria-pressed={selected}
                                  onClick={() => voteInPoll(message, option._id)}
                                >
                                  <span
                                    className="poll-option-progress"
                                    style={{ width: `${percentage}%` }}
                                  />
                                  <span className="poll-option-label">{option.text}</span>
                                  <span className="poll-option-result">
                                    {votes} · {percentage}%
                                  </span>
                                </button>
                              );
                            });
                          })()}
                        </section>
                      )}
                      {message.text && <p>{message.text}</p>}
                      {messageMenuId === message._id && (
                        <div className="message-context-menu" role="group" aria-label="Message actions">
                          <button
                            className="pin-message-button"
                            type="button"
                            onClick={async () => {
                              await togglePinnedMessage(message);
                              setMessageMenuId(null);
                            }}
                            aria-label={message.isPinned ? "Unpin message" : "Pin message"}
                          >
                            {message.isPinned ? "📌 Unpin" : "📌 Pin"}
                          </button>
                        </div>
                      )}
                      <time>{new Date(message.createdAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</time>
                    </div>
                  ))}
                  {typingUsers.length > 0 && (
                    <div className="typing-indicator">
                      {typingUsers.join(", ")} typing…
                    </div>
                  )}
                </div>
                <form className="message-form" onSubmit={handleSendMessage}>
                  <div className="composer-input-row">
                    <input
                      value={messageText}
                      onChange={handleMessageTextChange}
                      placeholder="Write a message…"
                    />
                    <button type="submit" disabled={!socketConnected || !messageText.trim()}>
                      Send
                    </button>
                  </div>
                  <div className="composer-tools">
                    <label className="composer-tool" title="Share a photo">
                      <span aria-hidden="true">▧</span> Photo
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp,image/gif"
                        onChange={handleImageUpload}
                        disabled={uploading}
                      />
                    </label>
                    <label className="composer-tool" title="Share a document (up to 15 MB)">
                      <span aria-hidden="true">▤</span> File
                      <input
                        type="file"
                        accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv"
                        onChange={handleDocumentUpload}
                        disabled={uploading}
                      />
                    </label>
                    <button
                      className="composer-tool"
                      type="button"
                      onClick={shareLocation}
                      title="Share a one-time location snapshot"
                    >
                      <span aria-hidden="true">⌖</span> Location
                    </button>
                    <button
                      className="composer-tool"
                      type="button"
                      onClick={() => {
                        setShowPollForm(true);
                      }}
                    >
                      <span aria-hidden="true">◉</span> Poll
                    </button>
                    <button
                      className={`composer-tool${recordingVoice ? " recording" : ""}`}
                      type="button"
                      onClick={toggleVoiceRecording}
                    >
                      <span aria-hidden="true">{recordingVoice ? "■" : "♫"}</span>
                      {recordingVoice ? "Stop & send" : "Voice"}
                    </button>
                    {uploading && <span className="upload-progress">Sharing…</span>}
                    {recordingVoice && <span className="recording-status">Recording · max 2 min</span>}
                  </div>
                </form>
                {showPollForm && (
                  <div
                    className="modal-backdrop poll-backdrop"
                    onMouseDown={(event) => {
                      if (event.target === event.currentTarget) setShowPollForm(false);
                    }}
                  >
                    <form className="poll-composer" onSubmit={createPoll}>
                      <div className="modal-heading">
                        <div>
                          <span className="eyebrow">LET EVERYONE VOTE</span>
                          <h2>Create a poll</h2>
                        </div>
                        <button
                          type="button"
                          className="modal-close"
                          aria-label="Close poll"
                          onClick={() => setShowPollForm(false)}
                        >
                          ×
                        </button>
                      </div>
                      <label>
                        Question
                        <input
                          autoFocus
                          value={pollQuestion}
                          maxLength={160}
                          onChange={(event) => setPollQuestion(event.target.value)}
                          placeholder="What should we do?"
                          required
                        />
                      </label>
                      {pollOptions.map((option, index) => (
                        <label className="poll-option-input" key={index}>
                          Option {index + 1}
                          <input
                            value={option}
                            maxLength={80}
                            onChange={(event) =>
                              setPollOptions((current) =>
                                current.map((item, itemIndex) =>
                                  itemIndex === index ? event.target.value : item
                                )
                              )
                            }
                            placeholder={`Choice ${index + 1}`}
                            required
                          />
                          {index > 1 && (
                            <button
                              className="quiet-button"
                              type="button"
                              onClick={() =>
                                setPollOptions((current) =>
                                  current.filter((_, itemIndex) => itemIndex !== index)
                                )
                              }
                            >
                              Remove
                            </button>
                          )}
                        </label>
                      ))}
                      {pollOptions.length < 6 && (
                        <button
                          className="quiet-button"
                          type="button"
                          onClick={() => setPollOptions((current) => [...current, ""])}
                        >
                          + Add option
                        </button>
                      )}
                      <button type="submit">Share poll</button>
                    </form>
                  </div>
                )}
              </>
            ) : (
              <section className="plans-panel">
                <div className="plans-heading">
                  <div>
                    <span className="eyebrow">MAKE IT HAPPEN</span>
                    <h2>Plans together</h2>
                    <p>Suggest a time. When someone agrees, it’s on everyone’s calendar.</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowPlanForm((current) => !current)}
                  >
                    {showPlanForm ? "Close" : "+ Suggest a plan"}
                  </button>
                </div>
                {upcomingPlans.length > 0 && (
                  <div className="reminder-banner">
                    <span>✦</span>
                    <div>
                      <strong>{upcomingPlans.length} confirmed {upcomingPlans.length === 1 ? "plan" : "plans"} coming up</strong>
                      <span>
                        Next: {upcomingPlans[0].title} · {new Date(upcomingPlans[0].scheduledAt).toLocaleString()}
                      </span>
                    </div>
                    {!pushEnabled && (
                      <button type="button" onClick={enableReminders}>
                        Turn on reminders
                      </button>
                    )}
                  </div>
                )}
                {showPlanForm && (
                  <form className="plan-form" onSubmit={createPlan}>
                    <label>
                      What are we doing?
                      <input
                        value={planTitle}
                        onChange={(event) => setPlanTitle(event.target.value)}
                        maxLength={100}
                        placeholder="Dinner, study session, movie night…"
                        required
                      />
                    </label>
                    <label>
                      Date & time
                      <input
                        type="datetime-local"
                        min={getLocalDateTimeMinimum()}
                        value={planDate}
                        onChange={(event) => setPlanDate(event.target.value)}
                        required
                      />
                    </label>
                    <label>
                      Details <span className="muted-copy">(optional)</span>
                      <textarea
                        value={planDetails}
                        onChange={(event) => setPlanDetails(event.target.value)}
                        maxLength={500}
                        placeholder="Place, what to bring, or anything else"
                        rows={2}
                      />
                    </label>
                    <p className="muted-copy">
                      A plan is confirmed when you and one other person agree.
                    </p>
                    <button type="submit">Send plan request</button>
                  </form>
                )}
                <div className="plan-list">
                  {plans.map((plan) => {
                    const proposerId = plan.proposedBy?._id;
                    const alreadyAccepted = plan.acceptedBy.some(
                      (person) => person._id === user._id
                    );
                    const alreadyDeclined = plan.declinedBy.some(
                      (person) => person._id === user._id
                    );
                    const isProposer = proposerId === user._id;
                    return (
                      <article className={`plan-card plan-${plan.status}`} key={plan._id}>
                        <div className="plan-date-badge">
                          <strong>{new Date(plan.scheduledAt).toLocaleDateString([], { day: "numeric" })}</strong>
                          <span>{new Date(plan.scheduledAt).toLocaleDateString([], { month: "short" })}</span>
                        </div>
                        <div className="plan-main">
                          <div className="plan-card-topline">
                            <span className={`plan-status status-${plan.status}`}>
                              {plan.status === "proposed" ? "Needs a yes" : plan.status}
                            </span>
                            <span>{new Date(plan.scheduledAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</span>
                          </div>
                          <h3>{plan.title}</h3>
                          {plan.details && <p>{plan.details}</p>}
                          <small>
                            Suggested by {getDisplayName(plan.proposedBy)} · {plan.acceptedBy.length} agreed
                          </small>
                          {plan.status === "proposed" && !isProposer && !alreadyAccepted && !alreadyDeclined && (
                            <div className="plan-actions">
                              <button type="button" onClick={() => respondToPlan(plan, "accept")}>I’m in</button>
                              <button type="button" className="quiet-button" onClick={() => respondToPlan(plan, "decline")}>Can’t make it</button>
                            </div>
                          )}
                          {(plan.status === "proposed" || plan.status === "confirmed") && isProposer && (
                            <button type="button" className="quiet-button" onClick={() => respondToPlan(plan, "cancel")}>
                              {plan.status === "confirmed" ? "Cancel plan" : "Cancel request"}
                            </button>
                          )}
                          {plan.status === "proposed" && alreadyDeclined && (
                            <small>You declined this suggestion.</small>
                          )}
                        </div>
                      </article>
                    );
                  })}
                  {plans.length === 0 && !showPlanForm && (
                    <div className="empty-plans">
                      <span className="empty-chat-icon">◷</span>
                      <strong>No plans yet</strong>
                      <span>Pick a day and time to get something on the calendar.</span>
                    </div>
                  )}
                </div>
              </section>
            )}
          </>
        ) : (
          <div className="empty-chat">Select or start a conversation</div>
        )}
      </section>
      {assistantOpen && (
        <aside className="ai-assistant-panel" role="dialog" aria-label="AI helper">
          <div className="ai-assistant-heading">
            <h2>Ask Meow AI</h2>
            <button
              type="button"
              className="modal-close"
              aria-label="Close AI helper"
              onClick={() => setAssistantOpen(false)}
            >
              ×
            </button>
          </div>
          <p>
            The assistant is not connected yet. Choose an AI provider and configure its key on the server to enable private replies.
          </p>
          <form onSubmit={submitAssistantQuestion}>
            <input disabled placeholder="Ask anything…" aria-label="Ask the AI assistant" />
            <button type="submit" disabled>Send</button>
          </form>
        </aside>
      )}
      <button
        className="ai-assistant-fab"
        type="button"
        aria-label="Open AI helper"
        aria-expanded={assistantOpen}
        onClick={() => setAssistantOpen((current) => !current)}
      >
        <span aria-hidden="true">✦</span>
      </button>
      {friendProfileContext && (
        <div
          className="friend-profile-context-menu"
          role="menu"
          style={{
            left: `${friendProfileContext.x}px`,
            top: `${friendProfileContext.y}px`,
          }}
        >
          <button
            type="button"
            role="menuitem"
            onClick={() => openFriendProfile(friendProfileContext.profile)}
          >
            View profile
          </button>
        </div>
      )}
      {friendProfile && (
        <div
          className="modal-backdrop friend-profile-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setFriendProfile(null);
          }}
        >
          <section
            className="friend-profile-card"
            role="dialog"
            aria-modal="true"
            aria-labelledby="friend-profile-title"
          >
            <div className="friend-profile-heading">
              <div className="friend-profile-summary">
                <Avatar profile={friendProfile} size="large" />
                <div>
                  <h2 id="friend-profile-title">{getDisplayName(friendProfile)}</h2>
                  <span>{friendProfile.username ? `@${friendProfile.username}` : "Username not set"}</span>
                </div>
              </div>
              <button
                type="button"
                className="modal-close"
                aria-label="Close friend profile"
                onClick={() => setFriendProfile(null)}
              >
                ×
              </button>
            </div>
            <p className="friend-profile-bio">{friendProfile.bio || "No profile note yet."}</p>
            <div className="friend-profile-actions">
              <button
                type="button"
                onClick={async () => {
                  const conversation = await startConversation(friendProfile);
                  if (conversation) setFriendProfile(null);
                }}
              >
                Message
              </button>
              <button
                type="button"
                className="quiet-button"
                onClick={() => editFriendNickname(friendProfile)}
              >
                Rename friend
              </button>
              <label>
                Chat mood
                <select
                  value={getFriendChatTheme(friendProfile)}
                  onChange={(event) =>
                    updateFriendChatTheme(friendProfile, event.target.value)
                  }
                  aria-label="Chat mood for this friend"
                >
                  <option value="violet">Violet</option>
                  <option value="rose">Rose</option>
                  <option value="ocean">Ocean</option>
                  <option value="sage">Sage</option>
                </select>
              </label>
              <button
                type="button"
                className="quiet-button"
                onClick={() => {
                  setReportType("account");
                  setReportUserId(friendProfile._id);
                  setFriendProfile(null);
                  openSettings("reports");
                }}
              >
                Report profile
              </button>
              <button
                type="button"
                className="quiet-button"
                onClick={() => {
                  setBlockTargetId(friendProfile._id);
                  setFriendProfile(null);
                  openSettings("blocked");
                }}
              >
                Block account
              </button>
            </div>
          </section>
        </div>
      )}
      {showSettings && (
        <div
          className="modal-backdrop settings-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setShowSettings(false);
          }}
        >
          <section
            className="settings-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="settings-title"
          >
            <nav className="settings-menu" aria-label="Settings sections">
              <div>
                <span className="eyebrow">MEOW MEOW</span>
                <h2 id="settings-title">Settings</h2>
              </div>
              {[
                ["account", "Account"],
                ["reports", "Reports"],
                ["blocked", "Blocked"],
                ["spam", "Spam"],
                ["security", "Password"],
              ].map(([section, label]) => (
                <button
                  key={section}
                  type="button"
                  className={settingsSection === section ? "settings-nav-item active" : "settings-nav-item"}
                  onClick={() => {
                    setSettingsSection(section);
                    setSettingsError("");
                    setSettingsNotice("");
                  }}
                >
                  {label}
                  {section === "blocked" && blockedAccounts.length > 0 && (
                    <span>{blockedAccounts.length}</span>
                  )}
                  {section === "spam" && spamConversations.length > 0 && (
                    <span>{spamConversations.length}</span>
                  )}
                </button>
              ))}
              <button className="settings-logout" type="button" onClick={logout}>
                Log out
              </button>
            </nav>
            <div className="settings-content">
              <div className="settings-content-heading">
                <div>
                  <span className="eyebrow">YOUR SPACE, YOUR RULES</span>
                  <h2>
                    {{
                      account: "Your account",
                      reports: "Reports",
                      blocked: "Blocked accounts",
                      spam: "Spam",
                      security: "Password & security",
                    }[settingsSection]}
                  </h2>
                </div>
                <button
                  type="button"
                  className="modal-close"
                  aria-label="Close settings"
                  onClick={() => setShowSettings(false)}
                >
                  ×
                </button>
              </div>
              {settingsError && <p className="error settings-message">{settingsError}</p>}
              {settingsNotice && <p className="settings-notice">{settingsNotice}</p>}

              {settingsSection === "account" && (
                <section className="settings-section">
                  <div className="settings-account-card">
                    <Avatar profile={user} size="large" />
                    <div>
                      <h3>{getDisplayName(user)}</h3>
                      <p>{user.email || "Phone sign-in account"}</p>
                      {user.bio && <p>{user.bio}</p>}
                    </div>
                  </div>
                  <dl className="account-details">
                    <div><dt>Full name</dt><dd>{user.name}</dd></div>
                    <div><dt>Username</dt><dd>{user.username ? `@${user.username}` : "Not set"}</dd></div>
                    <div><dt>Profile nickname</dt><dd>{user.nickname || "Not set"}</dd></div>
                    <div><dt>About you</dt><dd>{user.bio || "Not set"}</dd></div>
                    <div><dt>Email</dt><dd>{user.email || "Phone sign-in only"}</dd></div>
                  </dl>
                  <button type="button" onClick={openProfileEditor}>
                    Edit profile & appearance
                  </button>
                  <section className="phone-settings">
                    <div>
                      <h3>Phone lookup</h3>
                      <p className="settings-description">
                        Your number stays private. It is searchable only after SMS verification and when you opt in.
                      </p>
                    </div>
                    {user.phoneVerifiedAt ? (
                      <>
                        <div className="verified-phone">
                          <span>Verified number</span>
                          <strong>{user.phoneNumber}</strong>
                        </div>
                        <label className="phone-discovery-option">
                          <input
                            type="checkbox"
                            checked={Boolean(user.phoneDiscoverable)}
                            onChange={(event) => setPhoneDiscoverability(event.target.checked)}
                          />
                          Allow people to find me by this verified number
                        </label>
                        <button className="quiet-button" type="button" onClick={removePhoneNumber}>
                          Remove phone number
                        </button>
                      </>
                    ) : (
                      <>
                        <form className="settings-inline-form phone-number-form" onSubmit={sendPhoneVerification}>
                          <label>
                            Phone number with country code
                            <input
                              type="tel"
                              autoComplete="tel"
                              value={phoneDraft}
                              onChange={(event) => setPhoneDraft(event.target.value)}
                              placeholder="+14155550123"
                              pattern="\+[1-9][0-9]{7,14}"
                              required
                            />
                          </label>
                          <button type="submit" disabled={phoneSending}>
                            {phoneSending ? "Sending…" : "Text me a code"}
                          </button>
                        </form>
                        {phoneCodeSent && (
                          <form className="settings-inline-form phone-number-form" onSubmit={verifyPhoneNumber}>
                            <label>
                              SMS verification code
                              <input
                                inputMode="numeric"
                                autoComplete="one-time-code"
                                value={verificationCode}
                                onChange={(event) => setVerificationCode(event.target.value)}
                                pattern="[0-9]{4,10}"
                                required
                              />
                            </label>
                            <button type="submit" disabled={phoneVerifying}>
                              {phoneVerifying ? "Checking…" : "Verify number"}
                            </button>
                          </form>
                        )}
                      </>
                    )}
                  </section>
                </section>
              )}

              {settingsSection === "reports" && (
                <section className="settings-section">
                  <p className="settings-description">
                    Reports are private and saved for the moderation team. Include only details needed to review the issue.
                  </p>
                  <form className="settings-form" onSubmit={submitReport}>
                    <label>
                      What are you reporting?
                      <select value={reportType} onChange={(event) => setReportType(event.target.value)}>
                        <option value="account">An account</option>
                        <option value="app">A problem with the app</option>
                      </select>
                    </label>
                    {reportType === "account" && (
                      <label>
                        Account
                        <select
                          value={reportUserId}
                          onChange={(event) => setReportUserId(event.target.value)}
                          required
                        >
                          <option value="">Choose an account</option>
                          {accountChoices.map((item) => (
                            <option key={item._id} value={item._id}>{getContactName(item)}</option>
                          ))}
                        </select>
                      </label>
                    )}
                    <label>
                      Reason
                      <select value={reportReason} onChange={(event) => setReportReason(event.target.value)}>
                        <option value="harassment">Harassment or bullying</option>
                        <option value="spam">Spam</option>
                        <option value="impersonation">Impersonation</option>
                        <option value="inappropriate">Inappropriate content</option>
                        <option value="other">Other</option>
                      </select>
                    </label>
                    <label>
                      Details
                      <textarea
                        value={reportDetails}
                        onChange={(event) => setReportDetails(event.target.value)}
                        maxLength={1000}
                        rows={4}
                        required={reportType === "app"}
                        placeholder="Share what happened (up to 1,000 characters)"
                      />
                    </label>
                    <button type="submit" disabled={reportSubmitting || (reportType === "account" && !reportUserId)}>
                      {reportSubmitting ? "Submitting…" : "Submit report"}
                    </button>
                  </form>
                  <div className="settings-list">
                    <h3>Your recent reports</h3>
                    {reports.map((report) => (
                      <article className="settings-list-item" key={report._id}>
                        <div>
                          <strong>{report.type === "account" ? `Account · ${report.reportedUser?.name || "report"}` : "App issue"}</strong>
                          <small>{report.reason} · {new Date(report.createdAt).toLocaleDateString()}</small>
                        </div>
                        <span className="settings-status">{report.status}</span>
                      </article>
                    ))}
                    {reports.length === 0 && <p className="muted-copy">No reports submitted yet.</p>}
                  </div>
                </section>
              )}

              {settingsSection === "blocked" && (
                <section className="settings-section">
                  <p className="settings-description">
                    Blocked accounts cannot start or send direct messages to you. Shared group conversations are unchanged.
                  </p>
                  <form className="settings-inline-form" onSubmit={blockAccount}>
                    <select
                      value={blockTargetId}
                      onChange={(event) => setBlockTargetId(event.target.value)}
                      required
                    >
                      <option value="">Choose an account to block</option>
                      {accountChoices.map((item) => (
                        <option key={item._id} value={item._id}>{getContactName(item)}</option>
                      ))}
                    </select>
                    <button type="submit" disabled={!blockTargetId}>Block</button>
                  </form>
                  <div className="settings-list">
                    {blockedAccounts.map((account) => (
                      <article className="settings-list-item" key={account._id}>
                        <div className="settings-person">
                          <Avatar profile={account} size="small" />
                          <div>
                            <strong>{getDisplayName(account)}</strong>
                            <small>@{account.username}</small>
                          </div>
                        </div>
                        <button className="quiet-button" type="button" onClick={() => unblockAccount(account)}>
                          Unblock
                        </button>
                      </article>
                    ))}
                    {blockedAccounts.length === 0 && <p className="muted-copy">You haven’t blocked anyone.</p>}
                  </div>
                </section>
              )}

              {settingsSection === "spam" && (
                <section className="settings-section">
                  <p className="settings-description">
                    Spam is hidden from Chats without deleting its history. Restore a chat whenever you need it.
                  </p>
                  {currentChat && (
                    <button
                      type="button"
                      className="quiet-button"
                      onClick={() => updateSpamFolder(currentChat, true)}
                    >
                      Move “{getChatName(currentChat)}” to Spam
                    </button>
                  )}
                  <div className="settings-list">
                    {spamConversations.map((conversation) => (
                      <article className="settings-list-item" key={conversation._id}>
                        <div>
                          <strong>{getChatName(conversation)}</strong>
                          <small>{conversation.isGroup ? "Group chat" : "Direct chat"}</small>
                        </div>
                        <button className="quiet-button" type="button" onClick={() => updateSpamFolder(conversation, false)}>
                          Restore
                        </button>
                      </article>
                    ))}
                    {spamConversations.length === 0 && <p className="muted-copy">Your Spam folder is empty.</p>}
                  </div>
                </section>
              )}

              {settingsSection === "security" && (
                <section className="settings-section">
                  <p className="settings-description">
                    Changing your password signs out other active sessions.
                  </p>
                  <form className="settings-form" onSubmit={changePassword}>
                    <label>
                      Current password
                      <input
                        type="password"
                        autoComplete="current-password"
                        value={passwordDraft.current}
                        onChange={(event) => setPasswordDraft((current) => ({ ...current, current: event.target.value }))}
                        required
                      />
                    </label>
                    <label>
                      New password
                      <input
                        type="password"
                        autoComplete="new-password"
                        minLength={8}
                        value={passwordDraft.next}
                        onChange={(event) => setPasswordDraft((current) => ({ ...current, next: event.target.value }))}
                        required
                      />
                    </label>
                    <label>
                      Confirm new password
                      <input
                        type="password"
                        autoComplete="new-password"
                        minLength={8}
                        value={passwordDraft.confirm}
                        onChange={(event) => setPasswordDraft((current) => ({ ...current, confirm: event.target.value }))}
                        required
                      />
                    </label>
                    <button type="submit" disabled={passwordSaving}>
                      {passwordSaving ? "Updating…" : "Change password"}
                    </button>
                  </form>
                </section>
              )}
            </div>
          </section>
        </div>
      )}
      {showProfile && (
        <div
          className="modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setShowProfile(false);
          }}
        >
          <section
            className="profile-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="profile-title"
          >
            <div className="modal-heading">
              <div>
                <span className="eyebrow">YOUR SPACE</span>
                <h2 id="profile-title">Profile & preferences</h2>
              </div>
              <button
                type="button"
                className="modal-close"
                aria-label="Close settings"
                onClick={() => setShowProfile(false)}
              >
                ×
              </button>
            </div>
            <form className="profile-form" onSubmit={saveProfile}>
              <div className="avatar-editor">
                <Avatar profile={profileDraft} size="large" />
                <label className="secondary-button">
                  Change photo
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/gif"
                    onChange={uploadProfileAvatar}
                  />
                </label>
              </div>
              <label>
                Your name
                <input
                  value={profileDraft.name}
                  onChange={(event) =>
                    setProfileDraft((current) => ({ ...current, name: event.target.value }))
                  }
                  maxLength={60}
                  required
                />
              </label>
              <label>
                Username <span className="muted-copy">(people can search this)</span>
                <input
                  value={profileDraft.username}
                  onChange={(event) =>
                    setProfileDraft((current) => ({ ...current, username: event.target.value.toLowerCase() }))
                  }
                  minLength={3}
                  maxLength={24}
                  pattern="[a-zA-Z0-9_]{3,24}"
                  placeholder="your_username"
                  required
                />
              </label>
              <label>
                Profile nickname <span className="muted-copy">(separate from shared chat names)</span>
                <input
                  value={profileDraft.nickname}
                  onChange={(event) =>
                    setProfileDraft((current) => ({ ...current, nickname: event.target.value }))
                  }
                  maxLength={40}
                  placeholder="Optional name shown on your profile"
                />
              </label>
              <label>
                About you
                <textarea
                  value={profileDraft.bio}
                  onChange={(event) =>
                    setProfileDraft((current) => ({ ...current, bio: event.target.value }))
                  }
                  maxLength={160}
                  rows={2}
                  placeholder="A little intro for your chat profile"
                />
              </label>
              <label>
                Whole-site theme
                <select value={theme} onChange={(event) => setTheme(event.target.value)}>
                  <option value="aurora">Aurora glass</option>
                  <option value="starlight">Starlight</option>
                  <option value="matcha">Matcha garden</option>
                  <option value="sunset">Electric sunset</option>
                  <option value="cyberpunk">Cyberpunk</option>
                </select>
              </label>
              <div className="reminder-settings">
                <div>
                  <strong>Plan reminders</strong>
                  <span>
                    {pushEnabled
                      ? "Browser push is enabled, even when the app is in the background."
                      : "Get a notification 15 minutes before confirmed plans."}
                  </span>
                </div>
                <button
                  type="button"
                  className={pushEnabled ? "quiet-button" : "secondary-button"}
                  onClick={enableReminders}
                  disabled={pushEnabled}
                >
                  {pushEnabled ? "Enabled" : "Enable"}
                </button>
              </div>
              <div className="profile-actions">
                <button
                  type="button"
                  className="quiet-button"
                  onClick={() => setShowProfile(false)}
                >
                  Cancel
                </button>
                <button type="submit" disabled={profileSaving}>
                  {profileSaving ? "Saving…" : "Save profile"}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
    </main>
  );
}

export default DashboardPage;
