"""
LLM service - handles communication with Groq API.
Supports streaming and non-streaming chat completions.
"""

import os
import json
import logging
from typing import AsyncGenerator, Optional

from groq import Groq, AsyncGroq

logger = logging.getLogger(__name__)

# Model configuration
DEFAULT_MODEL = os.getenv("GROQ_MODEL", "llama-3.3-70b-versatile")

# Singleton client
_client: Optional[AsyncGroq] = None


def get_client() -> Optional[AsyncGroq]:
    """Get or create the Groq async client."""
    global _client
    if _client is not None:
        return _client

    api_key = os.getenv("GROQ_API_KEY", "")
    if not api_key or api_key.startswith("gsk_your") or len(api_key) < 20:
        logger.warning("GROQ_API_KEY not set or invalid - AI features will use fallback")
        return None

    _client = AsyncGroq(api_key=api_key)
    return _client


async def chat_completion(
    messages: list[dict],
    model: str = DEFAULT_MODEL,
    temperature: float = 0.7,
    max_tokens: int = 2048,
) -> Optional[str]:
    """Non-streaming chat completion. Returns the response text or None."""
    client = get_client()
    if not client:
        return None

    try:
        response = await client.chat.completions.create(
            model=model,
            messages=messages,
            temperature=temperature,
            max_tokens=max_tokens,
        )
        return response.choices[0].message.content
    except Exception as e:
        logger.error(f"LLM completion error: {e}")
        return None


async def chat_completion_stream(
    messages: list[dict],
    model: str = DEFAULT_MODEL,
    temperature: float = 0.7,
    max_tokens: int = 2048,
) -> AsyncGenerator[str, None]:
    """Streaming chat completion. Yields content chunks as they arrive."""
    client = get_client()
    if not client:
        yield ""
        return

    try:
        stream = await client.chat.completions.create(
            model=model,
            messages=messages,
            temperature=temperature,
            max_tokens=max_tokens,
            stream=True,
        )
        async for chunk in stream:
            delta = chunk.choices[0].delta
            if delta.content:
                yield delta.content
    except Exception as e:
        logger.error(f"LLM streaming error: {e}")
        yield ""


async def chat_completion_with_tools(
    messages: list[dict],
    tools: list[dict],
    model: str = DEFAULT_MODEL,
    temperature: float = 0.3,
) -> Optional[dict]:
    """
    Chat completion with tool calling support.
    Returns the full response object (may contain tool_calls).
    """
    client = get_client()
    if not client:
        return None

    try:
        response = await client.chat.completions.create(
            model=model,
            messages=messages,
            tools=tools if tools else None,
            temperature=temperature,
            max_tokens=4096,
        )
        choice = response.choices[0]
        return {
            "content": choice.message.content,
            "tool_calls": [
                {
                    "id": tc.id,
                    "function": {
                        "name": tc.function.name,
                        "arguments": tc.function.arguments,
                    },
                }
                for tc in (choice.message.tool_calls or [])
            ],
        }
    except Exception as e:
        logger.error(f"LLM tool completion error: {e}")
        return None