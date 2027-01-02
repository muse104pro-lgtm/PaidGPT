import {createContext, useContext, useEffect, useState, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import {dummyChats,dummyUserData}from'../assets/assets'

const AppContext = createContext()

// Demo-only costs. Real billing will replace these when a backend exists.
export const CHAT_COST = 1
export const IMAGE_COST = 5
export const STARTING_CREDITS = 20

export const SERVER_URL = import.meta.env.VITE_SERVER_URL || 'http://localhost:5000'

// Day 5: one clear Roman/English message for every server problem.
export const friendlyErrorMessage = (status, serverMessage) => {
    if (status === 402) {
        return "Credits khatam ho gaye hain. Naye credits milne tak chat aur image band hai. / Credits finished \u2014 please wait for more credits."
    }
    if (status === 401) {
        return "API key ghalat hai. Server par sahi key set karo, phir dobara try karo. / Invalid API key on the server."
    }
    if (status === 429) {
        return "Bohat zyada requests aa rahi hain. Thodi der baad dobara try karo. / Too many requests \u2014 please wait a moment and try again."
    }
    if (!status) {
        return "Server band hai ya network issue hai. Check karo ke server chal raha hai, phir dobara try karo. / Server is offline or there is a network issue \u2014 please try again shortly."
    }
    if (status >= 500) {
        return "Server par masla hai. Thodi der baad dobara try karo. / Server error \u2014 please try again shortly."
    }
    return serverMessage || "Kuch ghalat ho gaya. Dobara try karo. / Something went wrong \u2014 please try again."
}

const loadJson = (key, fallback) => {
    try {
        const saved = localStorage.getItem(key)
        return saved ? JSON.parse(saved) : fallback
    } catch {
        return fallback
    }
}
const saveJson = (key, value) => {
    try { localStorage.setItem(key, JSON.stringify(value)) } catch { /* demo still works in memory */ }
}

export const AppContextProvider = ({children}) => {
    const navigate = useNavigate()
    const [user, setUser] = useState(null)
    const [chats, setChats] = useState(() => {
        const saved = loadJson('paidgpt_chats', null)
        return Array.isArray(saved) ? saved : dummyChats
    })
    const [selectedChat, setSelectedChat] = useState(null)
    const [theme, setTheme] = useState(localStorage.getItem('theme') || 'light')
    const [credits, setCredits] = useState(() => {
        const saved = parseInt(localStorage.getItem('paidgpt_credits'), 10)
        return Number.isFinite(saved) ? saved : STARTING_CREDITS
    })
    const [creditsLoading, setCreditsLoading] = useState(true)
    const [serverOnline, setServerOnline] = useState(null)

    const userId = user && user._id ? String(user._id) : 'demo-user'

    // Day 5: server credits are the source of truth. Sync on load and
    // after every request that returns creditsRemaining.
    const syncCreditsFromServer = useCallback(async () => {
        setCreditsLoading(true)
        try {
            const res = await fetch(`${SERVER_URL}/api/credits?userId=${encodeURIComponent(userId)}`)
            if (!res.ok) throw new Error('credits sync failed')
            const data = await res.json()
            if (typeof data.creditsRemaining === 'number') {
                setCredits(data.creditsRemaining)
            }
            setServerOnline(true)
            return data
        } catch {
            setServerOnline(false)
            return null
        } finally {
            setCreditsLoading(false)
        }
    }, [userId])

    useEffect(() => {
        syncCreditsFromServer()
    }, [syncCreditsFromServer])

    useEffect(() => {
        const savedUser = loadJson('paidgpt_user', null)
        if (savedUser && typeof savedUser === 'object') {
            setUser(savedUser)
        } else {
            setUser(dummyUserData)
        }
    }, [])

    useEffect(() => {
        document.documentElement.classList.toggle('dark', theme === 'dark')
        localStorage.setItem('theme', theme)
    }, [theme])

    useEffect(() => {
        saveJson('paidgpt_chats', chats)
    }, [chats])

    useEffect(() => {
        try { localStorage.setItem('paidgpt_credits', String(credits)) } catch { /* in-memory demo */ }
    }, [credits])

    const createNewChat = () => {
        const newChat = {
            _id: `chat_${Date.now()}`,
            userId: userId,
            name: "New Chat",
            messages: [],
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
        }
        setChats((prev) => [newChat, ...prev])
        setSelectedChat(newChat)
        return newChat
    }

    const updateChatMessages = (chatId, messages) => {
        setChats((prev) => prev.map((chat) => chat._id === chatId ? {
            ...chat,
            name: messages[0]?.content ? String(messages[0].content).slice(0, 50) : chat.name,
            messages,
            updatedAt: new Date().toISOString(),
        } : chat))
    }

    const loadUserChats = () => {}
    const fetchChats = loadUserChats

    const value = {
        user, setUser, chats, setChats, selectedChat, setSelectedChat,
        theme, setTheme, credits, setCredits, navigate,
        creditsLoading, serverOnline, setServerOnline,
        syncCreditsFromServer, createNewChat, updateChatMessages,
        loadUserChats, fetchChats,
    }

    return (
        <AppContext.Provider value={value}>
            {children}
        </AppContext.Provider>
    )
}

export const useAppContext = () => useContext(AppContext)
