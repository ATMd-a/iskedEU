import os
import json
import time
import requests
from dotenv import load_dotenv

load_dotenv()

OPENAI_API_KEY = os.getenv("OPENAI_API_KEY")
ANTHROPIC_API_KEY = os.getenv("ANTHROPIC_API_KEY")

OPENAI_MODEL = os.getenv("OPENAI_MODEL", "gpt-4o-mini")
ANTHROPIC_MODEL = os.getenv("ANTHROPIC_MODEL", "claude-sonnet-4-6")

OLLAMA_BASE_URL = os.getenv("OLLAMA_BASE_URL", "http://localhost:11434")
OLLAMA_MODEL = os.getenv("OLLAMA_MODEL", "llama3.1")
USE_OLLAMA = os.getenv("USE_OLLAMA", "true").lower() == "true"

_openai_client = None
_anthropic_client = None


def _get_openai():
    global _openai_client
    if _openai_client is None and OPENAI_API_KEY:
        from openai import OpenAI
        _openai_client = OpenAI(api_key=OPENAI_API_KEY)
    return _openai_client


def _get_anthropic():
    global _anthropic_client
    if _anthropic_client is None and ANTHROPIC_API_KEY:
        from anthropic import Anthropic
        _anthropic_client = Anthropic(api_key=ANTHROPIC_API_KEY)
    return _anthropic_client


class LLMError(Exception):
    pass


def _call_ollama(system_prompt, user_prompt, temperature, max_retries):
    last_error = None
    for attempt in range(max_retries + 1):
        try:
            resp = requests.post(
                f"{OLLAMA_BASE_URL}/api/chat",
                json={
                    "model": OLLAMA_MODEL,
                    "messages": [
                        {"role": "system", "content": system_prompt},
                        {"role": "user", "content": user_prompt}
                    ],
                    "format": "json",
                    "stream": False,
                    "options": {"temperature": temperature}
                },
                timeout=60
            )
            resp.raise_for_status()
            content = resp.json()["message"]["content"]
            return json.loads(content)
        except Exception as e:
            last_error = e
            time.sleep(0.5 * (attempt + 1))
    raise LLMError(f"Ollama call failed: {last_error}")


def call_llm_json(system_prompt: str, user_prompt: str, max_retries: int = 2, temperature: float = 0.2) -> dict:
    """
    Tries Ollama first (free/local), then OpenAI, then Anthropic Claude.
    Always returns parsed JSON or raises LLMError so the calling agent can
    fall back to deterministic logic.
    """
    last_error = None

    # ---- Try Ollama (local, free) ----
    if USE_OLLAMA:
        try:
            return _call_ollama(system_prompt, user_prompt, temperature, max_retries)
        except LLMError as e:
            last_error = e

    # ---- Try OpenAI ----
    client = _get_openai()
    if client:
        for attempt in range(max_retries + 1):
            try:
                resp = client.chat.completions.create(
                    model=OPENAI_MODEL,
                    messages=[
                        {"role": "system", "content": system_prompt + "\nRespond ONLY with valid JSON, no markdown fences."},
                        {"role": "user", "content": user_prompt}
                    ],
                    temperature=temperature,
                    response_format={"type": "json_object"}
                )
                return json.loads(resp.choices[0].message.content)
            except Exception as e:
                last_error = e
                time.sleep(0.5 * (attempt + 1))

    # ---- Fail over to Anthropic Claude ----
    aclient = _get_anthropic()
    if aclient:
        for attempt in range(max_retries + 1):
            try:
                resp = aclient.messages.create(
                    model=ANTHROPIC_MODEL,
                    max_tokens=1000,
                    temperature=temperature,
                    system=system_prompt + "\nRespond ONLY with valid JSON, no markdown fences, no preamble.",
                    messages=[{"role": "user", "content": user_prompt}]
                )
                text = resp.content[0].text.strip()
                if text.startswith("```"):
                    text = text.strip("`")
                    text = text.split("json", 1)[-1] if text.lower().startswith("json") else text
                return json.loads(text)
            except Exception as e:
                last_error = e
                time.sleep(0.5 * (attempt + 1))

    raise LLMError(f"All LLM providers failed (Ollama/OpenAI/Anthropic): {last_error}")