import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, FileText, Mic, Paperclip, Reply, Search, Send, X } from 'lucide-react';
import api from '../lib/api';
import roleDisplayName from '../lib/roleDisplayName';

const attachmentTypes = 'image/*,video/*,audio/*,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,.zip';

export default function InternalChat({ user }) {
    const [open, setOpen] = useState(false);
    const [conversations, setConversations] = useState([]);
    const [contacts, setContacts] = useState([]);
    const [showContacts, setShowContacts] = useState(false);
    const [contactSearch, setContactSearch] = useState('');
    const [activeConversation, setActiveConversation] = useState(null);
    const [messages, setMessages] = useState([]);
    const [draft, setDraft] = useState('');
    const [attachment, setAttachment] = useState(null);
    const [replyTo, setReplyTo] = useState(null);
    const [loading, setLoading] = useState(false);
    const [sending, setSending] = useState(false);
    const [recording, setRecording] = useState(false);
    const [error, setError] = useState('');
    const [search, setSearch] = useState('');
    const fileInput = useRef(null);
    const messageList = useRef(null);
    const recorder = useRef(null);
    const mediaStream = useRef(null);
    const activeConversationId = activeConversation?.id;

    useEffect(() => {
        if (!open) return undefined;
        let active = true;
        api.get('/chat/conversations').then(({ data }) => { if (active) setConversations(data.conversations || []); }).catch((requestError) => { if (active) setError(requestError.response?.data?.error || 'Unable to load chats.'); });
        return () => { active = false; };
    }, [open]);

    useEffect(() => {
        if (!open || !activeConversationId) return undefined;
        let active = true;
        const loadMessages = async () => {
            try {
                const { data } = await api.get(`/chat/conversations/${activeConversationId}/messages`);
                if (!active) return;
                setMessages((current) => {
                    const latest = data.messages || [];
                    if (current.length === latest.length && current.at(-1)?.id === latest.at(-1)?.id) return current;
                    return latest;
                });
            } catch (requestError) {
                if (active) setError(requestError.response?.data?.error || 'Unable to load messages.');
            }
        };
        loadMessages();
        const timer = window.setInterval(loadMessages, 4000);
        return () => { active = false; window.clearInterval(timer); };
    }, [open, activeConversationId]);

    useEffect(() => {
        messageList.current?.scrollTo({ top: messageList.current.scrollHeight, behavior: 'smooth' });
    }, [messages.length, activeConversation?.id]);

    useEffect(() => () => {
        if (recorder.current && recorder.current.state !== 'inactive') recorder.current.stop();
        mediaStream.current?.getTracks().forEach((track) => track.stop());
    }, []);

    const openConversation = async (conversation) => {
        setActiveConversation(conversation);
        setShowContacts(false);
        setMessages([]);
        setError('');
    };

    const startConversation = async (contact) => {
        setLoading(true);
        setError('');
        try {
            const { data } = await api.post('/chat/conversations', { recipientId: contact.id });
            const conversation = { id: data.conversationId, recipientId: contact.id, recipientName: contact.fullName, recipientRole: contact.role };
            setConversations((current) => [conversation, ...current.filter((item) => item.id !== conversation.id)]);
            setActiveConversation(conversation);
            setMessages([]);
            setShowContacts(false);
        } catch (requestError) {
            setError(requestError.response?.data?.error || 'Unable to start this chat.');
        } finally {
            setLoading(false);
        }
    };

    const loadContacts = async (query = '') => {
        setLoading(true);
        setError('');
        try {
            const { data } = await api.get('/chat/contacts', { params: { q: query } });
            setContacts(data.contacts || []);
        } catch (requestError) {
            setError(requestError.response?.data?.error || 'Unable to load contacts.');
        } finally {
            setLoading(false);
        }
    };

    const sendMessage = async (event) => {
        event.preventDefault();
        if (!activeConversation || (!draft.trim() && !attachment) || sending) return;
        setSending(true);
        setError('');
        try {
            const payload = new FormData();
            if (draft.trim()) payload.append('body', draft.trim());
            if (attachment) payload.append('attachment', attachment);
            if (replyTo) payload.append('replyToId', String(replyTo.id));
            const { data } = await api.post(`/chat/conversations/${activeConversation.id}/messages`, payload, { headers: { 'Content-Type': 'multipart/form-data' } });
            setMessages((current) => [...current, data.message]);
            setDraft('');
            setAttachment(null);
            setReplyTo(null);
            if (fileInput.current) fileInput.current.value = '';
            const { data: refreshed } = await api.get('/chat/conversations');
            setConversations(refreshed.conversations || []);
        } catch (requestError) {
            setError(requestError.response?.data?.error || 'Unable to send this message.');
        } finally {
            setSending(false);
        }
    };

    const toggleRecording = async () => {
        setError('');
        if (recording) {
            recorder.current?.stop();
            return;
        }
        if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
            setError('Voice recording is not supported by this browser.');
            return;
        }
        try {
            const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
            mediaStream.current = stream;
            const mediaRecorder = new MediaRecorder(stream);
            const chunks = [];
            mediaRecorder.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
            mediaRecorder.onstop = () => {
                const blob = new Blob(chunks, { type: mediaRecorder.mimeType || 'audio/webm' });
                setAttachment(new File([blob], `voice-message-${Date.now()}.webm`, { type: blob.type }));
                stream.getTracks().forEach((track) => track.stop());
                mediaStream.current = null;
                setRecording(false);
            };
            recorder.current = mediaRecorder;
            mediaRecorder.start();
            setRecording(true);
        } catch {
            setError('Allow microphone access to record a voice message.');
        }
    };

    const visibleConversations = conversations.filter((item) => `${item.recipientName} ${roleDisplayName(item.recipientRole)} ${item.lastMessage || ''}`.toLowerCase().includes(search.toLowerCase()));
    const visibleContacts = contacts.filter((item) => `${item.fullName} ${roleDisplayName(item.role)}`.toLowerCase().includes(contactSearch.toLowerCase()));

    return <>
        <button type="button" onClick={() => setOpen((value) => !value)} aria-label={open ? 'Close chat' : 'Open messages'} title="Messages" className="fixed bottom-[5.5rem] right-5 z-50 grid h-14 w-14 place-items-center rounded-full bg-[#126a8a] text-white shadow-lg shadow-sky-950/25 transition hover:scale-105 hover:bg-[#0d5874] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-sky-300 sm:bottom-[6.5rem] sm:right-7">
            {open ? <X size={23} /> : <MessageIcon />}
        </button>

        {open && <section aria-label="Messages" className="fixed bottom-[9.5rem] right-3 z-[60] flex h-[min(680px,calc(100dvh-11rem))] w-[min(420px,calc(100vw-1.5rem))] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl sm:right-7">
            <header className="flex items-center gap-3 bg-[#123b4b] px-4 py-3 text-white">
                {activeConversation && <button type="button" onClick={() => { setActiveConversation(null); setMessages([]); }} aria-label="Back to chats" className="rounded-lg p-2 hover:bg-white/10"><ArrowLeft size={18} /></button>}
                <div className="min-w-0 flex-1"><p className="truncate text-sm font-bold">{activeConversation?.recipientName || (showContacts ? 'New message' : 'Messages')}</p><p className="text-[10px] text-sky-100/80">{activeConversation ? roleDisplayName(activeConversation.recipientRole) : 'Forever King Academy'}</p></div>
                {!activeConversation && <button type="button" onClick={() => { setShowContacts(true); loadContacts(); }} aria-label="New chat" className="rounded-lg px-3 py-2 text-xs font-bold hover:bg-white/10">New</button>}
                <button type="button" onClick={() => setOpen(false)} aria-label="Close chat" className="rounded-lg p-2 hover:bg-white/10"><X size={18} /></button>
            </header>

            {error && <p className="border-b border-rose-100 bg-rose-50 px-3 py-2 text-xs text-rose-700">{error}</p>}

            {!activeConversation ? <div className="flex min-h-0 flex-1 flex-col bg-slate-50">
                {showContacts ? <>
                    <label className="m-3 flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2.5"><Search size={15} className="text-slate-400" /><input autoFocus value={contactSearch} onChange={(event) => { setContactSearch(event.target.value); loadContacts(event.target.value); }} placeholder="Find a colleague or family" className="min-w-0 flex-1 text-xs outline-none" /></label>
                    <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">{visibleContacts.map((contact) => <button key={contact.id} type="button" onClick={() => startConversation(contact)} className="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left hover:bg-white"><Avatar name={contact.fullName} /><span className="min-w-0 flex-1"><b className="block truncate text-xs text-slate-800">{contact.fullName}</b><small className="capitalize text-[10px] text-slate-500">{roleDisplayName(contact.role)}</small></span></button>)}{!loading && !visibleContacts.length && <p className="p-5 text-center text-xs text-slate-500">No matching contacts.</p>}</div>
                </> : <>
                    <label className="m-3 flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2.5"><Search size={15} className="text-slate-400" /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search chats" className="min-w-0 flex-1 text-xs outline-none" /></label>
                    <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">{visibleConversations.map((conversation) => <button key={conversation.id} type="button" onClick={() => openConversation(conversation)} className="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left hover:bg-white"><Avatar name={conversation.recipientName} /><span className="min-w-0 flex-1"><b className="block truncate text-xs text-slate-800">{conversation.recipientName}</b><small className="block truncate text-[10px] text-slate-500">{conversation.lastMessage || conversation.lastAttachmentName || conversation.recipientRole}</small></span>{Number(conversation.unreadCount) > 0 && <span className="grid h-5 min-w-5 place-items-center rounded-full bg-cyan-700 px-1 text-[10px] font-bold text-white">{conversation.unreadCount}</span>}</button>)}{!visibleConversations.length && <p className="p-6 text-center text-xs text-slate-500">No chats yet. Start a new message.</p>}</div>
                </>}
            </div> : <>
                <div ref={messageList} className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto bg-[#f4f8fb] p-3">
                    {messages.map((message) => <ChatMessage key={message.id} message={message} own={Number(message.senderId) === Number(user?.id)} onReply={() => setReplyTo(message)} onJump={() => document.getElementById(`chat-message-${message.replyToId}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })} />)}
                    {!messages.length && <p className="m-auto px-6 text-center text-xs text-slate-500">This is the start of your conversation.</p>}
                </div>
                <form onSubmit={sendMessage} className="border-t border-slate-200 bg-white p-3">
                    {replyTo && <div className="mb-2 flex items-center gap-2 rounded-lg border-l-2 border-cyan-600 bg-slate-50 p-2"><Reply size={14} className="text-cyan-700" /><p className="min-w-0 flex-1 truncate text-[10px] text-slate-600">Replying to {replyTo.senderName}: {replyTo.body || replyTo.attachmentName}</p><button type="button" onClick={() => setReplyTo(null)} aria-label="Cancel reply"><X size={14} /></button></div>}
                    {attachment && <div className="mb-2 flex items-center gap-2 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-700"><FileText size={14} /><span className="min-w-0 flex-1 truncate">{attachment.name}</span><button type="button" onClick={() => setAttachment(null)} aria-label="Remove attachment"><X size={14} /></button></div>}
                    <textarea value={draft} onChange={(event) => setDraft(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); sendMessage(event); } }} rows={2} placeholder="Compose your message..." className="w-full resize-none rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-cyan-600" />
                    <div className="mt-2 flex items-center gap-1">
                        <input ref={fileInput} type="file" accept={attachmentTypes} className="hidden" onChange={(event) => setAttachment(event.target.files?.[0] || null)} />
                        <button type="button" onClick={() => fileInput.current?.click()} aria-label="Attach photo, file, video or audio" title="Attach media or file" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"><Paperclip size={18} /></button>
                        <button type="button" onClick={toggleRecording} aria-label={recording ? 'Stop recording' : 'Record voice message'} title={recording ? 'Stop recording' : 'Record voice message'} className={`rounded-lg p-2 ${recording ? 'animate-pulse bg-rose-100 text-rose-700' : 'text-slate-500 hover:bg-slate-100'}`}><Mic size={18} /></button>
                        <span className="flex-1 text-[10px] text-slate-400">{recording ? 'Recording…' : attachment ? 'Attachment ready' : 'Enter sends · Shift+Enter for a new line'}</span>
                        <button type="submit" disabled={sending || (!draft.trim() && !attachment)} aria-label="Send message" className="grid h-10 w-10 place-items-center rounded-xl bg-[#126a8a] text-white disabled:cursor-not-allowed disabled:opacity-40"><Send size={17} /></button>
                    </div>
                </form>
            </>}
        </section>}
    </>;
}

function MessageIcon() {
    return <svg aria-hidden="true" viewBox="0 0 24 24" className="h-7 w-7" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M21 11.5a8.4 8.4 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.4 8.4 0 0 1-3.8-.9L3 21l1.9-5.7a8.4 8.4 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.4 8.4 0 0 1 3.8-.9h.5a8.5 8.5 0 0 1 8 8v.5Z" /><path d="M8 10h8M8 14h5" /></svg>;
}

function Avatar({ name }) {
    const initials = String(name || 'FK').split(/\s+/).map((word) => word[0]).join('').slice(0, 2).toUpperCase();
    return <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-cyan-100 text-xs font-bold text-cyan-800">{initials}</span>;
}

function ChatMessage({ message, own, onReply, onJump }) {
    const [mediaUrl, setMediaUrl] = useState('');
    useEffect(() => {
        if (!message.attachmentName) return undefined;
        let active = true;
        let objectUrl = '';
        api.get(`/chat/messages/${message.id}/attachment`, { responseType: 'blob' }).then(({ data }) => {
            objectUrl = URL.createObjectURL(data);
            if (active) setMediaUrl(objectUrl);
            else URL.revokeObjectURL(objectUrl);
        }).catch(() => { if (active) setMediaUrl('error'); });
        return () => { active = false; if (objectUrl) URL.revokeObjectURL(objectUrl); };
    }, [message.id, message.attachmentName]);

    const isImage = message.attachmentMimeType?.startsWith('image/');
    const isVideo = message.attachmentMimeType?.startsWith('video/');
    const isAudio = message.attachmentMimeType?.startsWith('audio/');
    return <article id={`chat-message-${message.id}`} className={`max-w-[88%] rounded-2xl px-3 py-2 shadow-sm ${own ? 'self-end rounded-br-sm bg-[#1769e0] text-white' : 'self-start rounded-bl-sm border border-slate-100 bg-white text-slate-800'}`}>
        {!own && <p className="mb-1 text-[10px] font-bold text-cyan-800">{message.senderName}</p>}
        {message.replyToId && <button type="button" onClick={onJump} className={`mb-2 block w-full rounded-lg border-l-2 px-2 py-1 text-left text-[10px] ${own ? 'border-white/70 bg-white/10 text-blue-50' : 'border-cyan-600 bg-slate-50 text-slate-600'}`}><span className="block font-bold">{message.replySenderName || 'Referenced message'}</span><span className="block truncate">{message.replyBody || message.replyAttachmentName || 'Message unavailable'}</span></button>}
        {message.body && <p className="whitespace-pre-wrap break-words text-sm">{message.body}</p>}
        {message.attachmentName && mediaUrl === 'error' && <p className="mt-2 text-xs">Attachment unavailable.</p>}
        {message.attachmentName && !mediaUrl && <p className="mt-2 text-xs opacity-70">Loading {message.attachmentName}…</p>}
        {mediaUrl && mediaUrl !== 'error' && isImage && <img src={mediaUrl} alt={message.attachmentName} className="mt-2 max-h-64 max-w-full rounded-xl object-contain" />}
        {mediaUrl && mediaUrl !== 'error' && isVideo && <video src={mediaUrl} controls className="mt-2 max-h-64 max-w-full rounded-xl" />}
        {mediaUrl && mediaUrl !== 'error' && isAudio && <audio src={mediaUrl} controls className="mt-2 max-w-full" />}
        {mediaUrl && mediaUrl !== 'error' && !isImage && !isVideo && !isAudio && <a href={mediaUrl} download={message.attachmentName} className={`mt-2 flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-bold ${own ? 'bg-blue-700 text-white' : 'bg-slate-100 text-slate-700'}`}><FileText size={15} />{message.attachmentName}</a>}
        <footer className={`mt-1 flex items-center justify-between gap-5 text-[9px] ${own ? 'text-blue-100' : 'text-slate-400'}`}><time>{new Date(message.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</time><button type="button" onClick={onReply} aria-label="Reply to message" title="Reply" className="opacity-70 hover:opacity-100"><Reply size={13} /></button></footer>
    </article>;
}
