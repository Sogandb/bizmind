"""
Persian NLP utilities using the Hazm library.
Handles normalization, stemming, and stopwords for Persian text.
"""

import re
from hazm import (
    Normalizer,
    Stemmer,
    Lemmatizer,
    word_tokenize,
    stopwords_list,
)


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


def normalize(text: str) -> str:
    """Normalize Persian text: fix Arabic chars, remove diacritics, extra spaces."""
    if not text:
        return ""
    text = _normalizer.normalize(text)
    # Remove extra whitespace
    text = re.sub(r"\s+", " ", text).strip()
    return text


def tokenize(text: str) -> list[str]:
    """Tokenize Persian text into words."""
    if not text:
        return []
    text = normalize(text)
    return word_tokenize(text)


def stem(word: str) -> str:
    """Stem a single Persian word."""
    return _stemmer.stem(word)


def lemmatize(word: str) -> str:
    """Lemmatize a single Persian word."""
    return _lemmatizer.lemmatize(word)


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