"""
Persian NLP utilities using the Hazm library.
Handles normalization, stemming, and stopwords for Persian text.
Falls back to basic text processing if Hazm is not available.
"""

import re

# Try importing Hazm; if not available, use fallback functions
_HAZM_AVAILABLE = False
try:
    from hazm import (
        Normalizer,
        Stemmer,
        Lemmatizer,
        word_tokenize,
        stopwords_list,
    )
    _HAZM_AVAILABLE = True
except ImportError:
    pass


if _HAZM_AVAILABLE:
    # Initialize Hazm components (singleton pattern)
    _normalizer = Normalizer()
    _stemmer = Stemmer()
    _lemmatizer = Lemmatizer()

    # Persian stopwords from Hazm + custom additions
    PERSIAN_STOPWORDS = set(stopwords_list())
    CUSTOM_STOPWORDS = {
        "سلام", "خب", "بله", "نه", "لطفا", "ممنون", "بسیار", "خیلی",
        "میشه", "شود", "کنم", "بکنم", "دارد", "دارم", "باشد", "بخواهم",
        "میخوام", "می‌خوام", "چطور", "چگونه", "کجا", "کی", "چند",
        "چیه", "چیست", "هست", "نیست", "این", "آن", "که", "را",
        "از", "به", "در", "با", "برای", "رو", "تو", "هم", "یا",
        "و", "همه", "هر", "یکی", "دو", "سه", "چند", "کدام",
        "کدام", "هیچ", "بر", "بعد", "قبل", "زیر", "بالا", "پایین",
    }
    PERSIAN_STOPWORDS.update(CUSTOM_STOPWORDS)
else:
    PERSIAN_STOPWORDS = {
        "سلام", "خب", "بله", "نه", "لطفا", "ممنون", "بسیار", "خیلی",
        "میشه", "شود", "کنم", "بکنم", "دارد", "دارم", "باشد", "بخواهم",
        "میخوام", "می‌خوام", "چطور", "چگونه", "کجا", "کی", "چند",
        "چیه", "چیست", "هست", "نیست", "این", "آن", "که", "را",
        "از", "به", "در", "با", "برای", "رو", "تو", "هم", "یا",
        "و", "همه", "هر", "یکی", "دو", "سه", "چند", "کدام",
        "هیچ", "بر", "بعد", "قبل", "زیر", "بالا", "پایین",
    }


def normalize(text: str) -> str:
    """Normalize Persian text: fix Arabic chars, remove diacritics, extra spaces."""
    if not text:
        return ""
    if _HAZM_AVAILABLE:
        text = _normalizer.normalize(text)
    # Basic fallback: normalize Arabic chars
    text = text.replace("ي", "ی").replace("ك", "ک")
    # Remove extra whitespace
    text = re.sub(r"\s+", " ", text).strip()
    return text


def tokenize(text: str) -> list[str]:
    """Tokenize Persian text into words."""
    if not text:
        return []
    text = normalize(text)
    if _HAZM_AVAILABLE:
        return word_tokenize(text)
    # Fallback: split on whitespace and punctuation
    return re.findall(r"[\w\u0600-\u06FF]+", text)


def stem(word: str) -> str:
    """Stem a single Persian word."""
    if _HAZM_AVAILABLE:
        return _stemmer.stem(word)
    # Fallback: return as-is
    return word


def lemmatize(word: str) -> str:
    """Lemmatize a single Persian word."""
    if _HAZM_AVAILABLE:
        return _lemmatizer.lemmatize(word)
    return word


def remove_stopwords(tokens: list[str]) -> list[str]:
    """Remove Persian stopwords from a token list."""
    return [t for t in tokens if t not in PERSIAN_STOPWORDS and len(t) > 1]


def process_text(text: str) -> list[str]:
    """
    Full NLP pipeline: normalize → tokenize → remove stopwords → stem.
    Returns a list of processed tokens ready for TF-IDF.
    """
    tokens = tokenize(text)
    tokens = remove_stopwords(tokens)
    return [stem(t) for t in tokens]


def extract_search_terms(query: str) -> str:
    """Extract clean search terms from a user query for database search."""
    tokens = process_text(query)
    return " ".join(tokens)