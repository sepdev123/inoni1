import { MessageCircle } from 'lucide-react';

const phoneNumber = '250788390989';
const message = encodeURIComponent('Muraho Forever King Academy, ndashaka kubaza amakuru.');
const chatUrl = `https://wa.me/${phoneNumber}?text=${message}`;

export default function WhatsAppButton() {
    return (
        <a
            href={chatUrl}
            target="_blank"
            rel="noreferrer"
            aria-label="Chat with Forever King Academy on WhatsApp"
            title="Chat on WhatsApp"
            className="fixed bottom-5 right-5 z-50 grid h-14 w-14 place-items-center rounded-full bg-[#25D366] text-white shadow-lg shadow-emerald-950/25 transition hover:scale-105 hover:bg-[#1fbd5b] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-emerald-300 sm:bottom-7 sm:right-7"
        >
            <MessageCircle size={27} strokeWidth={2.4} />
        </a>
    );
}
