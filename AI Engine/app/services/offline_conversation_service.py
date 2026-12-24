import json
import re
from pathlib import Path
from typing import Any, Dict, List

KNOWLEDGE_FILE = Path(__file__).resolve().parents[2] / "data" / "offline_conversation_knowledge.json"
OFFLINE_KNOWLEDGE = json.loads(KNOWLEDGE_FILE.read_text(encoding="utf-8"))


def offline_conversation_reply(
    prompt: str,
    recent_interactions: List[Dict[str, Any]] | None = None,
) -> str | None:
    text = re.sub(r"\s+", " ", prompt.strip().lower())
    normalized = re.sub(r"[.!?,;:]+$", "", text)
    if not normalized:
        return None
    small_talk_text = re.sub(
        r"^(?:yes|yeah|yep|okay|ok|yego)(?:,\s*|\s+)",
        "",
        normalized,
    )

    kinyarwanda = bool(re.search(
        r"\b(muraho|mwaramutse|mwiriwe|bite|amakuru|umeze|ndi|ndashaka|nkunda|urakoze|"
        r"nishimye|nababaye|naniwe|mpangayitse|mfite|naragiye|narebye|nakinnye|nize|nariye|"
        r"ndambiwe|tuganire)\b",
        normalized,
    ))
    french = bool(re.search(
        r"\b(bonjour|salut|bonsoir|merci|comment|ça|j'aime|j'adore|j'ai|je suis|"
        r"raconte|blague|au revoir|bonne nuit)\b",
        normalized,
    ))

    if re.fullmatch(r"(hi|hello|hey|good morning|good afternoon|good evening|what's up|"
                    r"muraho|mwaramutse|mwiriwe|bite|amakuru|amakuru yawe|"
                    r"bonjour|salut|bonsoir|coucou)", small_talk_text):
        if kinyarwanda:
            return "Muraho! Amakuru yawe? Dushobora kuganira ku kintu icyo ari cyo cyose wifuza."
        if french:
            return "Bonjour ! Comment allez-vous ? On peut discuter de ce que vous voulez."
        return "Hi! How are you doing? We can chat about whatever is on your mind."

    if re.search(r"\b(how are you|how's it going|how is your day|umeze ute|amakuru yawe|"
                 r"comment vas-tu|comment allez-vous|ça va)\b", normalized):
        if kinyarwanda:
            return "Meze neza, murakoze! Wowe se umeze ute? Ni iki wifuza ko tuganiraho?"
        if french:
            return "Je suis prêt à discuter, merci ! Et vous, comment allez-vous aujourd'hui ?"
        return "I'm here and ready to chat, thanks for asking! How are you doing?"

    if re.search(r"\b(thank you|thanks|urakoze|murakoze|merci)\b", normalized):
        if kinyarwanda:
            return "Nta kibazo! Nishimiye kuganira nawe. Hari ikindi wifuza?"
        if french:
            return "Avec plaisir ! Je suis là si vous voulez continuer à discuter."
        return "You're welcome! I'm here if you'd like to keep chatting."

    if re.fullmatch(r"(bye|goodbye|see you(?: later| soon| tomorrow)?|good night|"
                    r"murabeho|tuzongera|au revoir|bonne nuit)", small_talk_text):
        if kinyarwanda:
            return "Murabeho! Tuzongera kuganira igihe uzabishakira."
        if french:
            return "Au revoir ! À bientôt."
        return "Goodbye! I'll be here whenever you'd like to chat again."

    if re.search(r"\b(who are you|what are you|uri nde|wewe uri nde|qui es-tu|qui êtes-vous)\b", normalized):
        if kinyarwanda:
            return "Ndi umufasha wa AI wa FKAMS. Nshobora kuganira nawe no kugufasha ku masomo cyangwa ibindi bibazo."
        if french:
            return "Je suis l'assistant IA de FKAMS. Je peux discuter avec vous et vous aider sur différents sujets."
        return "I'm the FKAMS AI assistant. I can chat with you and help with school topics and other questions."

    if re.search(r"\b(what is your favorite|what do you like|do you have a favorite|"
                 r"what do you do for fun|favorite food|favorite sport|favorite music)\b", normalized):
        if kinyarwanda:
            return "Nta byo nkunda ku giti cyanjye kuko ndi AI, ariko nshobora kuganira nawe kuri siporo, umuziki cyangwa ibiryo. Wowe ukunda iki?"
        if french:
            return "Je n'ai pas de préférences personnelles, mais je peux parler de sport, de musique ou de cuisine. Qu'est-ce que vous aimez ?"
        return "I don't have personal favorites, but I can chat about sports, music, food, or anything you enjoy. What's your favorite?"

    if re.search(r"\b(tell me a joke|make me laugh|urwenya|mbwira urwenya|raconte.*blague)\b", normalized):
        if kinyarwanda:
            return "Kuki igitabo cy'imibare cyari kibabaye? Cyari gifite ibibazo byinshi! Ushaka urundi?"
        if french:
            return "Pourquoi le livre de maths était-il triste ? Parce qu'il avait trop de problèmes !"
        return "Why did the math book look sad? It had too many problems! Want another one?"

    if re.search(r"\b(can we talk|let's talk|let us talk|can we chat|ndashaka kuganira|"
                 r"tuganire|parlons|on peut discuter)\b", normalized):
        if kinyarwanda:
            return "Yego rwose, tuganire! Wifuza kumbwira uko umunsi wawe wagenze cyangwa ikindi kintu kiri mu bitekerezo byawe?"
        if french:
            return "Bien sûr, discutons ! Comment s'est passée votre journée, ou de quoi aimeriez-vous parler ?"
        return "Of course, let's talk! How has your day been, or what would you like to chat about?"

    if re.search(r"\b(i'm bored|i am bored|ndambiwe|je m'ennuie)\b", normalized):
        if kinyarwanda:
            return "Reka tuganire! Twavuga kuri siporo, umuziki, filime, cyangwa nkakubwira urwenya. Wahitamo iki?"
        if french:
            return "On peut discuter, faire une petite devinette ou parler d'un sujet que vous aimez. Qu'est-ce qui vous tente ?"
        return "Let's chat! We could talk about sports, music, movies, or I can tell you a joke. What sounds good?"

    mood = re.search(r"\b(i am|i'm|i feel|ndi|ndumva|je suis|je me sens)\s+(happy|excited|sad|tired|worried|lonely|"
                     r"nishimye|nababaye|naniwe|mpangayitse|heureux|heureuse|triste|fatigué|fatiguée)\b",
                     normalized)
    if mood:
        if kinyarwanda:
            return "Urakoze kubimbwira. Ndakumva. Wifuza kumbwira byinshi ku byatumye wumva utyo?"
        if french:
            return "Merci de me le dire. Voulez-vous m'en parler un peu plus ?"
        return "Thanks for telling me. I'm listening—would you like to share a little more about it?"

    preference = re.match(r"(?:i like|i love|i enjoy|nkunda|j'aime|j'adore)\s+(.{2,80})", normalized)
    if preference:
        topic = preference.group(1).rstrip(".!?")
        if kinyarwanda:
            return f"Ni byiza! Waba umaze igihe ukunda {topic}? Ni iki ukundira cyane?"
        if french:
            return f"C'est intéressant ! Qu'est-ce qui vous plaît le plus dans {topic} ?"
        return f"That's nice! What do you enjoy most about {topic}?"

    personal_share = re.match(
        r"(?:i (?:have|went|watched|played|tried|learned|ate|saw)|"
        r"mfite|naragiye|narebye|nakinnye|nize|nariye|j'ai|je suis allé)\s+(.{2,100})",
        normalized,
    )
    if personal_share:
        topic = personal_share.group(1).rstrip(".!?")
        if kinyarwanda:
            return f"Urakoze kumbwira. {topic} byagenze bite?"
        if french:
            return f"Merci de partager cela. Comment ça s'est passé avec {topic} ?"
        return f"Thanks for sharing. How did {topic} go?"

    if re.search(r"\b(what did we talk about|what did i say before|twaganiriye iki|"
                 r"twari turi kuvuga iki|de quoi avons-nous parlé)\b", normalized):
        if recent_interactions:
            previous = recent_interactions[-1]
            question = str(previous.get("question") or "").strip()
            if question:
                if kinyarwanda:
                    return f"Ikibazo giheruka kumbaza cyari iki: “{question}”."
                if french:
                    return f"Votre dernière question était : « {question} »."
                return f"The last thing you asked me was: “{question}”."
        if kinyarwanda:
            return "Nta kiganiro cyabanje mbona muri iki kiganiro. Ushobora kumbwira icyo ushaka kwibukiraho?"
        if french:
            return "Je ne vois pas de message précédent dans cette conversation. De quoi voulez-vous parler ?"
        return "I don't see an earlier message in this conversation. What would you like to talk about?"

    for entry in OFFLINE_KNOWLEDGE:
        for language, patterns in entry["patterns"].items():
            if any(re.search(pattern, normalized) for pattern in patterns):
                return entry["answers"][language]

    return None
