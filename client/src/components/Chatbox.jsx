import React, { useState, useEffect, useRef } from 'react'
import { useLocation } from 'react-router-dom'
import {useAppContext,CHAT_COST,IMAGE_COST,friendlyErrorMessage} from '../context/AppContext'
import {assets} from '../assets/assets'
import Message from '../components/Message'

const MAX_CHARS = 2000
const SUGGESTIONS = ['Explain photosynthesis in simple words','Write a short poem about the sea','Give me 3 study tips for exams','Summarize this in one line']
const STYLES = {Gradient:['#7c3aed','#2563eb'],Sunset:['#f97316','#db2777'],Ocean:['#06b6d4','#2563eb'],Forest:['#16a34a','#0d9488']}
const SIZES = {Square:[1024,1024],Wide:[1280,720],Tall:[720,1280]}
const demoReply = (prompt) => {
    const topic = prompt.length > 80 ? prompt.slice(0, 80) + '...' : prompt
    return '## Demo preview reply\n\nThis is a **placeholder response** shown until a real API is connected. You asked:\n\n> ' + topic + '\n\nConnect a real AI API on the server to get live answers here.'
}
const placeholderImage = (prompt, style, size) => {
    const dims = SIZES[size] || SIZES.Square
    const w = dims[0]; const h = dims[1]
    const colors = STYLES[style] || STYLES.Gradient
    let seed = 0
    for (let i = 0; i < prompt.length; i++) seed = (seed * 31 + prompt.charCodeAt(i)) % 997
    const cx = 180 + (seed % Math.max(1, w - 360))
    const cy = 160 + (seed % Math.max(1, h - 320))
    const label = prompt.replace(/[<>&\"]/g, '').slice(0, 60)
    const svg = "<svg xmlns='http://www.w3.org/2000/svg' width='" + w + "' height='" + h + "'><defs><linearGradient id='g' x1='0' y1='0' x2='1' y2='1'><stop offset='0' stop-color='" + colors[0] + "'/><stop offset='1' stop-color='" + colors[1] + "'/></linearGradient></defs><rect width='100%' height='100%' fill='url(#g)'/><circle cx='" + cx + "' cy='" + cy + "' r='120' fill='white' fill-opacity='0.25'/><text x='50%' y='52%' font-family='Arial' font-size='34' fill='white' text-anchor='middle'>" + label + "</text></svg>"
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
}
const Chatbox = () => {
    const {selectedChat,theme,credits,spendCredits,setCredits,createChat,updateChatMessages,addGeneratedImage,creditsLoading,serverOnline,setServerOnline,syncCreditsFromServer} = useAppContext()
    const location = useLocation()
    const [messages, setMessages] = useState([]);
    const [loading, setLoading] = useState(false);
    const [prompt, setPrompt] = useState('');
    const [mode, setMode] = useState(location.state?.mode === 'image' ? 'image' : 'text');
    const [style, setStyle] = useState('Gradient');
    const [size, setSize] = useState('Square');
    const [published, setPublished] = useState(false);
    const [errorMessage, setErrorMessage] = useState('');
    const messagesEndRef = useRef(null);
    const cost = mode === 'image' ? IMAGE_COST : CHAT_COST;
    const outOfCredits = credits < cost;
    const sendDisabled = loading || !prompt.trim() || creditsLoading || outOfCredits;

    useEffect(() => {
        setMessages(selectedChat?.messages || []);
    }, [selectedChat]);

    useEffect(() => {
        messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }, [messages, loading]);

    const onSent = async (e) => {
        e?.preventDefault?.();
        const text = prompt.trim();
        if (!text || loading) return;
        if (creditsLoading) {
            setErrorMessage('Credits check ho rahe hain, thodi der rukain. / Checking your credits, please wait a moment.');
            return;
        }
        if (outOfCredits) {
            setErrorMessage(friendlyErrorMessage(402));
            return;
        }
        setErrorMessage('');
        const chat = selectedChat || createChat();
        const chatId = chat._id;
        const userMessage = { role: 'user', content: text };
        const next = [...messages, userMessage];
        setMessages(next);
        updateChatMessages(chatId, next);
        setPrompt('');
        setLoading(true);
        const isImage = mode === 'image';
        const endpoint = isImage ? '/api/image' : '/api/chat';
        try {
            const res = await fetch(endpoint, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ prompt: text, message: text, userId: 'demo-user', style, size }),
            });
            const data = await res.json().catch(() => ({}));
            if (typeof data.creditsRemaining === 'number') setCredits(data.creditsRemaining);
            if (!res.ok) {
                if (res.status === 402) setCredits(0);
                const msg = friendlyErrorMessage(res.status, data.error || data.message);
                setErrorMessage(msg);
                setLoading(false);
                syncCreditsFromServer();
                return;
            }
            setServerOnline(true);
            if (typeof data.creditsRemaining !== 'number' && !data.demo) spendCredits(cost);
            let content;
            if (isImage) {
                content = data.imageUrl || data.image || data.url || placeholderImage(text, style, size);
                addGeneratedImage({ id: 'img_' + Date.now(), prompt: text, style, size, image: content, createdAt: Date.now() });
            } else {
                content = data.reply || data.message || data.content || demoReply(text);
            }
            const finalMessages = [...next, { role: 'model', content }];
            setMessages(finalMessages);
            updateChatMessages(chatId, finalMessages);
        } catch {
            setServerOnline(false);
            setErrorMessage(friendlyErrorMessage(0));
        } finally {
            setLoading(false);
        }
    };

    return (
        <div className="flex flex-col h-full px-4 sm:px-10 pb-4 relative bg-[#f8f9ff] dark:bg-[#131316] text-black dark:text-white">
            <div className="flex-1 mb-5 overflow-y-auto w-full max-w-3xl mx-auto">
                {messages.length === 0 ? (
                    <div className="mt-20 mb-4 flex flex-col items-center gap-6">
                        <img src={theme === 'dark' ? assets.logo : assets.logo} alt="" className="w-16 sm:w-20" />
                        <p className="text-2xl sm:text-3xl font-medium text-center text-[#282828] dark:text-white">How can I help you today?</p>
                        <div className="mt-2 flex flex-wrap justify-center gap-3 text-sm">
                            {SUGGESTIONS.map((suggestion) => (
                                <button key={suggestion} type="button" disabled={loading || creditsLoading || outOfCredits} onClick={() => setPrompt(suggestion)} className="px-4 py-2 rounded-full border border-gray-300 dark:border-white/20 hover:bg-gray-100 dark:hover:bg-white/10 disabled:opacity-50 disabled:cursor-not-allowed">{suggestion}</button>
                            ))}
                        </div>
                    </div>
                ) : (
                    <div className="mt-20 mb-4 flex flex-col gap-4">
                        {messages.map((msg, index) => <Message key={index} role={msg.role} content={msg.content} />)}
                    </div>
                )}
                {loading && (
                    <div className="flex gap-2 mt-4" aria-live="polite">
                        <div className="loader-dot"></div><div className="loader-dot"></div><div className="loader-dot"></div>
                        <span className="ml-2 text-sm text-gray-500">{mode === 'image' ? 'Image ban rahi hai, thodi der rukain...' : 'PaidGPT likh raha hai...'}</span>
                    </div>
                )}
                <div ref={messagesEndRef} />
            </div>
            <div className="w-full max-w-3xl mx-auto">
                {serverOnline === false && (
                    <p role="alert" className="mb-3 rounded-xl bg-amber-100 dark:bg-amber-900/40 text-amber-900 dark:text-amber-100 px-4 py-3 text-sm">Server band hai. Check karo ke server chal raha hai, phir dobara try karo. / Server is offline \u2014 please try again shortly.</p>
                )}
                {errorMessage && (
                    <p role="alert" className="mb-3 rounded-xl bg-red-100 dark:bg-red-900/40 text-red-800 dark:text-red-100 px-4 py-3 text-sm">{errorMessage}</p>
                )}
                {!creditsLoading && outOfCredits && !errorMessage && (
                    <p role="alert" className="mb-3 rounded-xl bg-red-100 dark:bg-red-900/40 text-red-800 dark:text-red-100 px-4 py-3 text-sm">{friendlyErrorMessage(402)}</p>
                )}
                <div className="mb-3 flex flex-wrap items-center gap-2 sm:gap-3 text-sm">
                    <div className="flex rounded-full border border-gray-300 dark:border-white/20 p-1" role="tablist" aria-label="Mode">
                        <button type="button" aria-pressed={mode === 'text'} onClick={() => setMode('text')} className={(mode === 'text' ? 'bg-primary text-white ' : '') + 'px-4 py-1.5 rounded-full'}>Text</button>
                        <button type="button" aria-pressed={mode === 'image'} onClick={() => setMode('image')} className={(mode === 'image' ? 'bg-primary text-white ' : '') + 'px-4 py-1.5 rounded-full'}>Image</button>
                    </div>
                    {mode === 'image' && (
                        <>
                            <select aria-label="Image style" value={style} onChange={(e) => setStyle(e.target.value)} className="px-3 py-2 rounded-full border border-gray-300 dark:border-white/20 bg-transparent dark:bg-[#1e1e28]">
                                {Object.keys(STYLES).map((s) => <option key={s} value={s}>{s}</option>)}
                            </select>
                            <select aria-label="Image size" value={size} onChange={(e) => setSize(e.target.value)} className="px-3 py-2 rounded-full border border-gray-300 dark:border-white/20 bg-transparent dark:bg-[#1e1e28]">
                                {Object.keys(SIZES).map((s) => <option key={s} value={s}>{s}</option>)}
                            </select>
                            <label className="flex items-center gap-2"><input type="checkbox" checked={published} onChange={(e) => setPublished(e.target.checked)} /> Publish to community</label>
                        </>
                    )}
                    <span className="ml-auto text-gray-500 dark:text-gray-300" aria-live="polite">{creditsLoading ? 'Credits check ho rahe hain...' : credits + ' credits'}</span>
                </div>
                <form onSubmit={onSent} className="bg-white dark:bg-[#1e1e28] border border-gray-300 dark:border-white/20 rounded-2xl px-3 sm:px-4 py-2.5 flex items-center gap-2 shadow-sm">
                    <input value={prompt} onChange={(e) => setPrompt(e.target.value.slice(0, MAX_CHARS))} type="text" placeholder={mode === 'image' ? 'Describe the image you want...' : 'Ask me anything...'} className="flex-1 min-w-0 bg-transparent outline-none text-base" aria-label="Message" />
                    <span className="hidden sm:block text-xs text-gray-400">{prompt.length}/{MAX_CHARS}</span>
                    <button type="submit" disabled={sendDisabled} aria-label={loading ? 'Sending' : 'Send'} className="shrink-0 bg-primary text-white rounded-full px-4 sm:px-5 py-2 disabled:opacity-50 disabled:cursor-not-allowed">{loading ? '...' : (mode === 'image' ? 'Generate' : 'Send')}</button>
                </form>
                <p className="text-xs text-gray-400 mt-2 text-center">PaidGPT can make mistakes. Check important information.</p>
            </div>
        </div>
    )
}
export default Chatbox
