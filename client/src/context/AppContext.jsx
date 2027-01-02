import {createContext, useContext, useEffect, useState, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import {dummyChats,dummyUserData}from'../assets/assets'

const AppContext = createContext()

export const CHAT_COST = 1
export const IMAGE_COST = 5
export const STARTING_CREDITS = 20

// Same-origin by default (Vite proxy in dev), override with VITE_SERVER_URL.
export const API_BASE = import.meta.env.VITE_SERVER_URL || ''
export const SERVER_URL = API_BASE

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
    const [generatedImages, setGeneratedImages] = useState(() => {
        const saved = loadJson('paidgpt_generated_images', [])
        return Array.isArray(saved) ? saved : []
    })
    const [creditsLoading, setCreditsLoading] = useState(true)
    const [serverOnline, setServerOnline] = useState(null)

    const userId = user && user._id ? String(user._id) : 'demo-user'

    // Day 5: server credits are the source of truth.
    const syncCreditsFromServer = useCallback(async () => {
        setCreditsLoading(true)
        try {
            const res = await fetch(`${API_BASE}/api/credits?userId=${encodeURIComponent(userId)}`)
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

    useEffect(() => { syncCreditsFromServer() }, [syncCreditsFromServer])

    useEffect(() => {
        const savedUser = loadJson('paidgpt_user', null)
        setUser(savedUser && typeof savedUser === 'object' ? savedUser : dummyUserData)
    }, [])

    useEffect(() => {
        document.documentElement.classList.toggle('dark', theme === 'dark')
        localStorage.setItem('theme', theme)
    }, [theme])

    useEffect(() => { saveJson('paidgpt_chats', chats) }, [chats])
    useEffect(() => { saveJson('paidgpt_generated_images', generatedImages) }, [generatedImages])
    useEffect(() => {
        try { localStorage.setItem('paidgpt_credits', String(credits)) } catch { /* in-memory demo */ }
    }, [credits])
    useEffect(() => {
        setSelectedChat((prev) => {
            if (!prev) return prev
            const fresh = chats.find((c) => c._id === prev._id)
            return fresh || prev
        })
    }, [chats])

    const fetchUser = () => {}
    const fetchUserChats = () => {}
    const loadUserChats = fetchUserChats
    const fetchChats = fetchUserChats

    const spendCredits = (cost) => {
        if (credits < cost) return false
        setCredits((prev) => Math.max(0, prev - cost))
        return true
    }
    const resetDemoCredits = () => setCredits(STARTING_CREDITS)

    const createChat = (title = 'New Chat') => {
        const newChat = {
            _id: `chat_${Date.now()}`,
            userId,
            name: title,
            messages: [],
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
        }
        setChats((prev) => [newChat, ...prev])
        setSelectedChat(newChat)
        navigate('/')
        return newChat
    }
    const createNewChat = () => createChat()

    const deleteChat = (id) => {
        setChats((prev) => prev.filter((c) => c._id !== id))
        setSelectedChat((prev) => (prev && prev._id === id ? null : prev))
    }

    const updateChatMessages = (chatId, messages) => {
        setChats((prev) => prev.map((chat) => chat._id === chatId ? {
            ...chat,
            name: messages[0]?.content ? String(messages[0].content).slice(0, 50) : chat.name,
            messages,
            updatedAt: new Date().toISOString(),
        } : chat))
    }

    const addGeneratedImage = (input, prompt = '', style = 'Gradient', size = 'Square') => { const obj = input && typeof input === 'object' ? input : null; const url = obj ? (obj.image ?? obj.url ?? '') : input;
        setGeneratedImages((prev) => [{
            _id: obj?.id ?? ('img_' + Date.now()), id: obj?.id ?? ('img_' + Date.now()), image: url,
            url,
            prompt: obj?.prompt ?? prompt, style: obj?.style ?? style, size: obj?.size ?? size,
            createdAt: obj?.createdAt ?? new Date().toISOString(),
        }, ...prev])
    }
    const deleteGeneratedImage = (id) => {
        setGeneratedImages((prev) => prev.filter((img) => img._id !== id))
    }

    const value = {
        user, setUser, chats, setChats, selectedChat, setSelectedChat,
        theme, setTheme, credits, setCredits, navigate,
        creditsLoading, serverOnline, setServerOnline, syncCreditsFromServer,
        generatedImages, setGeneratedImages, fetchUser, fetchUserChats,
        spendCredits, resetDemoCredits, createChat, createNewChat,
        deleteChat, updateChatMessages, addGeneratedImage, deleteGeneratedImage,
        loadUserChats, fetchChats,
    }

    return (
        <AppContext.Provider value={value}>
            {children}
        </AppContext.Provider>
    )
}

export const useAppContext = () => useContext(AppContext)
